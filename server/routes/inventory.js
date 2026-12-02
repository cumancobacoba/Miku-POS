import { Router } from 'express';
import { db, asyncHandler, localDateStr, localDateTimeStr } from '../db.js';
import { requireAuth, requireOwner } from '../auth.js';

export const inventoryRouter = Router();

// --- SUPPLIERS ---
inventoryRouter.get(
  '/suppliers',
  requireAuth,
  asyncHandler(async (_req, res) => {
    const suppliers = await db.all('SELECT * FROM suppliers ORDER BY active DESC, name ASC');
    res.json({ suppliers: suppliers.map((s) => ({ ...s, active: Boolean(s.active) })) });
  })
);

inventoryRouter.post(
  '/suppliers',
  requireAuth,
  requireOwner,
  asyncHandler(async (req, res) => {
    const {
      name,
      contact_person = '',
      phone = '',
      address = '',
      category = 'Bahan Baku',
      notes = '',
    } = req.body || {};
    if (!name?.trim()) return res.status(400).json({ error: 'Nama supplier wajib diisi.' });
    const r = await db.run(
      `INSERT INTO suppliers (name, contact_person, phone, address, category, notes, active, created_at)
       VALUES (?, ?, ?, ?, ?, ?, 1, ?)`,
      name.trim(),
      contact_person,
      phone,
      address,
      category,
      notes,
      localDateTimeStr()
    );
    const supplier = await db.get('SELECT * FROM suppliers WHERE id = ?', r.lastInsertRowid);
    res.status(201).json({ supplier });
  })
);

inventoryRouter.put(
  '/suppliers/:id',
  requireAuth,
  requireOwner,
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    const existing = await db.get('SELECT * FROM suppliers WHERE id = ?', id);
    if (!existing) return res.status(404).json({ error: 'Supplier tidak ditemukan.' });
    const { name, contact_person, phone, address, category, notes, active } = req.body || {};
    await db.run(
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
    const supplier = await db.get('SELECT * FROM suppliers WHERE id = ?', id);
    res.json({ supplier });
  })
);

inventoryRouter.delete(
  '/suppliers/:id',
  requireAuth,
  requireOwner,
  asyncHandler(async (req, res) => {
    await db.run('DELETE FROM suppliers WHERE id = ?', Number(req.params.id));
    res.json({ ok: true });
  })
);

// --- PURCHASES (PEMBELIAN) ---
inventoryRouter.get(
  '/purchases',
  requireAuth,
  asyncHandler(async (req, res) => {
    const { date } = req.query;
    const rows = date
      ? await db.all('SELECT * FROM purchases WHERE purchase_date = ? ORDER BY id DESC', String(date))
      : await db.all('SELECT * FROM purchases ORDER BY purchase_date DESC, id DESC LIMIT 100');

    const itemsMap = new Map();
    if (rows.length > 0) {
      const ids = rows.map((p) => p.id);
      const placeholders = ids.map(() => '?').join(',');
      const allItems = await db.all(
        `SELECT * FROM purchase_items WHERE purchase_id IN (${placeholders}) ORDER BY id ASC`,
        ...ids
      );
      for (const it of allItems) {
        if (!itemsMap.has(it.purchase_id)) itemsMap.set(it.purchase_id, []);
        itemsMap.get(it.purchase_id).push(it);
      }
    }

    const purchases = rows.map((p) => ({ ...p, items: itemsMap.get(p.id) || [] }));
    res.json({ purchases });
  })
);

