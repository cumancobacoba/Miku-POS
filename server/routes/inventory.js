import { Router } from 'express';
import { db, localDateStr, localDateTimeStr } from '../db.js';
import { requireAuth, requireOwner } from '../auth.js';

export const inventoryRouter = Router();

// --- SUPPLIERS ---
inventoryRouter.get('/suppliers', requireAuth, (_req, res) => {
  const suppliers = db.prepare('SELECT * FROM suppliers ORDER BY active DESC, name ASC').all();
  res.json({ suppliers: suppliers.map((s) => ({ ...s, active: Boolean(s.active) })) });
});

inventoryRouter.post('/suppliers', requireAuth, requireOwner, (req, res) => {
  const { name, contact_person = '', phone = '', address = '', category = 'Bahan Baku', notes = '' } = req.body || {};
  if (!name?.trim()) return res.status(400).json({ error: 'Nama supplier wajib diisi.' });
  const r = db
    .prepare(
      `INSERT INTO suppliers (name, contact_person, phone, address, category, notes, active, created_at)
       VALUES (?, ?, ?, ?, ?, ?, 1, ?)`
    )
    .run(name.trim(), contact_person, phone, address, category, notes, localDateTimeStr());
  res.status(201).json({ supplier: db.prepare('SELECT * FROM suppliers WHERE id = ?').get(r.lastInsertRowid) });
});

inventoryRouter.put('/suppliers/:id', requireAuth, requireOwner, (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM suppliers WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'Supplier tidak ditemukan.' });
  const { name, contact_person, phone, address, category, notes, active } = req.body || {};
  db.prepare(
    `UPDATE suppliers SET name = ?, contact_person = ?, phone = ?, address = ?, category = ?, notes = ?, active = ? WHERE id = ?`
  ).run(
    name?.trim() ?? existing.name,
    contact_person ?? existing.contact_person,
    phone ?? existing.phone,
    address ?? existing.address,
    category ?? existing.category,
    notes ?? existing.notes,
    active !== undefined ? (active ? 1 : 0) : existing.active,
    id
  );
  res.json({ supplier: db.prepare('SELECT * FROM suppliers WHERE id = ?').get(id) });
});

inventoryRouter.delete('/suppliers/:id', requireAuth, requireOwner, (req, res) => {
  db.prepare('DELETE FROM suppliers WHERE id = ?').run(Number(req.params.id));
  res.json({ ok: true });
});

// --- PURCHASES (PEMBELIAN) ---
inventoryRouter.get('/purchases', requireAuth, (req, res) => {
  const { date } = req.query;
  const rows = date
    ? db.prepare('SELECT * FROM purchases WHERE purchase_date = ? ORDER BY id DESC').all(String(date))
    : db.prepare('SELECT * FROM purchases ORDER BY purchase_date DESC, id DESC LIMIT 100').all();

  const itemStmt = db.prepare('SELECT * FROM purchase_items WHERE purchase_id = ? ORDER BY id ASC');
  const purchases = rows.map((p) => ({ ...p, items: itemStmt.all(p.id) }));
  res.json({ purchases });
});

inventoryRouter.post('/purchases', requireAuth, requireOwner, (req, res) => {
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
    const sup = db.prepare('SELECT name FROM suppliers WHERE id = ?').get(Number(supplier_id));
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
  const countToday = db
    .prepare('SELECT COUNT(*) AS cnt FROM purchases WHERE purchase_date = ?')
    .get(purchase_date).cnt;
  const purchaseNumber = `PO-${dateKey}-${String(countToday + 1).padStart(3, '0')}`;

  let createdId;
  db.exec('BEGIN');
  try {
    const r = db
      .prepare(
        `INSERT INTO purchases (
          purchase_number, supplier_id, supplier_name, purchase_date, supplier_invoice_no,
          total_amount, payment_status, notes, user_id, created_by_name, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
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

    const insItem = db.prepare(
      `INSERT INTO purchase_items (purchase_id, product_id, item_name, qty, unit, unit_cost, total_cost)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    );
    const addStock = db.prepare('UPDATE products SET stock = stock + ? WHERE id = ?');

    for (const it of normalizedItems) {
      insItem.run(createdId, it.product_id, it.item_name, it.qty, it.unit, it.unit_cost, it.total_cost);
      if (it.product_id) {
        addStock.run(Math.round(it.qty), it.product_id);
      }
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  const created = db.prepare('SELECT * FROM purchases WHERE id = ?').get(createdId);
  created.items = db.prepare('SELECT * FROM purchase_items WHERE purchase_id = ?').all(createdId);
  res.status(201).json({ purchase: created });
});

inventoryRouter.patch('/purchases/:id/status', requireAuth, requireOwner, (req, res) => {
  const id = Number(req.params.id);
  const { payment_status } = req.body || {};
  db.prepare('UPDATE purchases SET payment_status = ? WHERE id = ?').run(
    payment_status === 'tempo' ? 'tempo' : 'lunas',
    id
  );
  res.json({ ok: true });
});

inventoryRouter.delete('/purchases/:id', requireAuth, requireOwner, (req, res) => {
  db.prepare('DELETE FROM purchases WHERE id = ?').run(Number(req.params.id));
  res.json({ ok: true });
});

// --- EXPENSES (PENGELUARAN) ---
inventoryRouter.get('/expenses', requireAuth, (req, res) => {
  const { date } = req.query;
  const expenses = date
    ? db.prepare('SELECT * FROM expenses WHERE expense_date = ? ORDER BY id DESC').all(String(date))
    : db.prepare('SELECT * FROM expenses ORDER BY expense_date DESC, id DESC LIMIT 100').all();
  res.json({ expenses });
});

inventoryRouter.post('/expenses', requireAuth, (req, res) => {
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
  const r = db
    .prepare(
      `INSERT INTO expenses (expense_date, category, title, amount, payment_source, notes, user_id, created_by_name, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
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
  res.status(201).json({ expense: db.prepare('SELECT * FROM expenses WHERE id = ?').get(r.lastInsertRowid) });
});

inventoryRouter.delete('/expenses/:id', requireAuth, requireOwner, (req, res) => {
  db.prepare('DELETE FROM expenses WHERE id = ?').run(Number(req.params.id));
  res.json({ ok: true });
});
