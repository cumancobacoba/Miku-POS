import { scrypt } from 'scrypt-js';
import {
  getOfflineSessionUser,
  getToken,
  setOfflineSessionUser,
} from './authStorage';
import {
  getLocalDb,
  LocalDbExecutor,
  notifyLocalWrite,
  runLocalTransaction,
} from './offlineDb';

interface LocalUser {
  id: number;
  username: string;
  name: string;
  role: 'owner' | 'kasir';
  active?: number;
}

const textEnc = new TextEncoder();

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

async function hashPasswordOffline(password: string): Promise<string> {
  const saltBytes = crypto.getRandomValues(new Uint8Array(16));
  const salt = toHex(saltBytes);
  const derived = await scrypt(textEnc.encode(password), textEnc.encode(salt), 16384, 8, 1, 64);
  return `${salt}:${toHex(derived)}`;
}

async function verifyPasswordOffline(password: string, stored: string): Promise<boolean> {
  if (!stored || !stored.includes(':')) return false;
  const [salt, original] = stored.split(':');
  const derived = await scrypt(textEnc.encode(password), textEnc.encode(salt), 16384, 8, 1, 64);
  const derivedHex = toHex(derived);
  if (derivedHex.length !== original.length) return false;
  let diff = 0;
  for (let i = 0; i < derivedHex.length; i++) {
    diff |= derivedHex.charCodeAt(i) ^ original.charCodeAt(i);
  }
  return diff === 0;
}

const jakartaPartsFmt = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Jakarta',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
});

function getJakartaParts(date = new Date()) {
  const map: Record<string, string> = {};
  for (const part of jakartaPartsFmt.formatToParts(date)) {
    if (part.type !== 'literal') map[part.type] = part.value;
  }
  return map;
}

function localDateStr(date = new Date()): string {
  const { year, month, day } = getJakartaParts(date);
  return `${year}-${month}-${day}`;
}

function localDateTimeStr(date = new Date()): string {
  const { year, month, day, hour, minute, second } = getJakartaParts(date);
  return `${year}-${month}-${day} ${hour}:${minute}:${second}`;
}

let lastGeneratedId = 0;
function nextOfflineId(): number {
  const candidate = Date.now() * 100 + Math.floor(Math.random() * 100);
  lastGeneratedId = candidate <= lastGeneratedId ? lastGeneratedId + 1 : candidate;
  return lastGeneratedId;
}

