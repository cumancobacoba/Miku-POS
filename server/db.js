import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { createClient } from '@libsql/client';

export const IS_VERCEL = Boolean(process.env.VERCEL || process.env.VERCEL_ENV);

const TURSO_URL = process.env.TURSO_DATABASE_URL?.trim();
const TURSO_TOKEN = process.env.TURSO_AUTH_TOKEN?.trim();

let dbUrl = TURSO_URL;
export const IS_TURSO = Boolean(TURSO_URL);

if (!dbUrl) {
  const localPath = process.env.SQLITE_DB_PATH
    ? path.resolve(process.env.SQLITE_DB_PATH)
    : IS_VERCEL
      ? path.join('/tmp', 'miku-pos.db')
      : path.resolve(process.cwd(), 'data', 'miku-pos.db');
  const dir = path.dirname(localPath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  dbUrl = `file:${localPath}`;
}

export const client = createClient({
  url: dbUrl,
  ...(TURSO_TOKEN ? { authToken: TURSO_TOKEN } : {}),
});

function sanitizeArgs(args) {
  return args.map((v) => {
    if (v === undefined) return null;
    if (typeof v === 'boolean') return v ? 1 : 0;
    return v;
  });
}

function normalizeRow(row) {
  if (!row) return undefined;
  const out = {};
  for (const key of Object.keys(row)) {
    const val = row[key];
    out[key] = typeof val === 'bigint' ? Number(val) : val;
  }
  return out;
}

function wrapExecutor(execObj) {
  return {
    async get(sql, ...args) {
      const res = await execObj.execute({ sql, args: sanitizeArgs(args) });
      return normalizeRow(res.rows[0]);
    },
    async all(sql, ...args) {
      const res = await execObj.execute({ sql, args: sanitizeArgs(args) });
      return res.rows.map(normalizeRow);
    },
    async run(sql, ...args) {
      const res = await execObj.execute({ sql, args: sanitizeArgs(args) });
      return {
        lastInsertRowid: res.lastInsertRowid !== undefined ? Number(res.lastInsertRowid) : 0,
        changes: res.rowsAffected ?? 0,
      };
    },
  };
}

const baseExec = wrapExecutor(client);

export const db = {
  ...baseExec,
  async exec(sql) {
    await client.executeMultiple(sql);
  },
  async transaction(fn) {
    const tx = await client.transaction('write');
    const txDb = wrapExecutor(tx);
    try {
      const result = await fn(txDb);
      await tx.commit();
      return result;
    } catch (err) {
      try {
        await tx.rollback();
      } catch {
        // Ignore rollback error if transaction already closed
      }
      throw err;
    } finally {
      try {
        tx.close();
      } catch {
        // Ignore close error
      }
    }
  },
};

export function asyncHandler(fn) {
  return (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
}

export function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

export function verifyPassword(password, stored) {
  if (!stored || !stored.includes(':')) return false;
  const [salt, original] = stored.split(':');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return crypto.timingSafeEqual(Buffer.from(original, 'hex'), Buffer.from(derived, 'hex'));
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
  const map = {};
  for (const part of jakartaPartsFmt.formatToParts(date)) {
    if (part.type !== 'literal') map[part.type] = part.value;
  }
  return map;
}

export function localDateStr(date = new Date()) {
  const { year, month, day } = getJakartaParts(date);
  return `${year}-${month}-${day}`;
}

export function localDateTimeStr(date = new Date()) {
  const { year, month, day, hour, minute, second } = getJakartaParts(date);
  return `${year}-${month}-${day} ${hour}:${minute}:${second}`;
}

export async function initSchema() {
  if (dbUrl.startsWith('file:')) {
    await db.exec(`PRAGMA journal_mode = ${IS_VERCEL ? 'DELETE' : 'WAL'};`);
  }
  await db.exec(`
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      role TEXT NOT NULL CHECK(role IN ('owner', 'kasir')),
      pin TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS shifts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      user_name TEXT NOT NULL,
      opened_at TEXT NOT NULL,
      closed_at TEXT,
      opening_cash INTEGER NOT NULL DEFAULT 0,
      expected_cash INTEGER NOT NULL DEFAULT 0,
      actual_cash INTEGER,
      cash_sales INTEGER NOT NULL DEFAULT 0,
      qris_sales INTEGER NOT NULL DEFAULT 0,
      expenses_cash INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open', 'closed')),
      notes TEXT DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS categories (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      icon TEXT NOT NULL DEFAULT '🍜',
      sort_order INTEGER NOT NULL DEFAULT 0,
      active INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS products (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      category_id INTEGER NOT NULL,
      sku TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      description TEXT DEFAULT '',
      price INTEGER NOT NULL,
      cost_price INTEGER NOT NULL DEFAULT 0,
      stock INTEGER NOT NULL DEFAULT 100,
      track_stock INTEGER NOT NULL DEFAULT 0,
      image_emoji TEXT NOT NULL DEFAULT '🍜',
      is_available INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      FOREIGN KEY (category_id) REFERENCES categories(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS modifier_groups (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      selection_type TEXT NOT NULL CHECK(selection_type IN ('single', 'multiple')),
      required INTEGER NOT NULL DEFAULT 0,
      min_select INTEGER NOT NULL DEFAULT 0,
      max_select INTEGER NOT NULL DEFAULT 10,
      sort_order INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS modifier_options (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      group_id INTEGER NOT NULL,
      name TEXT NOT NULL,
      price_delta INTEGER NOT NULL DEFAULT 0,
      sort_order INTEGER NOT NULL DEFAULT 0,
      is_available INTEGER NOT NULL DEFAULT 1,
      FOREIGN KEY (group_id) REFERENCES modifier_groups(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS product_modifier_groups (
      product_id INTEGER NOT NULL,
      group_id INTEGER NOT NULL,
      PRIMARY KEY (product_id, group_id),
      FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE,
      FOREIGN KEY (group_id) REFERENCES modifier_groups(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS restaurant_tables (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      table_number TEXT UNIQUE NOT NULL,
      label TEXT NOT NULL,
      area TEXT NOT NULL DEFAULT 'Indoor',
      capacity INTEGER NOT NULL DEFAULT 4,
      status TEXT NOT NULL DEFAULT 'available' CHECK(status IN ('available', 'occupied', 'merged')),
      current_order_id INTEGER,
      merged_into_table_id INTEGER,
      sort_order INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS orders (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      invoice_number TEXT UNIQUE NOT NULL,
      order_type TEXT NOT NULL CHECK(order_type IN ('dine_in', 'takeaway')),
      table_id INTEGER,
      table_label TEXT DEFAULT '',
      customer_name TEXT DEFAULT 'Tamu',
      guest_count INTEGER NOT NULL DEFAULT 1,
      user_id INTEGER NOT NULL,
      cashier_name TEXT NOT NULL,
      shift_id INTEGER,
      status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open', 'paid', 'void', 'merged')),
      subtotal INTEGER NOT NULL DEFAULT 0,
      item_discount_total INTEGER NOT NULL DEFAULT 0,
      order_discount_type TEXT NOT NULL DEFAULT 'none' CHECK(order_discount_type IN ('none', 'percent', 'fixed')),
      order_discount_value INTEGER NOT NULL DEFAULT 0,
      order_discount_amount INTEGER NOT NULL DEFAULT 0,
      tax_percent INTEGER NOT NULL DEFAULT 0,
      tax_amount INTEGER NOT NULL DEFAULT 0,
      service_percent INTEGER NOT NULL DEFAULT 0,
      service_amount INTEGER NOT NULL DEFAULT 0,
      grand_total INTEGER NOT NULL DEFAULT 0,
      payment_method TEXT CHECK(payment_method IN ('tunai', 'qris')),
      cash_received INTEGER DEFAULT 0,
      cash_change INTEGER DEFAULT 0,
      qris_ref TEXT DEFAULT '',
      notes TEXT DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      paid_at TEXT
    );

    CREATE TABLE IF NOT EXISTS order_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_id INTEGER NOT NULL,
      product_id INTEGER,
      product_name TEXT NOT NULL,
      category_name TEXT DEFAULT '',
      unit_price INTEGER NOT NULL,
      modifiers_json TEXT NOT NULL DEFAULT '[]',
      modifiers_total INTEGER NOT NULL DEFAULT 0,
      quantity INTEGER NOT NULL DEFAULT 1,
      discount_type TEXT NOT NULL DEFAULT 'none' CHECK(discount_type IN ('none', 'percent', 'fixed')),
      discount_value INTEGER NOT NULL DEFAULT 0,
      discount_amount INTEGER NOT NULL DEFAULT 0,
      line_subtotal INTEGER NOT NULL DEFAULT 0,
      line_total INTEGER NOT NULL DEFAULT 0,
      notes TEXT DEFAULT '',
      FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS daily_counters (
      date_key TEXT NOT NULL,
      order_type TEXT NOT NULL,
      last_seq INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (date_key, order_type)
    );

    CREATE TABLE IF NOT EXISTS suppliers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      contact_person TEXT DEFAULT '',
      phone TEXT DEFAULT '',
      address TEXT DEFAULT '',
      category TEXT DEFAULT 'Bahan Baku',
      notes TEXT DEFAULT '',
      active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS purchases (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      purchase_number TEXT UNIQUE NOT NULL,
      supplier_id INTEGER,
      supplier_name TEXT NOT NULL,
      purchase_date TEXT NOT NULL,
      supplier_invoice_no TEXT DEFAULT '',
      total_amount INTEGER NOT NULL DEFAULT 0,
      payment_status TEXT NOT NULL DEFAULT 'lunas' CHECK(payment_status IN ('lunas', 'tempo')),
      notes TEXT DEFAULT '',
      user_id INTEGER NOT NULL,
      created_by_name TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS purchase_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      purchase_id INTEGER NOT NULL,
      product_id INTEGER,
      item_name TEXT NOT NULL,
      qty REAL NOT NULL,
      unit TEXT NOT NULL DEFAULT 'pcs',
      unit_cost INTEGER NOT NULL,
      total_cost INTEGER NOT NULL,
      FOREIGN KEY (purchase_id) REFERENCES purchases(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS expenses (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      expense_date TEXT NOT NULL,
      category TEXT NOT NULL,
      title TEXT NOT NULL,
      amount INTEGER NOT NULL,
      payment_source TEXT NOT NULL DEFAULT 'kas_kasir' CHECK(payment_source IN ('kas_kasir', 'transfer_owner')),
      notes TEXT DEFAULT '',
      user_id INTEGER NOT NULL,
      created_by_name TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
  `);
}

export async function generateInvoiceNumber(orderType, date = new Date(), exec = db) {
  const dateKey = localDateStr(date).replace(/-/g, '');
  const prefix = orderType === 'dine_in' ? 'MIKU-DI' : 'MIKU-TA';
  const row = await exec.get(
    'SELECT last_seq FROM daily_counters WHERE date_key = ? AND order_type = ?',
    dateKey,
    orderType
  );
  const nextSeq = (row?.last_seq ?? 0) + 1;
  await exec.run(
    `INSERT INTO daily_counters (date_key, order_type, last_seq)
     VALUES (?, ?, ?)
     ON CONFLICT(date_key, order_type) DO UPDATE SET last_seq = excluded.last_seq`,
    dateKey,
    orderType,
    nextSeq
  );
  return `${prefix}-${dateKey}-${String(nextSeq).padStart(4, '0')}`;
}

export async function seedIfEmpty() {
  const userCountRow = await db.get('SELECT COUNT(*) AS cnt FROM users');
  if (Number(userCountRow?.cnt || 0) > 0) return;

  const now = localDateTimeStr();
  const today = localDateStr();

  await db.transaction(async (tx) => {
    const again = await tx.get('SELECT COUNT(*) AS cnt FROM users');
    if (Number(again?.cnt || 0) > 0) return;

    // 1. Users (Owner & Kasir)
    const userSql = `INSERT INTO users (username, name, role, pin, password_hash, active, created_at)
       VALUES (?, ?, ?, ?, ?, 1, ?)`;
    await tx.run(userSql, 'owner', 'Miku Owner', 'owner', '1234', hashPassword('owner123'), now);
    await tx.run(userSql, 'kasir1', 'Salsa (Kasir)', 'kasir', '1111', hashPassword('kasir123'), now);
    await tx.run(userSql, 'kasir2', 'Raka (Kasir)', 'kasir', '2222', hashPassword('kasir123'), now);

    // 2. Settings
    const defaultSettings = {
      restaurant_name: 'MIKU — Mie Pedas',
      restaurant_tagline: 'Pedasnya Bikin Nagih, Vibes-nya Bikin Betah',
      address: 'Jl. Kemang Raya No. 88, Jakarta Selatan',
      phone: '0812-8899-2026',
      receipt_footer: 'Terima kasih sudah kepedasan bersama Miku! Follow IG @miku.miepedas',
      tax_percent: '10',
      service_percent: '0',
      qris_merchant_name: 'MIKU MIE PEDAS',
      qris_nmid: 'ID1026008812345',
      system_open: 'true',
    };
    for (const [k, v] of Object.entries(defaultSettings)) {
      await tx.run('INSERT INTO settings (key, value) VALUES (?, ?)', k, v);
    }

    // 3. Categories
    const catSql = 'INSERT INTO categories (name, icon, sort_order, active) VALUES (?, ?, ?, 1)';
    const catMiePedas = (await tx.run(catSql, 'Mie Pedas', '🌶️', 1)).lastInsertRowid;
    const catMieYamin = (await tx.run(catSql, 'Mie Yamin & Kuah', '🍜', 2)).lastInsertRowid;
    const catDimsum = (await tx.run(catSql, 'Dimsum & Gorengan', '🥟', 3)).lastInsertRowid;
    const catMinuman = (await tx.run(catSql, 'Minuman Segar', '🧋', 4)).lastInsertRowid;
    const catPaket = (await tx.run(catSql, 'Paket Hemat', '🍱', 5)).lastInsertRowid;

    // 4. Modifier Groups & Options
    const grpSql = `INSERT INTO modifier_groups (name, selection_type, required, min_select, max_select, sort_order)
       VALUES (?, ?, ?, ?, ?, ?)`;
    const optSql = `INSERT INTO modifier_options (group_id, name, price_delta, sort_order, is_available)
       VALUES (?, ?, ?, ?, 1)`;

    const gLevel = (await tx.run(grpSql, 'Level Pedas', 'single', 1, 1, 1, 1)).lastInsertRowid;
    const levelOpts = [
      ['Level 0 (Ori / Tidak Pedas)', 0],
      ['Level 1 (Pedas Santai)', 0],
      ['Level 2 (Pedas Nikmat)', 0],
      ['Level 3 (Pedas Nampol)', 1000],
      ['Level 4 (Extra Garang)', 2000],
      ['Level 5 (Miku Inferno)', 3000],
    ];
    for (let i = 0; i < levelOpts.length; i++) {
      await tx.run(optSql, gLevel, levelOpts[i][0], levelOpts[i][1], i + 1);
    }

    const gTekstur = (await tx.run(grpSql, 'Pilihan Mie', 'single', 1, 1, 1, 2)).lastInsertRowid;
    const teksturOpts = [
      ['Mie Keriting Signature', 0],
      ['Mie Lebar Kenyal', 1000],
      ['Kwetiau', 1500],
    ];
    for (let i = 0; i < teksturOpts.length; i++) {
      await tx.run(optSql, gTekstur, teksturOpts[i][0], teksturOpts[i][1], i + 1);
    }

    const gTopping = (await tx.run(grpSql, 'Add-on Topping', 'multiple', 0, 0, 5, 3)).lastInsertRowid;
    const toppingOpts = [
      ['Pangsit Goreng (2 pcs)', 4000],
      ['Ceker Pedas Empuk', 5000],
      ['Bakso Sapi (3 pcs)', 5000],
      ['Telur Mata Sapi', 4000],
      ['Keju Mozzarella Torch', 7000],
      ['Ekstra Ayam Cincang', 5000],
    ];
    for (let i = 0; i < toppingOpts.length; i++) {
      await tx.run(optSql, gTopping, toppingOpts[i][0], toppingOpts[i][1], i + 1);
    }

    const gDrinkOpt = (await tx.run(grpSql, 'Es & Gula', 'single', 1, 1, 1, 4)).lastInsertRowid;
    const drinkOpts = [
      ['Normal Ice / Normal Sugar', 0],
      ['Less Ice / Normal Sugar', 0],
      ['Less Sugar', 0],
      ['Extra Jelly Lychee', 3000],
    ];
    for (let i = 0; i < drinkOpts.length; i++) {
      await tx.run(optSql, gDrinkOpt, drinkOpts[i][0], drinkOpts[i][1], i + 1);
    }

    const gSauce = (await tx.run(grpSql, 'Saus Cocol', 'single', 0, 0, 1, 5)).lastInsertRowid;
    const sauceOpts = [
      ['Chili Oil Miku', 0],
      ['Mayo Mentai', 2500],
      ['Saus Keju', 3000],
    ];
    for (let i = 0; i < sauceOpts.length; i++) {
      await tx.run(optSql, gSauce, sauceOpts[i][0], sauceOpts[i][1], i + 1);
    }

    // 5. Products
    const prodSql = `INSERT INTO products (category_id, sku, name, description, price, cost_price, stock, track_stock, image_emoji, is_available, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`;
    const attachSql = 'INSERT INTO product_modifier_groups (product_id, group_id) VALUES (?, ?)';

    const p1 = (await tx.run(prodSql, catMiePedas, 'MK-001', 'Miku Mie Jebew Original', 'Mie pedas chili oil khas Miku dengan ayam cincang gurih & pangsit renyah', 18000, 8500, 120, 1, '🔥', now)).lastInsertRowid;
    const p2 = (await tx.run(prodSql, catMiePedas, 'MK-002', 'Miku Mie Hompimpa', 'Mie gurih manis pedas dengan taburan bawang goreng dan taburan nori', 19000, 9000, 100, 1, '🌶️', now)).lastInsertRowid;
    const p3 = (await tx.run(prodSql, catMiePedas, 'MK-003', 'Miku Mie Carbonara Pedas', 'Perpaduan creamy keju dan chili oil pedas yang bikin nagih', 24000, 11500, 60, 1, '🧀', now)).lastInsertRowid;
    const p4 = (await tx.run(prodSql, catMieYamin, 'MK-004', 'Mie Yamin Manis Spesial', 'Mie yamin kecap manis klasik dengan kaldu ayam kampung terpisah', 18000, 8500, 80, 1, '🍜', now)).lastInsertRowid;
    const p5 = (await tx.run(prodSql, catMieYamin, 'MK-005', 'Mie Kuah Tomyum Pedas', 'Mie kuah asam pedas segar dengan udang, bakso ikan, dan jamur', 25000, 12000, 45, 1, '🍲', now)).lastInsertRowid;

    for (const pid of [p1, p2, p3]) {
      await tx.run(attachSql, pid, gLevel);
      await tx.run(attachSql, pid, gTekstur);
      await tx.run(attachSql, pid, gTopping);
    }
    for (const pid of [p4, p5]) {
      await tx.run(attachSql, pid, gTekstur);
      await tx.run(attachSql, pid, gTopping);
    }
    await tx.run(attachSql, p5, gLevel);

    const d1 = (await tx.run(prodSql, catDimsum, 'DS-001', 'Udang Rambutan (3 pcs)', 'Crispy di luar, udang juicy di dalam', 14000, 6500, 75, 1, '🍤', now)).lastInsertRowid;
    const d2 = (await tx.run(prodSql, catDimsum, 'DS-002', 'Siomay Ayam Udang (4 pcs)', 'Dimsum kukus hangat dengan chili oil', 13000, 6000, 90, 1, '🥟', now)).lastInsertRowid;
    const d3 = (await tx.run(prodSql, catDimsum, 'DS-003', 'Pangsit Goreng Isi Ayam (5 pcs)', 'Pangsit goreng renyah isi daging ayam berbumbu', 12000, 5000, 85, 1, '🥠', now)).lastInsertRowid;
    const d4 = (await tx.run(prodSql, catDimsum, 'DS-004', 'Gyoza Panggang (4 pcs)', 'Gyoza pan-seared gurih ala Miku', 15000, 7000, 12, 1, '🍥', now)).lastInsertRowid;
    for (const pid of [d1, d2, d3, d4]) {
      await tx.run(attachSql, pid, gSauce);
    }

    const m1 = (await tx.run(prodSql, catMinuman, 'DR-001', 'Es Teh Tosca Miku (Butterfly Pea)', 'Es teh bunga telang lemon segar berwarna tosca ikonik', 10000, 3500, 150, 1, '🧊', now)).lastInsertRowid;
    const m2 = (await tx.run(prodSql, catMinuman, 'DR-002', 'Es Jeruk Yuzu Nipis', 'Pereda pedas paling ampuh dengan kesegaran yuzu', 12000, 4500, 120, 1, '🍋', now)).lastInsertRowid;
    const m3 = (await tx.run(prodSql, catMinuman, 'DR-003', 'Es Milo Dino Creamy', 'Susu coklat Milo kental penawar pedas', 15000, 6000, 80, 1, '🍫', now)).lastInsertRowid;
    await tx.run(prodSql, catMinuman, 'DR-004', 'Air Mineral 600ml', 'Air mineral dingin/biasa', 5000, 2000, 200, 1, '💧', now);
    for (const pid of [m1, m2, m3]) {
      await tx.run(attachSql, pid, gDrinkOpt);
    }

    const pk1 = (await tx.run(prodSql, catPaket, 'PK-001', 'Paket Berdua Hemat', '2 Mie Jebew + 1 Udang Rambutan + 2 Es Teh Tosca', 59000, 28000, 40, 0, '🍱', now)).lastInsertRowid;
    const pk2 = (await tx.run(prodSql, catPaket, 'PK-002', 'Paket Solo Kenyang', '1 Mie Jebew + 1 Siomay Ayam + 1 Es Jeruk Yuzu', 38000, 18000, 50, 0, '🥡', now)).lastInsertRowid;
    for (const pid of [pk1, pk2]) {
      await tx.run(attachSql, pid, gLevel);
    }

    // 6. Tables (12 tables across Indoor, Outdoor, VIP)
    const tableSql = `INSERT INTO restaurant_tables (table_number, label, area, capacity, status, sort_order)
       VALUES (?, ?, ?, ?, 'available', ?)`;
    const tablesSeed = [
      ['T01', 'Meja 01', 'Indoor', 2, 1],
      ['T02', 'Meja 02', 'Indoor', 2, 2],
      ['T03', 'Meja 03', 'Indoor', 4, 3],
      ['T04', 'Meja 04', 'Indoor', 4, 4],
      ['T05', 'Meja 05', 'Indoor', 4, 5],
      ['T06', 'Meja 06', 'Indoor', 6, 6],
      ['T07', 'Meja 07', 'Outdoor', 4, 7],
      ['T08', 'Meja 08', 'Outdoor', 4, 8],
      ['T09', 'Meja 09', 'Outdoor', 4, 9],
      ['T10', 'Meja 10', 'Outdoor', 6, 10],
      ['VIP1', 'VIP Lesehan 1', 'VIP', 8, 11],
      ['VIP2', 'VIP Lesehan 2', 'VIP', 8, 12],
    ];
    for (const t of tablesSeed) {
      await tx.run(tableSql, ...t);
    }

    // 7. Suppliers
    const supSql = `INSERT INTO suppliers (name, contact_person, phone, address, category, notes, active, created_at)
       VALUES (?, ?, ?, ?, ?, ?, 1, ?)`;
    const sup1 = (await tx.run(supSql, 'CV Mie Segar Nusantara', 'Pak Hendra', '0811-2233-4455', 'Pasar Induk Kramat Jati Blok B2', 'Mie & Tepung', 'Pengiriman setiap pagi jam 07.00', now)).lastInsertRowid;
    await tx.run(supSql, 'Cabai & Rempah Jaya', 'Bu Sari', '0813-5566-7788', 'Pasar Minggu Los Sayur 14', 'Bumbu & Cabai', 'Cabai rawit merah & bawang putih', now);
    const sup3 = (await tx.run(supSql, 'Dimsum Factory Jakarta', 'Koh Alex', '0818-9900-1122', 'Ruko Mangga Dua Square', 'Frozen Dimsum & Topping', 'Minimal order 10 pack', now)).lastInsertRowid;
    await tx.run(supSql, 'Kemasan Miku Pack', 'Mas Dimas', '0856-3344-5566', 'Bekasi Barat Industrial Park', 'Packaging', 'Bowl paper, sumpit, plastik takeaway', now);

    // 8. Active Shift for Kasir 1
    const shiftId = (
      await tx.run(
        `INSERT INTO shifts (user_id, user_name, opened_at, opening_cash, status, notes)
         VALUES (2, 'Salsa (Kasir)', ?, 300000, 'open', 'Shift Pagi - Kas awal Rp 300.000')`,
        `${today} 09:00:00`
      )
    ).lastInsertRowid;

    // 9. Sample Purchases today
    const purchSql = `INSERT INTO purchases (purchase_number, supplier_id, supplier_name, purchase_date, supplier_invoice_no, total_amount, payment_status, notes, user_id, created_by_name, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, 'Miku Owner', ?)`;
    const purchItemSql = `INSERT INTO purchase_items (purchase_id, product_id, item_name, qty, unit, unit_cost, total_cost)
       VALUES (?, ?, ?, ?, ?, ?, ?)`;

    const pur1 = (await tx.run(purchSql, `PO-${today.replace(/-/g, '')}-001`, sup1, 'CV Mie Segar Nusantara', today, 'INV-MSN-882', 450000, 'lunas', 'Stok mie harian', `${today} 07:30:00`)).lastInsertRowid;
    await tx.run(purchItemSql, pur1, null, 'Mie Keriting Basah Premium', 30, 'kg', 15000, 450000);

    const pur2 = (await tx.run(purchSql, `PO-${today.replace(/-/g, '')}-002`, sup3, 'Dimsum Factory Jakarta', today, 'DFJ-2041', 360000, 'lunas', 'Restock siomay & udang rambutan', `${today} 08:15:00`)).lastInsertRowid;
    await tx.run(purchItemSql, pur2, d1, 'Udang Rambutan Frozen (pack 30)', 4, 'pack', 50000, 200000);
    await tx.run(purchItemSql, pur2, d2, 'Siomay Ayam Udang (pack 40)', 4, 'pack', 40000, 160000);

    // 10. Sample Expenses today
    const expSql = `INSERT INTO expenses (expense_date, category, title, amount, payment_source, notes, user_id, created_by_name, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`;
    await tx.run(expSql, today, 'Gas & Listrik', 'Tabung Gas LPG 12kg (2 buah)', 220000, 'kas_kasir', 'Untuk kompor rebus mie', 2, 'Salsa (Kasir)', `${today} 09:20:00`);
    await tx.run(expSql, today, 'Bahan Baku Harian', 'Es Batu Kristal 3 Karung', 45000, 'kas_kasir', 'Stok minuman siang', 2, 'Salsa (Kasir)', `${today} 10:05:00`);

    // 11. Sample Orders today
    const ordSql = `INSERT INTO orders (
      invoice_number, order_type, table_id, table_label, customer_name, guest_count,
      user_id, cashier_name, shift_id, status,
      subtotal, item_discount_total, order_discount_type, order_discount_value, order_discount_amount,
      tax_percent, tax_amount, service_percent, service_amount, grand_total,
      payment_method, cash_received, cash_change, qris_ref, notes, created_at, updated_at, paid_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`;
    const ordItemSql = `INSERT INTO order_items (
      order_id, product_id, product_name, category_name, unit_price,
      modifiers_json, modifiers_total, quantity,
      discount_type, discount_value, discount_amount, line_subtotal, line_total, notes
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`;

    const inv1 = await generateInvoiceNumber('dine_in', new Date(), tx);
    const o1 = (
      await tx.run(
        ordSql,
        inv1, 'dine_in', 1, 'Meja 01', 'Nadia', 2,
        2, 'Salsa (Kasir)', shiftId, 'paid',
        55000, 0, 'none', 0, 0,
        10, 5500, 0, 0, 60500,
        'qris', 0, 0, 'QRIS-MK88219', 'Jangan terlalu banyak daun bawang', `${today} 11:10:00`, `${today} 11:45:00`, `${today} 11:45:00`
      )
    ).lastInsertRowid;
    await tx.run(
      ordItemSql,
      o1, p1, 'Miku Mie Jebew Original', 'Mie Pedas', 18000,
      JSON.stringify([
        { group: 'Level Pedas', name: 'Level 3 (Pedas Nampol)', price_delta: 1000 },
        { group: 'Pilihan Mie', name: 'Mie Keriting Signature', price_delta: 0 },
        { group: 'Add-on Topping', name: 'Pangsit Goreng (2 pcs)', price_delta: 4000 },
      ]),
      5000, 1, 'none', 0, 0, 23000, 23000, ''
    );
    await tx.run(
      ordItemSql,
      o1, m1, 'Es Teh Tosca Miku (Butterfly Pea)', 'Minuman Segar', 10000,
      JSON.stringify([{ group: 'Es & Gula', name: 'Normal Ice / Normal Sugar', price_delta: 0 }]),
      0, 2, 'none', 0, 0, 20000, 20000, ''
    );
    await tx.run(
      ordItemSql,
      o1, d3, 'Pangsit Goreng Isi Ayam (5 pcs)', 'Dimsum & Gorengan', 12000,
      JSON.stringify([{ group: 'Saus Cocol', name: 'Chili Oil Miku', price_delta: 0 }]),
      0, 1, 'none', 0, 0, 12000, 12000, ''
    );

    const inv2 = await generateInvoiceNumber('takeaway', new Date(), tx);
    const o2 = (
      await tx.run(
        ordSql,
        inv2, 'takeaway', null, 'Takeaway', 'Budi (GoFood Pickup)', 1,
        2, 'Salsa (Kasir)', shiftId, 'paid',
        45000, 0, 'percent', 10, 4500,
        10, 4050, 0, 0, 44550,
        'tunai', 50000, 5450, '', 'Sambal pisah ya kak', `${today} 12:15:00`, `${today} 12:20:00`, `${today} 12:20:00`
      )
    ).lastInsertRowid;
    await tx.run(
      ordItemSql,
      o2, p2, 'Miku Mie Hompimpa', 'Mie Pedas', 19000,
      JSON.stringify([
        { group: 'Level Pedas', name: 'Level 4 (Extra Garang)', price_delta: 2000 },
        { group: 'Pilihan Mie', name: 'Mie Lebar Kenyal', price_delta: 1000 },
      ]),
      3000, 1, 'none', 0, 0, 22000, 22000, 'Pisah kuah kaldu'
    );
    await tx.run(
      ordItemSql,
      o2, p1, 'Miku Mie Jebew Original', 'Mie Pedas', 18000,
      JSON.stringify([
        { group: 'Level Pedas', name: 'Level 2 (Pedas Nikmat)', price_delta: 0 },
        { group: 'Add-on Topping', name: 'Ceker Pedas Empuk', price_delta: 5000 },
      ]),
      5000, 1, 'none', 0, 0, 23000, 23000, ''
    );

    const inv3 = await generateInvoiceNumber('dine_in', new Date(), tx);
    const o3 = (
      await tx.run(
        ordSql,
        inv3, 'dine_in', 3, 'Meja 03', 'Rina & Friends', 3,
        2, 'Salsa (Kasir)', shiftId, 'open',
        47000, 0, 'none', 0, 0,
        10, 4700, 0, 0, 51700,
        null, 0, 0, '', 'Meja dekat AC', `${today} 13:15:00`, `${today} 13:15:00`, null
      )
    ).lastInsertRowid;
    await tx.run(
      ordItemSql,
      o3, p3, 'Miku Mie Carbonara Pedas', 'Mie Pedas', 24000,
      JSON.stringify([
        { group: 'Level Pedas', name: 'Level 2 (Pedas Nikmat)', price_delta: 0 },
        { group: 'Add-on Topping', name: 'Keju Mozzarella Torch', price_delta: 7000 },
      ]),
      7000, 1, 'none', 0, 0, 31000, 31000, ''
    );
    await tx.run(
      ordItemSql,
      o3, d1, 'Udang Rambutan (3 pcs)', 'Dimsum & Gorengan', 14000,
      JSON.stringify([{ group: 'Saus Cocol', name: 'Mayo Mentai', price_delta: 2000 }]),
      2000, 1, 'none', 0, 0, 16000, 16000, ''
    );

    await tx.run(`UPDATE restaurant_tables SET status = 'occupied', current_order_id = ? WHERE id = 3`, o3);
  });
}