inventoryRouter.post(
  '/purchases',
  requireAuth,
  requireOwner,
  asyncHandler(async (req, res) => {
    const {
      supplier_id,
      supplier_name,
      purchase_date = localDateStr(),
      supplier_invoice_no = '',
      payment_status = 'lunas',
      notes = '',
      items = [],
    } = req.body || {};

    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ error: 'Minimal 1 item pembelian wajib diisi.' });
    }

    let resolvedSupplierName = supplier_name?.trim() || 'Supplier Umum';
    if (supplier_id) {
      const sup = await db.get('SELECT name FROM suppliers WHERE id = ?', Number(supplier_id));
      if (sup) resolvedSupplierName = sup.name;
    }

    const normalizedItems = items.map((it) => {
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
      return res.status(400).json({ error: 'Nama item pembelian tidak boleh kosong.' });
    }

    const totalAmount = normalizedItems.reduce((s, it) => s + it.total_cost, 0);
    const dateKey = purchase_date.replace(/-/g, '');
    const countRow = await db.get(
      'SELECT COUNT(*) AS cnt FROM purchases WHERE purchase_date = ?',
      purchase_date
    );
    const purchaseNumber = `PO-${dateKey}-${String(Number(countRow?.cnt || 0) + 1).padStart(3, '0')}`;

    let createdId;
    await db.transaction(async (tx) => {
      const r = await tx.run(
        `INSERT INTO purchases (
          purchase_number, supplier_id, supplier_name, purchase_date, supplier_invoice_no,
          total_amount, payment_status, notes, user_id, created_by_name, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        purchaseNumber,
        supplier_id ? Number(supplier_id) : null,
        resolvedSupplierName,
        purchase_date,
        supplier_invoice_no,
        totalAmount,
        payment_status === 'tempo' ? 'tempo' : 'lunas',
        notes,
        req.user.id,
        req.user.name,
        localDateTimeStr()
      );
      createdId = r.lastInsertRowid;

      for (const it of normalizedItems) {
        await tx.run(
          `INSERT INTO purchase_items (purchase_id, product_id, item_name, qty, unit, unit_cost, total_cost)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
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

    const created = await db.get('SELECT * FROM purchases WHERE id = ?', createdId);
    created.items = await db.all('SELECT * FROM purchase_items WHERE purchase_id = ?', createdId);
    res.status(201).json({ purchase: created });
  })
);

inventoryRouter.patch(
  '/purchases/:id/status',
  requireAuth,
  requireOwner,
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    const { payment_status } = req.body || {};
    await db.run(
      'UPDATE purchases SET payment_status = ? WHERE id = ?',
      payment_status === 'tempo' ? 'tempo' : 'lunas',
      id
    );
    res.json({ ok: true });
  })
);

inventoryRouter.delete(
  '/purchases/:id',
  requireAuth,
  requireOwner,
  asyncHandler(async (req, res) => {
    await db.run('DELETE FROM purchases WHERE id = ?', Number(req.params.id));
    res.json({ ok: true });
  })
);

// --- EXPENSES (PENGELUARAN) ---
inventoryRouter.get(
  '/expenses',
  requireAuth,
  asyncHandler(async (req, res) => {
    const { date } = req.query;
    const expenses = date
      ? await db.all('SELECT * FROM expenses WHERE expense_date = ? ORDER BY id DESC', String(date))
      : await db.all('SELECT * FROM expenses ORDER BY expense_date DESC, id DESC LIMIT 100');
    res.json({ expenses });
  })
);

inventoryRouter.post(
  '/expenses',
  requireAuth,
  asyncHandler(async (req, res) => {
    const {
      expense_date = localDateStr(),
      category = 'Lain-lain',
      title,
      amount,
      payment_source = 'kas_kasir',
      notes = '',
    } = req.body || {};
    if (!title?.trim() || !(Number(amount) > 0)) {
      return res.status(400).json({ error: 'Judul pengeluaran dan nominal > 0 wajib diisi.' });
    }
    const r = await db.run(
      `INSERT INTO expenses (expense_date, category, title, amount, payment_source, notes, user_id, created_by_name, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      expense_date,
      category,
      title.trim(),
      Number(amount),
      payment_source === 'transfer_owner' ? 'transfer_owner' : 'kas_kasir',
      notes,
      req.user.id,
      req.user.name,
      localDateTimeStr()
    );
    const expense = await db.get('SELECT * FROM expenses WHERE id = ?', r.lastInsertRowid);
    res.status(201).json({ expense });
  })
);

inventoryRouter.delete(
  '/expenses/:id',
  requireAuth,
  requireOwner,
  asyncHandler(async (req, res) => {
    await db.run('DELETE FROM expenses WHERE id = ?', Number(req.params.id));
    res.json({ ok: true });
  })
);