class OfflineApiError extends Error {
  status: number;
  code?: string;
  constructor(message: string, status = 400, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function decodeTokenUserId(): number | null {
  const token = getToken();
  if (!token) return null;
  if (token.startsWith('offline.')) {
    try {
      const payload = JSON.parse(atob(token.slice(8)));
      return Number(payload.id) || null;
    } catch {
      return null;
    }
  }
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  try {
    const b64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const parsed = JSON.parse(atob(b64));
    if (parsed.exp && Date.now() > parsed.exp) return null;
    return Number(parsed.id) || null;
  } catch {
    return null;
  }
}

async function isSystemOpenLocal(exec: LocalDbExecutor): Promise<boolean> {
  const row = await exec.get<{ value: string }>(
    "SELECT value FROM settings WHERE key = 'system_open'"
  );
  return row ? row.value !== 'false' : true;
}

async function requireLocalAuth(exec: LocalDbExecutor): Promise<LocalUser> {
  const uid = decodeTokenUserId() ?? getOfflineSessionUser<LocalUser>()?.id ?? null;
  if (!uid) {
    throw new OfflineApiError('Sesi tidak valid atau telah berakhir. Silakan login kembali.', 401);
  }
  const user = await exec.get<LocalUser>(
    'SELECT id, username, name, role, active FROM users WHERE id = ?',
    uid
  );
  if (!user || !user.active) {
    throw new OfflineApiError('Akun tidak aktif atau tidak ditemukan.', 401);
  }
  if (user.role !== 'owner' && !(await isSystemOpenLocal(exec))) {
    throw new OfflineApiError(
      'Web kasir sedang ditutup oleh Owner. Karyawan tidak dapat mengakses sistem.',
      403,
      'SYSTEM_CLOSED'
    );
  }
  return user;
}

function requireLocalOwner(user: LocalUser) {
  if (user.role !== 'owner') {
    throw new OfflineApiError('Akses ditolak. Fitur ini khusus Owner.', 403);
  }
}

async function getFullCatalogLocal(exec: LocalDbExecutor) {
  const [categories, products, groups, options, links] = await Promise.all([
    exec.all('SELECT * FROM categories ORDER BY sort_order ASC, id ASC'),
    exec.all(
      `SELECT p.*, c.name AS category_name
       FROM products p
       JOIN categories c ON c.id = p.category_id
       ORDER BY c.sort_order ASC, p.id ASC`
    ),
    exec.all('SELECT * FROM modifier_groups ORDER BY sort_order ASC, id ASC'),
    exec.all('SELECT * FROM modifier_options ORDER BY sort_order ASC, id ASC'),
    exec.all('SELECT * FROM product_modifier_groups'),
  ]);

  const groupMap = new Map<number, any>();
  for (const g of groups) {
    groupMap.set(g.id, { ...g, required: Boolean(g.required), options: [] });
  }
  for (const opt of options) {
    const grp = groupMap.get(opt.group_id);
    if (grp) grp.options.push({ ...opt, is_available: Boolean(opt.is_available) });
  }

  const prodModsMap = new Map<number, any[]>();
  for (const link of links) {
    if (!prodModsMap.has(link.product_id)) prodModsMap.set(link.product_id, []);
    const grp = groupMap.get(link.group_id);
    if (grp) prodModsMap.get(link.product_id)!.push(grp);
  }

  return {
    categories: categories.map((c) => ({ ...c, active: Boolean(c.active) })),
    products: products.map((p) => ({
      ...p,
      track_stock: Boolean(p.track_stock),
      is_available: Boolean(p.is_available),
      modifier_groups: prodModsMap.get(p.id) || [],
      modifier_group_ids: (prodModsMap.get(p.id) || []).map((g) => g.id),
    })),
    modifier_groups: Array.from(groupMap.values()),
  };
}

async function getAllTablesLocal(exec: LocalDbExecutor) {
  const tables = await exec.all('SELECT * FROM restaurant_tables ORDER BY sort_order ASC, id ASC');
  const orderIds = tables.filter((t) => t.current_order_id).map((t) => t.current_order_id);
  const orderMap = new Map<number, any>();

  if (orderIds.length > 0) {
    const placeholders = orderIds.map(() => '?').join(',');
    const [orders, allItems] = await Promise.all([
      exec.all(`SELECT * FROM orders WHERE id IN (${placeholders})`, ...orderIds),
      exec.all(`SELECT * FROM order_items WHERE order_id IN (${placeholders}) ORDER BY id ASC`, ...orderIds),
    ]);
    const itemsByOrder = new Map<number, any[]>();
    for (const item of allItems) {
      if (!itemsByOrder.has(item.order_id)) itemsByOrder.set(item.order_id, []);
      itemsByOrder.get(item.order_id)!.push({
        ...item,
        modifiers: JSON.parse(item.modifiers_json || '[]'),
      });
    }
    for (const o of orders) {
      orderMap.set(o.id, { ...o, items: itemsByOrder.get(o.id) || [] });
    }
  }

  const mergedChildrenMap = new Map<number, any[]>();
  for (const t of tables) {
    if (t.merged_into_table_id) {
      if (!mergedChildrenMap.has(t.merged_into_table_id)) {
        mergedChildrenMap.set(t.merged_into_table_id, []);
      }
      mergedChildrenMap.get(t.merged_into_table_id)!.push({
        id: t.id,
        table_number: t.table_number,
        label: t.label,
        capacity: t.capacity,
      });
    }
  }

  return tables.map((t) => ({
    ...t,
    current_order: t.current_order_id ? orderMap.get(t.current_order_id) || null : null,
    merged_children: mergedChildrenMap.get(t.id) || [],
  }));
}

async function recalculateOrderTotalsLocal(orderId: number, exec: LocalDbExecutor) {
  const order = await exec.get('SELECT * FROM orders WHERE id = ?', orderId);
  if (!order) return null;
  const items = await exec.all('SELECT * FROM order_items WHERE order_id = ?', orderId);
  const subtotal = items.reduce((sum, it) => sum + Number(it.line_total || 0), 0);
  const itemDiscountTotal = items.reduce((sum, it) => sum + Number(it.discount_amount || 0), 0);

  let orderDiscountAmount = 0;
  if (order.order_discount_type === 'percent') {
    orderDiscountAmount = Math.round((subtotal * order.order_discount_value) / 100);
  } else if (order.order_discount_type === 'fixed') {
    orderDiscountAmount = Math.min(subtotal, order.order_discount_value);
  }
  const afterDisc = Math.max(0, subtotal - orderDiscountAmount);
  const taxAmount = Math.round((afterDisc * order.tax_percent) / 100);
  const serviceAmount = Math.round((afterDisc * order.service_percent) / 100);
  const grandTotal = afterDisc + taxAmount + serviceAmount;

  await exec.run(
    `UPDATE orders
     SET subtotal = ?, item_discount_total = ?, order_discount_amount = ?, tax_amount = ?, service_amount = ?, grand_total = ?, updated_at = ?
     WHERE id = ?`,
    subtotal,
    itemDiscountTotal,
    orderDiscountAmount,
    taxAmount,
    serviceAmount,
    grandTotal,
    localDateTimeStr(),
    orderId
  );
  return exec.get('SELECT * FROM orders WHERE id = ?', orderId);
}

async function hydrateOrderLocal(order: any, exec: LocalDbExecutor) {
  if (!order) return null;
  const items = await exec.all('SELECT * FROM order_items WHERE order_id = ? ORDER BY id ASC', order.id);
  return {
    ...order,
    items: items.map((it) => ({
      ...it,
      modifiers: JSON.parse(it.modifiers_json || '[]'),
    })),
  };
}

async function hydrateOrdersLocal(orders: any[], exec: LocalDbExecutor) {
  if (!orders.length) return [];
  const ids = orders.map((o) => o.id);
  const placeholders = ids.map(() => '?').join(',');
  const allItems = await exec.all(
    `SELECT * FROM order_items WHERE order_id IN (${placeholders}) ORDER BY id ASC`,
    ...ids
  );
  const itemsMap = new Map<number, any[]>();
  for (const it of allItems) {
    if (!itemsMap.has(it.order_id)) itemsMap.set(it.order_id, []);
    itemsMap.get(it.order_id)!.push({
      ...it,
      modifiers: JSON.parse(it.modifiers_json || '[]'),
    });
  }
  return orders.map((o) => ({ ...o, items: itemsMap.get(o.id) || [] }));
}

function computeOrderTotals(
  items: any[],
  orderDiscountType: string,
  orderDiscountValue: number,
  taxPercent: number,
  servicePercent: number
) {
  let subtotal = 0;
  let itemDiscountTotal = 0;

  const computedItems = items.map((it) => {
    const qty = Math.max(1, Number(it.quantity) || 1);
    const unitPrice = Number(it.unit_price) || 0;
    const modifiers = Array.isArray(it.modifiers) ? it.modifiers : [];
    const modifiersTotal = modifiers.reduce((s: number, m: any) => s + (Number(m.price_delta) || 0), 0);
    const lineSubtotal = (unitPrice + modifiersTotal) * qty;

    const dType = ['percent', 'fixed'].includes(it.discount_type) ? it.discount_type : 'none';
    const dVal = Number(it.discount_value) || 0;
    let dAmt = 0;
    if (dType === 'percent') dAmt = Math.round((lineSubtotal * Math.min(100, Math.max(0, dVal))) / 100);
    else if (dType === 'fixed') dAmt = Math.min(lineSubtotal, Math.max(0, dVal));

    const lineTotal = Math.max(0, lineSubtotal - dAmt);
    subtotal += lineTotal;
    itemDiscountTotal += dAmt;

    return {
      product_id: it.product_id || null,
      product_name: it.product_name,
      category_name: it.category_name || '',
      unit_price: unitPrice,
      modifiers_json: JSON.stringify(modifiers),
      modifiers_total: modifiersTotal,
      quantity: qty,
      discount_type: dType,
      discount_value: dVal,
      discount_amount: dAmt,
      line_subtotal: lineSubtotal,
      line_total: lineTotal,
      notes: it.notes || '',
    };
  });

  const oType = ['percent', 'fixed'].includes(orderDiscountType) ? orderDiscountType : 'none';
  const oVal = Number(orderDiscountValue) || 0;
  let orderDiscountAmount = 0;
  if (oType === 'percent') orderDiscountAmount = Math.round((subtotal * Math.min(100, Math.max(0, oVal))) / 100);
  else if (oType === 'fixed') orderDiscountAmount = Math.min(subtotal, Math.max(0, oVal));

  const afterDisc = Math.max(0, subtotal - orderDiscountAmount);
  const taxAmount = Math.round((afterDisc * taxPercent) / 100);
  const serviceAmount = Math.round((afterDisc * servicePercent) / 100);
  const grandTotal = afterDisc + taxAmount + serviceAmount;

  return {
    computedItems,
    subtotal,
    itemDiscountTotal,
    orderDiscountType: oType,
    orderDiscountValue: oVal,
    orderDiscountAmount,
    taxAmount,
    serviceAmount,
    grandTotal,
  };
}

async function freeTableAndMergedLocal(tableId: number | null, exec: LocalDbExecutor) {
  if (!tableId) return;
  await exec.run(
    `UPDATE restaurant_tables SET status = 'available', current_order_id = NULL WHERE id = ?`,
    tableId
  );
  await exec.run(
    `UPDATE restaurant_tables SET status = 'available', current_order_id = NULL, merged_into_table_id = NULL WHERE merged_into_table_id = ?`,
    tableId
  );
}

async function deductStockLocal(items: any[], exec: LocalDbExecutor) {
  for (const it of items) {
    if (!it.product_id) continue;
    const prod = await exec.get('SELECT id, stock, track_stock FROM products WHERE id = ?', it.product_id);
    if (prod && prod.track_stock) {
      await exec.run('UPDATE products SET stock = MAX(0, stock - ?) WHERE id = ?', it.quantity, prod.id);
    }
  }
}

export async function handleOfflineApi<T = any>(
  rawPath: string,
  options: RequestInit = {}
): Promise<T> {
  const method = (options.method || 'GET').toUpperCase();
  const normalized = rawPath.startsWith('/') ? rawPath : `/${rawPath}`;
  const [pathname, queryStr = ''] = normalized.split('?');
  const query = new URLSearchParams(queryStr);
  const body = options.body ? JSON.parse(String(options.body)) : {};

  const exec = await getLocalDb();

  try {
    // --- AUTH ---
    if (pathname === '/auth/system-status' && method === 'GET') {
      return { system_open: await isSystemOpenLocal(exec) } as T;
    }

    if (pathname === '/auth/system-status' && method === 'PUT') {
      const user = await requireLocalAuth(exec);
      requireLocalOwner(user);
      const nextVal = Boolean(body.system_open) ? 'true' : 'false';
      await exec.run(
        `INSERT INTO settings (key, value) VALUES ('system_open', ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
        nextVal
      );
      await notifyLocalWrite();
      return { system_open: nextVal === 'true' } as T;
    }

    if (pathname === '/auth/login' && method === 'POST') {
      const { username, password, pin } = body;
      let user: any = null;
      if (pin && !username) {
        user = await exec.get('SELECT * FROM users WHERE pin = ? AND active = 1', String(pin));
        if (!user) throw new OfflineApiError('PIN tidak ditemukan atau akun nonaktif.', 401);
      } else {
        if (!username || !password) {
          throw new OfflineApiError('Username dan password wajib diisi.', 400);
        }
        user = await exec.get(
          'SELECT * FROM users WHERE LOWER(username) = LOWER(?) AND active = 1',
          String(username).trim()
        );
        if (!user || !(await verifyPasswordOffline(String(password), user.password_hash))) {
          throw new OfflineApiError('Username atau password salah.', 401);
        }
      }

      if (user.role !== 'owner' && !(await isSystemOpenLocal(exec))) {
        throw new OfflineApiError(
          'Web kasir sedang ditutup oleh Owner. Karyawan belum dapat login saat ini.',
          403,
          'SYSTEM_CLOSED'
        );
      }

      const sessionUser = { id: user.id, username: user.username, name: user.name, role: user.role };
      setOfflineSessionUser(sessionUser);
      const token = `offline.${btoa(JSON.stringify({ id: user.id, role: user.role, username: user.username }))}`;
      return { token, user: sessionUser } as T;
    }

    if (pathname === '/auth/me' && method === 'GET') {
      const user = await requireLocalAuth(exec);
      return { user } as T;
    }

    if (pathname === '/auth/settings' && method === 'GET') {
      await requireLocalAuth(exec);
      const rows = await exec.all('SELECT key, value FROM settings');
      return { settings: Object.fromEntries(rows.map((r) => [r.key, r.value])) } as T;
    }

    if (pathname === '/auth/settings' && method === 'PUT') {
      const user = await requireLocalAuth(exec);
      requireLocalOwner(user);
      await runLocalTransaction(async (tx) => {
        for (const [k, v] of Object.entries(body)) {
          await tx.run(
            `INSERT INTO settings (key, value) VALUES (?, ?)
             ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
            String(k),
            String(v ?? '')
          );
        }
      });
      const rows = await exec.all('SELECT key, value FROM settings');
      return { settings: Object.fromEntries(rows.map((r) => [r.key, r.value])) } as T;
    }

    if (pathname === '/auth/users' && method === 'GET') {
      const user = await requireLocalAuth(exec);
      requireLocalOwner(user);
      const users = await exec.all(
        'SELECT id, username, name, role, pin, active, created_at FROM users ORDER BY id ASC'
      );
      return { users } as T;
    }

    if (pathname === '/auth/users' && method === 'POST') {
      const user = await requireLocalAuth(exec);
      requireLocalOwner(user);
      const { username, name, role, pin, password } = body;
      if (!username || !name || !role || !password || !pin) {
        throw new OfflineApiError('Semua field user wajib diisi.', 400);
      }
      if (!['owner', 'kasir'].includes(role)) {
        throw new OfflineApiError('Role harus owner atau kasir.', 400);
      }
      const existing = await exec.get(
        'SELECT id FROM users WHERE LOWER(username) = LOWER(?)',
        String(username).trim()
      );
      if (existing) throw new OfflineApiError('Username sudah digunakan.', 409);
      const trimmedPin = String(pin).trim();
      const dupPin = await exec.get('SELECT id FROM users WHERE pin = ?', trimmedPin);
      if (dupPin) throw new OfflineApiError('PIN sudah digunakan oleh akun lain.', 409);

      const id = nextOfflineId();
      const pwHash = await hashPasswordOffline(String(password));
      await exec.run(
        `INSERT INTO users (id, username, name, role, pin, password_hash, active, created_at)
         VALUES (?, ?, ?, ?, ?, ?, 1, ?)`,
        id,
        String(username).trim(),
        String(name).trim(),
        role,
        trimmedPin,
        pwHash,
        localDateTimeStr()
      );
      await notifyLocalWrite();
      const created = await exec.get(
        'SELECT id, username, name, role, pin, active, created_at FROM users WHERE id = ?',
        id
      );
      return { user: created } as T;
    }

    const userMatch = pathname.match(/^\/auth\/users\/(\d+)$/);
    if (userMatch && method === 'PUT') {
      const authUser = await requireLocalAuth(exec);
      requireLocalOwner(authUser);
      const id = Number(userMatch[1]);
      const existing = await exec.get('SELECT * FROM users WHERE id = ?', id);
      if (!existing) throw new OfflineApiError('User tidak ditemukan.', 404);
      const { name, role, pin, password, active } = body;
      if (id === authUser.id && active === false) {
        throw new OfflineApiError('Anda tidak bisa menonaktifkan akun Anda sendiri.', 400);
      }
      if (id === authUser.id && role && role !== 'owner') {
        throw new OfflineApiError('Anda tidak bisa mengubah role akun Owner Anda sendiri.', 400);
      }
      const nextName = name !== undefined ? String(name).trim() : existing.name;
      if (!nextName) throw new OfflineApiError('Nama akun tidak boleh kosong.', 400);
      const nextPin = pin !== undefined ? String(pin).trim() : existing.pin;
      if (!nextPin || nextPin.length < 4) throw new OfflineApiError('PIN minimal 4 karakter.', 400);
      const dupPin = await exec.get('SELECT id FROM users WHERE pin = ? AND id != ?', nextPin, id);
      if (dupPin) throw new OfflineApiError('PIN sudah digunakan oleh akun lain.', 409);

      const nextPw = typeof password === 'string' ? password.trim() : '';
      const nextHash = nextPw ? await hashPasswordOffline(nextPw) : existing.password_hash;
      await exec.run(
        `UPDATE users SET name = ?, role = ?, pin = ?, password_hash = ?, active = ? WHERE id = ?`,
        nextName,
        role ?? existing.role,
        nextPin,
        nextHash,
        active !== undefined ? (active ? 1 : 0) : existing.active,
        id
      );
      await notifyLocalWrite();
      const updated = await exec.get(
        'SELECT id, username, name, role, pin, active, created_at FROM users WHERE id = ?',
        id
      );
      return { user: updated } as T;
    }

    if (pathname === '/auth/shifts/current' && method === 'GET') {
      await requireLocalAuth(exec);
      const shift = await exec.get(`SELECT * FROM shifts WHERE status = 'open' ORDER BY id DESC LIMIT 1`);
      if (!shift) return { shift: null } as T;
      const shiftDate = shift.opened_at.slice(0, 10);
      const [cRow, qRow, eRow] = await Promise.all([
        exec.get(
          `SELECT COALESCE(SUM(grand_total), 0) AS total FROM orders WHERE shift_id = ? AND status = 'paid' AND payment_method = 'tunai'`,
          shift.id
        ),
        exec.get(
          `SELECT COALESCE(SUM(grand_total), 0) AS total FROM orders WHERE shift_id = ? AND status = 'paid' AND payment_method = 'qris'`,
          shift.id
        ),
        exec.get(
          `SELECT COALESCE(SUM(amount), 0) AS total FROM expenses WHERE expense_date >= ? AND created_at >= ? AND payment_source = 'kas_kasir'`,
          shiftDate,
          shift.opened_at
        ),
      ]);
      const cashSales = Number(cRow?.total || 0);
      const qrisSales = Number(qRow?.total || 0);
      const cashExpenses = Number(eRow?.total || 0);
      return {
        shift: {
          ...shift,
          cash_sales: cashSales,
          qris_sales: qrisSales,
          expenses_cash: cashExpenses,
          expected_cash: shift.opening_cash + cashSales - cashExpenses,
        },
      } as T;
    }

    if (pathname === '/auth/shifts' && method === 'GET') {
      await requireLocalAuth(exec);
      const shifts = await exec.all('SELECT * FROM shifts ORDER BY id DESC LIMIT 30');
      return { shifts } as T;
    }

    if (pathname === '/auth/shifts/open' && method === 'POST') {
      const user = await requireLocalAuth(exec);
      const active = await exec.get(`SELECT id FROM shifts WHERE status = 'open'`);
      if (active) {
        throw new OfflineApiError(
          'Masih ada shift yang aktif. Tutup shift sebelumnya terlebih dahulu.',
          400
        );
      }
      const id = nextOfflineId();
      const { opening_cash = 0, notes = '' } = body;
      await exec.run(
        `INSERT INTO shifts (id, user_id, user_name, opened_at, opening_cash, status, notes)
         VALUES (?, ?, ?, ?, ?, 'open', ?)`,
        id,
        user.id,
        user.name,
        localDateTimeStr(),
        Number(opening_cash) || 0,
        String(notes)
      );
      await notifyLocalWrite();
      const shift = await exec.get('SELECT * FROM shifts WHERE id = ?', id);
      return { shift } as T;
    }

    const shiftCloseMatch = pathname.match(/^\/auth\/shifts\/(\d+)\/close$/);
    if (shiftCloseMatch && method === 'POST') {
      await requireLocalAuth(exec);
      const id = Number(shiftCloseMatch[1]);
      const shift = await exec.get(`SELECT * FROM shifts WHERE id = ? AND status = 'open'`, id);
      if (!shift) throw new OfflineApiError('Shift aktif tidak ditemukan.', 404);
      const { actual_cash = 0, notes = '' } = body;
      const shiftDate = shift.opened_at.slice(0, 10);
      const [cRow, qRow, eRow] = await Promise.all([
        exec.get(
          `SELECT COALESCE(SUM(grand_total), 0) AS total FROM orders WHERE shift_id = ? AND status = 'paid' AND payment_method = 'tunai'`,
          id
        ),
        exec.get(
          `SELECT COALESCE(SUM(grand_total), 0) AS total FROM orders WHERE shift_id = ? AND status = 'paid' AND payment_method = 'qris'`,
          id
        ),
        exec.get(
          `SELECT COALESCE(SUM(amount), 0) AS total FROM expenses WHERE expense_date >= ? AND created_at >= ? AND payment_source = 'kas_kasir'`,
          shiftDate,
          shift.opened_at
        ),
      ]);
      const cashSales = Number(cRow?.total || 0);
      const qrisSales = Number(qRow?.total || 0);
      const cashExpenses = Number(eRow?.total || 0);
      const expectedCash = shift.opening_cash + cashSales - cashExpenses;
      await exec.run(
        `UPDATE shifts SET closed_at = ?, expected_cash = ?, actual_cash = ?, cash_sales = ?, qris_sales = ?, expenses_cash = ?, status = 'closed', notes = ? WHERE id = ?`,
        localDateTimeStr(),
        expectedCash,
        Number(actual_cash) || 0,
        cashSales,
        qrisSales,
        cashExpenses,
        notes || shift.notes,
        id
      );
      await notifyLocalWrite();
      const closed = await exec.get('SELECT * FROM shifts WHERE id = ?', id);
      return { shift: closed } as T;
    }

    // --- CATALOG ---
    if (pathname === '/catalog/full' && method === 'GET') {
      await requireLocalAuth(exec);
      return (await getFullCatalogLocal(exec)) as T;
    }

    if (pathname === '/catalog/categories' && method === 'POST') {
      const user = await requireLocalAuth(exec);
      requireLocalOwner(user);
      const { name, icon = '🍜', sort_order = 0 } = body;
      if (!name?.trim()) throw new OfflineApiError('Nama kategori wajib diisi.', 400);
      const id = nextOfflineId();
      await exec.run(
        'INSERT INTO categories (id, name, icon, sort_order, active) VALUES (?, ?, ?, ?, 1)',
        id,
        name.trim(),
        icon,
        Number(sort_order) || 0
      );
      await notifyLocalWrite();
      return { category: await exec.get('SELECT * FROM categories WHERE id = ?', id) } as T;
    }

    const catMatch = pathname.match(/^\/catalog\/categories\/(\d+)$/);
    if (catMatch && method === 'PUT') {
      const user = await requireLocalAuth(exec);
      requireLocalOwner(user);
      const id = Number(catMatch[1]);
      const existing = await exec.get('SELECT * FROM categories WHERE id = ?', id);
      if (!existing) throw new OfflineApiError('Kategori tidak ditemukan.', 404);
      const { name, icon, sort_order, active } = body;
      await exec.run(
        'UPDATE categories SET name = ?, icon = ?, sort_order = ?, active = ? WHERE id = ?',
        name ?? existing.name,
        icon ?? existing.icon,
        sort_order ?? existing.sort_order,
        active !== undefined ? (active ? 1 : 0) : existing.active,
        id
      );
      await notifyLocalWrite();
      return { category: await exec.get('SELECT * FROM categories WHERE id = ?', id) } as T;
    }

    if (catMatch && method === 'DELETE') {
      const user = await requireLocalAuth(exec);
      requireLocalOwner(user);
      const id = Number(catMatch[1]);
      const cnt = await exec.get('SELECT COUNT(*) AS cnt FROM products WHERE category_id = ?', id);
      if (Number(cnt?.cnt || 0) > 0) {
        throw new OfflineApiError('Kategori masih memiliki produk. Pindahkan atau hapus produk dahulu.', 400);
      }
      await exec.run('DELETE FROM categories WHERE id = ?', id);
      await notifyLocalWrite();
      return { ok: true } as T;
    }

    if (pathname === '/catalog/products' && method === 'POST') {
      const user = await requireLocalAuth(exec);
      requireLocalOwner(user);
      const {
        category_id,
        sku,
        name,
        description = '',
        price,
        cost_price = 0,
        stock = 0,
        track_stock = false,
        image_emoji = '🍜',
        is_available = true,
        modifier_group_ids = [],
      } = body;
      if (!category_id || !name?.trim() || price === undefined) {
        throw new OfflineApiError('Kategori, nama produk, dan harga wajib diisi.', 400);
      }
      const finalSku = sku?.trim() || `MK-${Date.now().toString().slice(-5)}`;
      const pid = nextOfflineId();
      await runLocalTransaction(async (tx) => {
        await tx.run(
          `INSERT INTO products (id, category_id, sku, name, description, price, cost_price, stock, track_stock, image_emoji, is_available, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          pid,
          Number(category_id),
          finalSku,
          name.trim(),
          description,
          Number(price) || 0,
          Number(cost_price) || 0,
          Number(stock) || 0,
          track_stock ? 1 : 0,
          image_emoji || '🍜',
          is_available ? 1 : 0,
          localDateTimeStr()
        );
        for (const gid of modifier_group_ids) {
          await tx.run(
            'INSERT OR IGNORE INTO product_modifier_groups (product_id, group_id) VALUES (?, ?)',
            pid,
            Number(gid)
          );
        }
      });
      return (await getFullCatalogLocal(exec)) as T;
    }

    const prodMatch = pathname.match(/^\/catalog\/products\/(\d+)$/);
    if (prodMatch && method === 'PUT') {
      const user = await requireLocalAuth(exec);
      requireLocalOwner(user);
      const id = Number(prodMatch[1]);
      const existing = await exec.get('SELECT * FROM products WHERE id = ?', id);
      if (!existing) throw new OfflineApiError('Produk tidak ditemukan.', 404);
      const {
        category_id,
        sku,
        name,
        description,
        price,
        cost_price,
        stock,
        track_stock,
        image_emoji,
        is_available,
        modifier_group_ids,
      } = body;
      await runLocalTransaction(async (tx) => {
        await tx.run(
          `UPDATE products SET category_id = ?, sku = ?, name = ?, description = ?, price = ?, cost_price = ?, stock = ?, track_stock = ?, image_emoji = ?, is_available = ? WHERE id = ?`,
          category_id !== undefined ? Number(category_id) : existing.category_id,
          sku !== undefined ? sku.trim() : existing.sku,
          name !== undefined ? name.trim() : existing.name,
          description !== undefined ? description : existing.description,
          price !== undefined ? Number(price) : existing.price,
          cost_price !== undefined ? Number(cost_price) : existing.cost_price,
          stock !== undefined ? Number(stock) : existing.stock,
          track_stock !== undefined ? (track_stock ? 1 : 0) : existing.track_stock,
          image_emoji !== undefined ? image_emoji : existing.image_emoji,
          is_available !== undefined ? (is_available ? 1 : 0) : existing.is_available,
          id
        );
        if (Array.isArray(modifier_group_ids)) {
          await tx.run('DELETE FROM product_modifier_groups WHERE product_id = ?', id);
          for (const gid of modifier_group_ids) {
            await tx.run(
              'INSERT OR IGNORE INTO product_modifier_groups (product_id, group_id) VALUES (?, ?)',
              id,
              Number(gid)
            );
          }
        }
      });
      return (await getFullCatalogLocal(exec)) as T;
    }

    const prodToggleMatch = pathname.match(/^\/catalog\/products\/(\d+)\/toggle$/);
    if (prodToggleMatch && method === 'PATCH') {
      await requireLocalAuth(exec);
      const id = Number(prodToggleMatch[1]);
      const existing = await exec.get('SELECT * FROM products WHERE id = ?', id);
      if (!existing) throw new OfflineApiError('Produk tidak ditemukan.', 404);
      const next = existing.is_available ? 0 : 1;
      await exec.run('UPDATE products SET is_available = ? WHERE id = ?', next, id);
      await notifyLocalWrite();
      return { is_available: Boolean(next) } as T;
    }

    if (prodMatch && method === 'DELETE') {
      const user = await requireLocalAuth(exec);
      requireLocalOwner(user);
      await exec.run('DELETE FROM products WHERE id = ?', Number(prodMatch[1]));
      await notifyLocalWrite();
      return { ok: true } as T;
    }

    if (pathname === '/catalog/modifiers' && method === 'POST') {
      const user = await requireLocalAuth(exec);
      requireLocalOwner(user);
      const { name, selection_type = 'single', required = false, max_select = 5, options = [] } = body;
      if (!name?.trim()) throw new OfflineApiError('Nama grup modifier wajib diisi.', 400);
      const gid = nextOfflineId();
      await runLocalTransaction(async (tx) => {
        await tx.run(
          `INSERT INTO modifier_groups (id, name, selection_type, required, min_select, max_select, sort_order)
           VALUES (?, ?, ?, ?, ?, ?, 0)`,
          gid,
          name.trim(),
          selection_type === 'multiple' ? 'multiple' : 'single',
          required ? 1 : 0,
          required ? 1 : 0,
          selection_type === 'single' ? 1 : Number(max_select) || 5
        );
        for (let idx = 0; idx < options.length; idx++) {
          const o = options[idx];
          if (o.name?.trim()) {
            await tx.run(
              'INSERT INTO modifier_options (id, group_id, name, price_delta, sort_order, is_available) VALUES (?, ?, ?, ?, ?, 1)',
              nextOfflineId(),
              gid,
              o.name.trim(),
              Number(o.price_delta) || 0,
              idx + 1
            );
          }
        }
      });
      return (await getFullCatalogLocal(exec)) as T;
    }

    const modMatch = pathname.match(/^\/catalog\/modifiers\/(\d+)$/);
    if (modMatch && method === 'PUT') {
      const user = await requireLocalAuth(exec);
      requireLocalOwner(user);
      const id = Number(modMatch[1]);
      const existing = await exec.get('SELECT * FROM modifier_groups WHERE id = ?', id);
      if (!existing) throw new OfflineApiError('Grup modifier tidak ditemukan.', 404);
      const { name, selection_type, required, max_select, options } = body;
      const nextType = selection_type ?? existing.selection_type;
      const nextReq = required !== undefined ? (required ? 1 : 0) : existing.required;
      await runLocalTransaction(async (tx) => {
        await tx.run(
          `UPDATE modifier_groups SET name = ?, selection_type = ?, required = ?, min_select = ?, max_select = ? WHERE id = ?`,
          name?.trim() ?? existing.name,
          nextType,
          nextReq,
          nextReq ? 1 : 0,
          nextType === 'single' ? 1 : Number(max_select ?? existing.max_select) || 5,
          id
        );
        if (Array.isArray(options)) {
          await tx.run('DELETE FROM modifier_options WHERE group_id = ?', id);
          for (let idx = 0; idx < options.length; idx++) {
            const o = options[idx];
            if (o.name?.trim()) {
              await tx.run(
                'INSERT INTO modifier_options (id, group_id, name, price_delta, sort_order, is_available) VALUES (?, ?, ?, ?, ?, ?)',
                nextOfflineId(),
                id,
                o.name.trim(),
                Number(o.price_delta) || 0,
                idx + 1,
                o.is_available === false ? 0 : 1
              );
            }
          }
        }
      });
      return (await getFullCatalogLocal(exec)) as T;
    }

    if (modMatch && method === 'DELETE') {
      const user = await requireLocalAuth(exec);
      requireLocalOwner(user);
      await exec.run('DELETE FROM modifier_groups WHERE id = ?', Number(modMatch[1]));
      await notifyLocalWrite();
      return { ok: true } as T;
    }

    // --- TABLES ---
    if (pathname === '/tables' && method === 'GET') {
      await requireLocalAuth(exec);
      return { tables: await getAllTablesLocal(exec) } as T;
    }

    if (pathname === '/tables' && method === 'POST') {
      const user = await requireLocalAuth(exec);
      requireLocalOwner(user);
      const { table_number, label, area = 'Indoor', capacity = 4 } = body;
      if (!table_number?.trim() || !label?.trim()) {
        throw new OfflineApiError('Nomor dan label meja wajib diisi.', 400);
      }
      const maxRow = await exec.get('SELECT COALESCE(MAX(sort_order), 0) AS m FROM restaurant_tables');
      await exec.run(
        `INSERT INTO restaurant_tables (id, table_number, label, area, capacity, status, sort_order)
         VALUES (?, ?, ?, ?, ?, 'available', ?)`,
        nextOfflineId(),
        table_number.trim(),
        label.trim(),
        area,
        Number(capacity) || 4,
        Number(maxRow?.m || 0) + 1
      );
      await notifyLocalWrite();
      return { tables: await getAllTablesLocal(exec) } as T;
    }

    const tableMatch = pathname.match(/^\/tables\/(\d+)$/);
    if (tableMatch && method === 'DELETE') {
      const user = await requireLocalAuth(exec);
      requireLocalOwner(user);
      const id = Number(tableMatch[1]);
      const t = await exec.get('SELECT * FROM restaurant_tables WHERE id = ?', id);
      if (!t) throw new OfflineApiError('Meja tidak ditemukan.', 404);
      if (t.status !== 'available') {
        throw new OfflineApiError('Hanya meja berstatus kosong yang dapat dihapus.', 400);
      }
      await exec.run('DELETE FROM restaurant_tables WHERE id = ?', id);
      await notifyLocalWrite();
      return { tables: await getAllTablesLocal(exec) } as T;
    }

    if (pathname === '/tables/move' && method === 'POST') {
      await requireLocalAuth(exec);
      const fromId = Number(body.from_table_id);
      const toId = Number(body.to_table_id);
      if (!fromId || !toId || fromId === toId) {
        throw new OfflineApiError('Pilih meja asal dan meja tujuan yang berbeda.', 400);
      }
      const fromTable = await exec.get('SELECT * FROM restaurant_tables WHERE id = ?', fromId);
      const toTable = await exec.get('SELECT * FROM restaurant_tables WHERE id = ?', toId);
      if (!fromTable || !toTable) throw new OfflineApiError('Meja tidak ditemukan.', 404);
      if (fromTable.status !== 'occupied' || !fromTable.current_order_id) {
        throw new OfflineApiError('Meja asal tidak memiliki pesanan aktif.', 400);
      }
      if (toTable.status !== 'available') {
        throw new OfflineApiError('Meja tujuan harus dalam status kosong.', 400);
      }

      await runLocalTransaction(async (tx) => {
        await tx.run(
          `UPDATE restaurant_tables SET status = 'occupied', current_order_id = ? WHERE id = ?`,
          fromTable.current_order_id,
          toId
        );
        await tx.run(
          `UPDATE restaurant_tables SET status = 'available', current_order_id = NULL WHERE id = ?`,
          fromId
        );
        await tx.run(
          `UPDATE restaurant_tables SET merged_into_table_id = ? WHERE merged_into_table_id = ?`,
          toId,
          fromId
        );
        const children = await tx.all(
          'SELECT label FROM restaurant_tables WHERE merged_into_table_id = ?',
          toId
        );
        const fullLabel =
          children.length > 0
            ? `${toTable.label} (+${children.map((c) => c.label).join(', ')})`
            : toTable.label;
        await tx.run(
          `UPDATE orders SET table_id = ?, table_label = ?, updated_at = ? WHERE id = ?`,
          toId,
          fullLabel,
          localDateTimeStr(),
          fromTable.current_order_id
        );
      });
      return {
        tables: await getAllTablesLocal(exec),
        message: `Pesanan dipindahkan dari ${fromTable.label} ke ${toTable.label}.`,
      } as T;
    }

    if (pathname === '/tables/merge' && method === 'POST') {
      await requireLocalAuth(exec);
      const primaryId = Number(body.primary_table_id);
      const secIds = (
        Array.isArray(body.secondary_table_ids) ? body.secondary_table_ids : [body.secondary_table_ids]
      )
        .map(Number)
        .filter((id: number) => id && id !== primaryId);
      if (!primaryId || secIds.length === 0) {
        throw new OfflineApiError('Pilih meja utama dan minimal satu meja untuk digabung.', 400);
      }
      const primary = await exec.get('SELECT * FROM restaurant_tables WHERE id = ?', primaryId);
      if (!primary) throw new OfflineApiError('Meja utama tidak ditemukan.', 404);
      if (primary.status === 'merged') {
        throw new OfflineApiError('Meja utama sudah tergabung ke meja lain.', 400);
      }

      await runLocalTransaction(async (tx) => {
        let targetOrderId = primary.current_order_id;
        for (const secId of secIds) {
          const sec = await tx.get('SELECT * FROM restaurant_tables WHERE id = ?', secId);
          if (!sec) throw new OfflineApiError(`Meja ID ${secId} tidak ditemukan.`, 404);
          if (sec.status === 'merged') {
            throw new OfflineApiError(`${sec.label} sudah digabungkan dengan meja lain.`, 400);
          }
          if (sec.status === 'occupied' && sec.current_order_id) {
            if (!targetOrderId) {
              targetOrderId = sec.current_order_id;
              await tx.run(
                `UPDATE restaurant_tables SET status = 'occupied', current_order_id = ? WHERE id = ?`,
                targetOrderId,
                primaryId
              );
            } else {
              await tx.run(
                'UPDATE order_items SET order_id = ? WHERE order_id = ?',
                targetOrderId,
                sec.current_order_id
              );
              await tx.run(
                `UPDATE orders SET status = 'merged', notes = TRIM(notes || ' [Digabung ke ' || ? || ']'), updated_at = ? WHERE id = ?`,
                primary.label,
                localDateTimeStr(),
                sec.current_order_id
              );
            }
          }
          await tx.run(
            'UPDATE restaurant_tables SET merged_into_table_id = ? WHERE merged_into_table_id = ?',
            primaryId,
            secId
          );
          await tx.run(
            `UPDATE restaurant_tables SET status = 'merged', current_order_id = NULL, merged_into_table_id = ? WHERE id = ?`,
            primaryId,
            secId
          );
        }
        const updatedPrimary = await tx.get('SELECT * FROM restaurant_tables WHERE id = ?', primaryId);
        const children = await tx.all(
          'SELECT label FROM restaurant_tables WHERE merged_into_table_id = ?',
          primaryId
        );
        const fullLabel = `${updatedPrimary.label} (+${children.map((c) => c.label).join(', ')})`;
        if (targetOrderId) {
          await tx.run(
            'UPDATE orders SET table_id = ?, table_label = ? WHERE id = ?',
            primaryId,
            fullLabel,
            targetOrderId
          );
          await recalculateOrderTotalsLocal(targetOrderId, tx);
        }
      });
      return { tables: await getAllTablesLocal(exec), message: 'Meja berhasil digabungkan.' } as T;
    }

    if (pathname === '/tables/unmerge' && method === 'POST') {
      await requireLocalAuth(exec);
      const id = Number(body.table_id);
      const target = await exec.get('SELECT * FROM restaurant_tables WHERE id = ?', id);
      if (!target) throw new OfflineApiError('Meja tidak ditemukan.', 404);
      await runLocalTransaction(async (tx) => {
        if (target.status === 'merged') {
          const parentId = target.merged_into_table_id;
          await tx.run(
            `UPDATE restaurant_tables SET status = 'available', merged_into_table_id = NULL WHERE id = ?`,
            id
          );
          if (parentId) {
            const parent = await tx.get('SELECT * FROM restaurant_tables WHERE id = ?', parentId);
            if (parent?.current_order_id) {
              const remaining = await tx.all(
                'SELECT label FROM restaurant_tables WHERE merged_into_table_id = ?',
                parentId
              );
              const fullLabel =
                remaining.length > 0
                  ? `${parent.label} (+${remaining.map((c) => c.label).join(', ')})`
                  : parent.label;
              await tx.run(
                'UPDATE orders SET table_label = ? WHERE id = ?',
                fullLabel,
                parent.current_order_id
              );
            }
          }
        } else {
          await tx.run(
            `UPDATE restaurant_tables SET status = 'available', merged_into_table_id = NULL WHERE merged_into_table_id = ?`,
            id
          );
          if (target.current_order_id) {
            await tx.run(
              'UPDATE orders SET table_label = ? WHERE id = ?',
              target.label,
              target.current_order_id
            );
          }
        }
      });
      return { tables: await getAllTablesLocal(exec), message: 'Meja berhasil dipisahkan.' } as T;
    }

    // --- ORDERS ---
    if (pathname === '/orders' && method === 'GET') {
      await requireLocalAuth(exec);
      const date = query.get('date');
      const status = query.get('status');
      const orderType = query.get('order_type');
      const paymentMethod = query.get('payment_method');
      const search = query.get('search');
      const conditions = [`status != 'merged'`];
      const params: any[] = [];

      if (date) {
        conditions.push(`substr(created_at, 1, 10) = ?`);
        params.push(date);
      }
      if (status && status !== 'all') {
        conditions.push(`status = ?`);
        params.push(status);
      }
      if (orderType && orderType !== 'all') {
        conditions.push(`order_type = ?`);
        params.push(orderType);
      }
      if (paymentMethod && paymentMethod !== 'all') {
        conditions.push(`payment_method = ?`);
        params.push(paymentMethod);
      }
      if (search) {
        conditions.push(`(invoice_number LIKE ? OR customer_name LIKE ? OR table_label LIKE ?)`);
        const q = `%${search}%`;
        params.push(q, q, q);
      }

      const rows = await exec.all(
        `SELECT * FROM orders WHERE ${conditions.join(' AND ')} ORDER BY id DESC LIMIT 200`,
        ...params
      );
      return { orders: await hydrateOrdersLocal(rows, exec) } as T;
    }

    const orderGetMatch = pathname.match(/^\/orders\/(\d+)$/);
    if (orderGetMatch && method === 'GET') {
      await requireLocalAuth(exec);
      const order = await exec.get('SELECT * FROM orders WHERE id = ?', Number(orderGetMatch[1]));
      if (!order) throw new OfflineApiError('Order tidak ditemukan.', 404);
      return { order: await hydrateOrderLocal(order, exec) } as T;
    }

    if (pathname === '/orders' && method === 'POST') {
      const user = await requireLocalAuth(exec);
      const {
        order_id,
        order_type = 'dine_in',
        table_id = null,
        customer_name = 'Tamu',
        guest_count = 1,
        items = [],
        order_discount_type = 'none',
        order_discount_value = 0,
        notes = '',
        pay_now = false,
        payment_method = 'tunai',
        cash_received = 0,
        qris_ref = '',
      } = body;

      if (!['dine_in', 'takeaway'].includes(order_type)) {
        throw new OfflineApiError('Tipe order harus dine_in atau takeaway.', 400);
      }
      if (!Array.isArray(items) || items.length === 0) {
        throw new OfflineApiError('Keranjang masih kosong.', 400);
      }

      const [settingsRows, activeShift] = await Promise.all([
        exec.all('SELECT key, value FROM settings'),
        exec.get(`SELECT id FROM shifts WHERE status = 'open' ORDER BY id DESC LIMIT 1`),
      ]);
      const settings = Object.fromEntries(settingsRows.map((r) => [r.key, r.value]));
      const taxPercent = Number(settings.tax_percent || 0);
      const servicePercent = Number(settings.service_percent || 0);

      const calc = computeOrderTotals(
        items,
        order_discount_type,
        order_discount_value,
        taxPercent,
        servicePercent
      );

      if (pay_now && payment_method === 'tunai' && Number(cash_received) < calc.grandTotal) {
        throw new OfflineApiError('Uang tunai yang diterima kurang dari total tagihan.', 400);
      }

      const now = localDateTimeStr();
      let targetTable: any = null;
      let tableLabel = order_type === 'takeaway' ? 'Takeaway' : 'Dine In';

      if (order_type === 'dine_in' && table_id) {
        targetTable = await exec.get('SELECT * FROM restaurant_tables WHERE id = ?', Number(table_id));
        if (!targetTable) throw new OfflineApiError('Meja tidak ditemukan.', 404);
        if (targetTable.status === 'merged') {
          throw new OfflineApiError(`${targetTable.label} sedang tergabung ke meja lain.`, 400);
        }
        if (targetTable.status === 'occupied' && targetTable.current_order_id !== Number(order_id || 0)) {
          throw new OfflineApiError(`${targetTable.label} sedang terisi pesanan lain.`, 400);
        }
        const children = await exec.all(
          'SELECT label FROM restaurant_tables WHERE merged_into_table_id = ?',
          targetTable.id
        );
        tableLabel =
          children.length > 0
            ? `${targetTable.label} (+${children.map((c) => c.label).join(', ')})`
            : targetTable.label;
      }

      let savedOrderId = order_id ? Number(order_id) : null;

      await runLocalTransaction(async (tx) => {
        const status = pay_now ? 'paid' : 'open';
        const paidAt = pay_now ? now : null;
        const payMethod = pay_now ? payment_method : null;
        const cashRec = pay_now && payment_method === 'tunai' ? Number(cash_received) : 0;
        const cashChange = pay_now && payment_method === 'tunai' ? Math.max(0, cashRec - calc.grandTotal) : 0;
        const finalQrisRef =
          pay_now && payment_method === 'qris'
            ? qris_ref || `QRIS-${Date.now().toString().slice(-6)}`
            : '';

        if (savedOrderId) {
          const existing = await tx.get('SELECT * FROM orders WHERE id = ?', savedOrderId);
          if (!existing) throw new OfflineApiError('Order tidak ditemukan.', 404);
          if (existing.status !== 'open') {
            throw new OfflineApiError('Hanya order berstatus Open Bill yang dapat diubah.', 400);
          }
          if (existing.table_id && existing.table_id !== (targetTable?.id || null)) {
            await freeTableAndMergedLocal(existing.table_id, tx);
          }
          await tx.run(
            `UPDATE orders
             SET order_type = ?, table_id = ?, table_label = ?, customer_name = ?, guest_count = ?,
                 shift_id = COALESCE(shift_id, ?), status = ?,
                 subtotal = ?, item_discount_total = ?, order_discount_type = ?, order_discount_value = ?, order_discount_amount = ?,
                 tax_percent = ?, tax_amount = ?, service_percent = ?, service_amount = ?, grand_total = ?,
                 payment_method = ?, cash_received = ?, cash_change = ?, qris_ref = ?, notes = ?, updated_at = ?, paid_at = ?
             WHERE id = ?`,
            order_type,
            targetTable?.id || null,
            tableLabel,
            customer_name || 'Tamu',
            Number(guest_count) || 1,
            activeShift?.id || null,
            status,
            calc.subtotal,
            calc.itemDiscountTotal,
            calc.orderDiscountType,
            calc.orderDiscountValue,
            calc.orderDiscountAmount,
            taxPercent,
            calc.taxAmount,
            servicePercent,
            calc.serviceAmount,
            calc.grandTotal,
            payMethod,
            cashRec,
            cashChange,
            finalQrisRef,
            notes,
            now,
            paidAt,
            savedOrderId
          );
          await tx.run('DELETE FROM order_items WHERE order_id = ?', savedOrderId);
        } else {
          const dateKey = localDateStr().replace(/-/g, '');
          const prefix = order_type === 'dine_in' ? 'MIKU-DI' : 'MIKU-TA';
          const suffix = Math.random().toString(36).slice(2, 6).toUpperCase();
          const invoiceNumber = `${prefix}-${dateKey}-OF${suffix}`;
          savedOrderId = nextOfflineId();

          await tx.run(
            `INSERT INTO orders (
              id, invoice_number, order_type, table_id, table_label, customer_name, guest_count,
              user_id, cashier_name, shift_id, status,
              subtotal, item_discount_total, order_discount_type, order_discount_value, order_discount_amount,
              tax_percent, tax_amount, service_percent, service_amount, grand_total,
              payment_method, cash_received, cash_change, qris_ref, notes, created_at, updated_at, paid_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            savedOrderId,
            invoiceNumber,
            order_type,
            targetTable?.id || null,
            tableLabel,
            customer_name || 'Tamu',
            Number(guest_count) || 1,
            user.id,
            user.name,
            activeShift?.id || null,
            status,
            calc.subtotal,
            calc.itemDiscountTotal,
            calc.orderDiscountType,
            calc.orderDiscountValue,
            calc.orderDiscountAmount,
            taxPercent,
            calc.taxAmount,
            servicePercent,
            calc.serviceAmount,
            calc.grandTotal,
            payMethod,
            cashRec,
            cashChange,
            finalQrisRef,
            notes,
            now,
            now,
            paidAt
          );
        }

        for (const it of calc.computedItems) {
          await tx.run(
            `INSERT INTO order_items (
              id, order_id, product_id, product_name, category_name, unit_price,
              modifiers_json, modifiers_total, quantity,
              discount_type, discount_value, discount_amount, line_subtotal, line_total, notes
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            nextOfflineId(),
            savedOrderId,
            it.product_id,
            it.product_name,
            it.category_name,
            it.unit_price,
            it.modifiers_json,
            it.modifiers_total,
            it.quantity,
            it.discount_type,
            it.discount_value,
            it.discount_amount,
            it.line_subtotal,
            it.line_total,
            it.notes
          );
        }

        if (pay_now) {
          await deductStockLocal(calc.computedItems, tx);
          if (targetTable) await freeTableAndMergedLocal(targetTable.id, tx);
        } else if (targetTable) {
          await tx.run(
            `UPDATE restaurant_tables SET status = 'occupied', current_order_id = ? WHERE id = ?`,
            savedOrderId,
            targetTable.id
          );
        }
      });

      const saved = await hydrateOrderLocal(await exec.get('SELECT * FROM orders WHERE id = ?', savedOrderId), exec);
      return { order: saved } as T;
    }

    const orderPayMatch = pathname.match(/^\/orders\/(\d+)\/pay$/);
    if (orderPayMatch && method === 'POST') {
      await requireLocalAuth(exec);
      const id = Number(orderPayMatch[1]);
      const order = await exec.get('SELECT * FROM orders WHERE id = ?', id);
      if (!order) throw new OfflineApiError('Order tidak ditemukan.', 404);
      if (order.status !== 'open') throw new OfflineApiError('Order sudah dibayar atau dibatalkan.', 400);

      const { payment_method = 'tunai', cash_received = 0, qris_ref = '' } = body;
      if (!['tunai', 'qris'].includes(payment_method)) {
        throw new OfflineApiError('Metode pembayaran harus tunai atau qris.', 400);
      }
      if (payment_method === 'tunai' && Number(cash_received) < order.grand_total) {
        throw new OfflineApiError('Uang tunai kurang dari total tagihan.', 400);
      }

      const now = localDateTimeStr();
      const [activeShift, items] = await Promise.all([
        exec.get(`SELECT id FROM shifts WHERE status = 'open' ORDER BY id DESC LIMIT 1`),
        exec.all('SELECT * FROM order_items WHERE order_id = ?', id),
      ]);

      await runLocalTransaction(async (tx) => {
        const cashRec = payment_method === 'tunai' ? Number(cash_received) : 0;
        const cashChange = payment_method === 'tunai' ? Math.max(0, cashRec - order.grand_total) : 0;
        const finalRef = payment_method === 'qris' ? qris_ref || `QRIS-${Date.now().toString().slice(-6)}` : '';

        await tx.run(
          `UPDATE orders
           SET status = 'paid', payment_method = ?, cash_received = ?, cash_change = ?, qris_ref = ?,
               shift_id = COALESCE(shift_id, ?), paid_at = ?, updated_at = ?
           WHERE id = ?`,
          payment_method,
          cashRec,
          cashChange,
          finalRef,
          activeShift?.id || null,
          now,
          now,
          id
        );
        await deductStockLocal(items, tx);
        if (order.table_id) await freeTableAndMergedLocal(order.table_id, tx);
      });

      return { order: await hydrateOrderLocal(await exec.get('SELECT * FROM orders WHERE id = ?', id), exec) } as T;
    }

    const orderVoidMatch = pathname.match(/^\/orders\/(\d+)\/void$/);
    if (orderVoidMatch && method === 'POST') {
      const user = await requireLocalAuth(exec);
      requireLocalOwner(user);
      const id = Number(orderVoidMatch[1]);
      const order = await exec.get('SELECT * FROM orders WHERE id = ?', id);
      if (!order) throw new OfflineApiError('Order tidak ditemukan.', 404);
      if (order.status === 'void') throw new OfflineApiError('Order sudah di-void.', 400);
      const { reason = 'Dibatalkan oleh Owner' } = body;
      await runLocalTransaction(async (tx) => {
        await tx.run(
          `UPDATE orders SET status = 'void', notes = TRIM(notes || ' [VOID: ' || ? || ']'), updated_at = ? WHERE id = ?`,
          reason,
          localDateTimeStr(),
          id
        );
        if (order.table_id) await freeTableAndMergedLocal(order.table_id, tx);
      });
      return { order: await hydrateOrderLocal(await exec.get('SELECT * FROM orders WHERE id = ?', id), exec) } as T;
    }

    // --- INVENTORY ---
    if (pathname === '/inventory/suppliers' && method === 'GET') {
      await requireLocalAuth(exec);
      const suppliers = await exec.all('SELECT * FROM suppliers ORDER BY active DESC, name ASC');
      return { suppliers: suppliers.map((s) => ({ ...s, active: Boolean(s.active) })) } as T;
    }

    if (pathname === '/inventory/suppliers' && method === 'POST') {
      const user = await requireLocalAuth(exec);
      requireLocalOwner(user);
      const { name, contact_person = '', phone = '', address = '', category = 'Bahan Baku', notes = '' } = body;
      if (!name?.trim()) throw new OfflineApiError('Nama supplier wajib diisi.', 400);
      const id = nextOfflineId();
      await exec.run(
        `INSERT INTO suppliers (id, name, contact_person, phone, address, category, notes, active, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?)`,
        id,
        name.trim(),
        contact_person,
        phone,
        address,
        category,
        notes,
        localDateTimeStr()
      );
      await notifyLocalWrite();
      return { supplier: await exec.get('SELECT * FROM suppliers WHERE id = ?', id) } as T;
    }

    const supMatch = pathname.match(/^\/inventory\/suppliers\/(\d+)$/);
    if (supMatch && method === 'PUT') {
      const user = await requireLocalAuth(exec);
      requireLocalOwner(user);
      const id = Number(supMatch[1]);
      const existing = await exec.get('SELECT * FROM suppliers WHERE id = ?', id);
      if (!existing) throw new OfflineApiError('Supplier tidak ditemukan.', 404);
      const { name, contact_person, phone, address, category, notes, active } = body;
      await exec.run(
        `UPDATE suppliers SET name = ?, contact_person = ?, phone = ?, address = ?, category = ?, notes = ?, active = ? WHERE id = ?`,
        name?.trim() ?? existing.name,
        contact_person ?? existing.contact_person,
        phone ?? existing.phone,
        address ?? existing.address,
        category ?? existing.category,
        notes ?? existing.notes,
        active !== undefined ? (active ? 1 : 0) : existing.active,
        id
      );
      await notifyLocalWrite();
      return { supplier: await exec.get('SELECT * FROM suppliers WHERE id = ?', id) } as T;
    }

    if (supMatch && method === 'DELETE') {
      const user = await requireLocalAuth(exec);
      requireLocalOwner(user);
      await exec.run('DELETE FROM suppliers WHERE id = ?', Number(supMatch[1]));
      await notifyLocalWrite();
      return { ok: true } as T;
    }

    if (pathname === '/inventory/purchases' && method === 'GET') {
      await requireLocalAuth(exec);
      const date = query.get('date');
      const rows = date
        ? await exec.all('SELECT * FROM purchases WHERE purchase_date = ? ORDER BY id DESC', date)
        : await exec.all('SELECT * FROM purchases ORDER BY purchase_date DESC, id DESC LIMIT 100');
      const itemsMap = new Map<number, any[]>();
      if (rows.length > 0) {
        const ids = rows.map((p) => p.id);
        const placeholders = ids.map(() => '?').join(',');
        const allItems = await exec.all(
          `SELECT * FROM purchase_items WHERE purchase_id IN (${placeholders}) ORDER BY id ASC`,
          ...ids
        );
        for (const it of allItems) {
          if (!itemsMap.has(it.purchase_id)) itemsMap.set(it.purchase_id, []);
          itemsMap.get(it.purchase_id)!.push(it);
        }
      }
      return { purchases: rows.map((p) => ({ ...p, items: itemsMap.get(p.id) || [] })) } as T;
    }

    if (pathname === '/inventory/purchases' && method === 'POST') {
      const user = await requireLocalAuth(exec);
      requireLocalOwner(user);
      const {
        supplier_id,
        supplier_name,
        purchase_date = localDateStr(),
        supplier_invoice_no = '',
        payment_status = 'lunas',
        notes = '',
        items = [],
      } = body;
      if (!Array.isArray(items) || items.length === 0) {
        throw new OfflineApiError('Minimal 1 item pembelian wajib diisi.', 400);
      }
      let resolvedSupplierName = supplier_name?.trim() || 'Supplier Umum';
      if (supplier_id) {
        const sup = await exec.get('SELECT name FROM suppliers WHERE id = ?', Number(supplier_id));
        if (sup) resolvedSupplierName = sup.name;
      }
      const normalizedItems = items.map((it: any) => {
        const qty = Math.max(0.01, Number(it.qty) || 1);
        const unitCost = Math.max(0, Number(it.unit_cost) || 0);
        return {
          product_id: it.product_id ? Number(it.product_id) : null,
          item_name: String(it.item_name || '').trim(),
          qty,
          unit: it.unit || 'pcs',
          unit_cost: unitCost,
          total_cost: Math.round(qty * unitCost),
        };
      });
      if (normalizedItems.some((it) => !it.item_name)) {
        throw new OfflineApiError('Nama item pembelian tidak boleh kosong.', 400);
      }

      const totalAmount = normalizedItems.reduce((s, it) => s + it.total_cost, 0);
      const dateKey = purchase_date.replace(/-/g, '');
      const purchaseNumber = `PO-${dateKey}-OF${Math.random().toString(36).slice(2, 5).toUpperCase()}`;
      const createdId = nextOfflineId();

      await runLocalTransaction(async (tx) => {
        await tx.run(
          `INSERT INTO purchases (
            id, purchase_number, supplier_id, supplier_name, purchase_date, supplier_invoice_no,
            total_amount, payment_status, notes, user_id, created_by_name, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          createdId,
          purchaseNumber,
          supplier_id ? Number(supplier_id) : null,
          resolvedSupplierName,
          purchase_date,
          supplier_invoice_no,
          totalAmount,
          payment_status === 'tempo' ? 'tempo' : 'lunas',
          notes,
          user.id,
          user.name,
          localDateTimeStr()
        );
        for (const it of normalizedItems) {
          await tx.run(
            `INSERT INTO purchase_items (id, purchase_id, product_id, item_name, qty, unit, unit_cost, total_cost)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
            nextOfflineId(),
            createdId,
            it.product_id,
            it.item_name,
            it.qty,
            it.unit,
            it.unit_cost,
            it.total_cost
          );
          if (it.product_id) {
            await tx.run('UPDATE products SET stock = stock + ? WHERE id = ?', Math.round(it.qty), it.product_id);
          }
        }
      });

      const created = await exec.get('SELECT * FROM purchases WHERE id = ?', createdId);
      created.items = await exec.all('SELECT * FROM purchase_items WHERE purchase_id = ?', createdId);
      return { purchase: created } as T;
    }

    const purchStatusMatch = pathname.match(/^\/inventory\/purchases\/(\d+)\/status$/);
    if (purchStatusMatch && method === 'PATCH') {
      const user = await requireLocalAuth(exec);
      requireLocalOwner(user);
      await exec.run(
        'UPDATE purchases SET payment_status = ? WHERE id = ?',
        body.payment_status === 'tempo' ? 'tempo' : 'lunas',
        Number(purchStatusMatch[1])
      );
      await notifyLocalWrite();
      return { ok: true } as T;
    }

    const purchDelMatch = pathname.match(/^\/inventory\/purchases\/(\d+)$/);
    if (purchDelMatch && method === 'DELETE') {
      const user = await requireLocalAuth(exec);
      requireLocalOwner(user);
      await exec.run('DELETE FROM purchases WHERE id = ?', Number(purchDelMatch[1]));
      await notifyLocalWrite();
      return { ok: true } as T;
    }

    if (pathname === '/inventory/expenses' && method === 'GET') {
      await requireLocalAuth(exec);
      const date = query.get('date');
      const expenses = date
        ? await exec.all('SELECT * FROM expenses WHERE expense_date = ? ORDER BY id DESC', date)
        : await exec.all('SELECT * FROM expenses ORDER BY expense_date DESC, id DESC LIMIT 100');
      return { expenses } as T;
    }

    if (pathname === '/inventory/expenses' && method === 'POST') {
      const user = await requireLocalAuth(exec);
      const {
        expense_date = localDateStr(),
        category = 'Lain-lain',
        title,
        amount,
        payment_source = 'kas_kasir',
        notes = '',
      } = body;
      if (!title?.trim() || !(Number(amount) > 0)) {
        throw new OfflineApiError('Judul pengeluaran dan nominal > 0 wajib diisi.', 400);
      }
      const id = nextOfflineId();
      await exec.run(
        `INSERT INTO expenses (id, expense_date, category, title, amount, payment_source, notes, user_id, created_by_name, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        id,
        expense_date,
        category,
        title.trim(),
        Number(amount),
        payment_source === 'transfer_owner' ? 'transfer_owner' : 'kas_kasir',
        notes,
        user.id,
        user.name,
        localDateTimeStr()
      );
      await notifyLocalWrite();
      return { expense: await exec.get('SELECT * FROM expenses WHERE id = ?', id) } as T;
    }

    const expDelMatch = pathname.match(/^\/inventory\/expenses\/(\d+)$/);
    if (expDelMatch && method === 'DELETE') {
      const user = await requireLocalAuth(exec);
      requireLocalOwner(user);
      await exec.run('DELETE FROM expenses WHERE id = ?', Number(expDelMatch[1]));
      await notifyLocalWrite();
      return { ok: true } as T;
    }

    // --- REPORTS ---
    if (pathname === '/reports/dashboard' && method === 'GET') {
      await requireLocalAuth(exec);
      const today = localDateStr();
      const [paidToday, openOrders, purchasesRow, expensesRow, topProducts, tables, lowStock] =
        await Promise.all([
          exec.all(
            `SELECT * FROM orders WHERE substr(COALESCE(paid_at, created_at), 1, 10) = ? AND status = 'paid'`,
            today
          ),
          exec.all(`SELECT * FROM orders WHERE status = 'open'`),
          exec.get('SELECT COALESCE(SUM(total_amount), 0) AS total FROM purchases WHERE purchase_date = ?', today),
          exec.get('SELECT COALESCE(SUM(amount), 0) AS total FROM expenses WHERE expense_date = ?', today),
          exec.all(
            `SELECT oi.product_name, oi.category_name, SUM(oi.quantity) AS qty, SUM(oi.line_total) AS revenue
             FROM order_items oi
             JOIN orders o ON o.id = oi.order_id
             WHERE substr(COALESCE(o.paid_at, o.created_at), 1, 10) = ? AND o.status = 'paid'
             GROUP BY oi.product_name
             ORDER BY qty DESC, revenue DESC
             LIMIT 6`,
            today
          ),
          exec.all('SELECT status FROM restaurant_tables'),
          exec.all(
            `SELECT id, sku, name, stock, image_emoji
             FROM products WHERE track_stock = 1 AND stock <= 15 ORDER BY stock ASC LIMIT 6`
          ),
        ]);

      const grossSales = paidToday.reduce((s, o) => s + o.subtotal + o.item_discount_total, 0);
      const totalDiscounts = paidToday.reduce((s, o) => s + o.item_discount_total + o.order_discount_amount, 0);
      const netSales = paidToday.reduce((s, o) => s + o.grand_total, 0);
      const tunaiTotal = paidToday.filter((o) => o.payment_method === 'tunai').reduce((s, o) => s + o.grand_total, 0);
      const qrisTotal = paidToday.filter((o) => o.payment_method === 'qris').reduce((s, o) => s + o.grand_total, 0);
      const dineInCount = paidToday.filter((o) => o.order_type === 'dine_in').length;
      const takeawayCount = paidToday.filter((o) => o.order_type === 'takeaway').length;
      const purchasesToday = Number(purchasesRow?.total || 0);
      const expensesToday = Number(expensesRow?.total || 0);

      const hourlyMap = new Map<string, { hour: string; total: number; count: number }>();
      for (let h = 9; h <= 22; h++) {
        hourlyMap.set(String(h).padStart(2, '0'), { hour: `${String(h).padStart(2, '0')}:00`, total: 0, count: 0 });
      }
      for (const o of paidToday) {
        const dt = o.paid_at || o.created_at;
        const hr = dt.slice(11, 13);
        if (!hourlyMap.has(hr)) {
          hourlyMap.set(hr, { hour: `${hr}:00`, total: 0, count: 0 });
        }
        const bucket = hourlyMap.get(hr)!;
        bucket.total += o.grand_total;
        bucket.count += 1;
      }

      return {
        date: today,
        summary: {
          gross_sales: grossSales,
          total_discounts: totalDiscounts,
          net_sales: netSales,
          transactions_count: paidToday.length,
          avg_ticket: paidToday.length > 0 ? Math.round(netSales / paidToday.length) : 0,
          tunai_total: tunaiTotal,
          qris_total: qrisTotal,
          dine_in_count: dineInCount,
          takeaway_count: takeawayCount,
          open_bills_count: openOrders.length,
          open_bills_value: openOrders.reduce((s, o) => s + o.grand_total, 0),
          purchases_today: purchasesToday,
          expenses_today: expensesToday,
          net_cash_flow: netSales - purchasesToday - expensesToday,
        },
        hourly: Array.from(hourlyMap.values()),
        top_products: topProducts,
        table_stats: {
          total: tables.length,
          available: tables.filter((t) => t.status === 'available').length,
          occupied: tables.filter((t) => t.status === 'occupied').length,
          merged: tables.filter((t) => t.status === 'merged').length,
        },
        low_stock: lowStock,
        recent_orders: paidToday.slice(-5).reverse(),
      } as T;
    }

    if ((pathname === '/reports/daily' || pathname === '/reports/period') && method === 'GET') {
      await requireLocalAuth(exec);
      const rawPeriod = query.get('period') || 'daily';
      const period = ['daily', 'monthly', 'yearly'].includes(rawPeriod) ? rawPeriod : 'daily';
      const baseDate = query.get('date') || localDateStr();
      const prefixLen = period === 'yearly' ? 4 : period === 'monthly' ? 7 : 10;
      const date = baseDate.slice(0, prefixLen);
      const [orders, purchases, expenses] = await Promise.all([
        exec.all(
          `SELECT * FROM orders WHERE substr(COALESCE(paid_at, created_at), 1, ?) = ? AND status = 'paid' ORDER BY id ASC`,
          prefixLen,
          date
        ),
        exec.all('SELECT * FROM purchases WHERE substr(purchase_date, 1, ?) = ? ORDER BY id ASC', prefixLen, date),
        exec.all('SELECT * FROM expenses WHERE substr(expense_date, 1, ?) = ? ORDER BY id ASC', prefixLen, date),
      ]);

      const orderIds = orders.map((o) => o.id);
      let items: any[] = [];
      if (orderIds.length > 0) {
        const placeholders = orderIds.map(() => '?').join(',');
        items = await exec.all(`SELECT * FROM order_items WHERE order_id IN (${placeholders})`, ...orderIds);
      }

      const subtotalBeforeDisc = items.reduce((s, i) => s + i.line_subtotal, 0);
      const itemDiscountTotal = items.reduce((s, i) => s + i.discount_amount, 0);
      const orderDiscountTotal = orders.reduce((s, o) => s + o.order_discount_amount, 0);
      const taxTotal = orders.reduce((s, o) => s + o.tax_amount, 0);
      const serviceTotal = orders.reduce((s, o) => s + o.service_amount, 0);
      const netSales = orders.reduce((s, o) => s + o.grand_total, 0);

      const tunaiOrders = orders.filter((o) => o.payment_method === 'tunai');
      const qrisOrders = orders.filter((o) => o.payment_method === 'qris');
      const dineInOrders = orders.filter((o) => o.order_type === 'dine_in');
      const takeawayOrders = orders.filter((o) => o.order_type === 'takeaway');

      const catMap = new Map<string, { category: string; qty: number; total: number }>();
      const prodMap = new Map<string, { product_name: string; category_name: string; qty: number; total: number }>();
      const spiceMap = new Map<string, number>();

      for (const it of items) {
        const cat = it.category_name || 'Lainnya';
        if (!catMap.has(cat)) catMap.set(cat, { category: cat, qty: 0, total: 0 });
        catMap.get(cat)!.qty += it.quantity;
        catMap.get(cat)!.total += it.line_total;

        if (!prodMap.has(it.product_name)) {
          prodMap.set(it.product_name, { product_name: it.product_name, category_name: cat, qty: 0, total: 0 });
        }
        prodMap.get(it.product_name)!.qty += it.quantity;
        prodMap.get(it.product_name)!.total += it.line_total;

        const mods = JSON.parse(it.modifiers_json || '[]');
        for (const m of mods) {
          if (String(m.group || '').toLowerCase().includes('level')) {
            spiceMap.set(m.name, (spiceMap.get(m.name) || 0) + it.quantity);
          }
        }
      }

      const purchasesTotal = purchases.reduce((s, p) => s + p.total_amount, 0);
      const expensesTotal = expenses.reduce((s, e) => s + e.amount, 0);

      return {
        period,
        date,
        summary: {
          total_invoices: orders.length,
          gross_sales: subtotalBeforeDisc,
          item_discount_total: itemDiscountTotal,
          order_discount_total: orderDiscountTotal,
          total_discounts: itemDiscountTotal + orderDiscountTotal,
          tax_total: taxTotal,
          service_total: serviceTotal,
          net_sales: netSales,
          tunai_count: tunaiOrders.length,
          tunai_total: tunaiOrders.reduce((s, o) => s + o.grand_total, 0),
          qris_count: qrisOrders.length,
          qris_total: qrisOrders.reduce((s, o) => s + o.grand_total, 0),
          dine_in_count: dineInOrders.length,
          dine_in_total: dineInOrders.reduce((s, o) => s + o.grand_total, 0),
          takeaway_count: takeawayOrders.length,
          takeaway_total: takeawayOrders.reduce((s, o) => s + o.grand_total, 0),
          purchases_total: purchasesTotal,
          expenses_total: expensesTotal,
          net_cash_flow: netSales - purchasesTotal - expensesTotal,
        },
        by_category: Array.from(catMap.values()).sort((a, b) => b.total - a.total),
        by_product: Array.from(prodMap.values()).sort((a, b) => b.qty - a.qty),
        by_spice_level: Array.from(spiceMap.entries())
          .map(([level, qty]) => ({ level, qty }))
          .sort((a, b) => b.qty - a.qty),
        orders,
        purchases,
        expenses,
      } as T;
    }

    throw new OfflineApiError(`Endpoint offline tidak tersedia: ${method} ${pathname}`, 404);
  } catch (err: any) {
    if (err instanceof OfflineApiError && err.status === 403 && err.code === 'SYSTEM_CLOSED') {
      window.dispatchEvent(new CustomEvent('miku:system-closed', { detail: err.message }));
    }
    throw err;
  }
}
