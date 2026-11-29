import { Router } from 'express';
import { db, localDateTimeStr } from '../db.js';
import { requireAuth, requireOwner } from '../auth.js';

export const catalogRouter = Router();

function getFullCatalog() {
  const categories = db
    .prepare('SELECT * FROM categories ORDER BY sort_order ASC, id ASC')
    .all();
  const products = db
    .prepare(
      `SELECT p.*, c.name AS category_name
       FROM products p
       JOIN categories c ON c.id = p.category_id
       ORDER BY c.sort_order ASC, p.id ASC`
    )
    .all();
  const groups = db
    .prepare('SELECT * FROM modifier_groups ORDER BY sort_order ASC, id ASC')
    .all();
  const options = db
    .prepare('SELECT * FROM modifier_options ORDER BY sort_order ASC, id ASC')
    .all();
  const links = db.prepare('SELECT * FROM product_modifier_groups').all();

  const groupMap = new Map();
  for (const g of groups) {
    groupMap.set(g.id, { ...g, required: Boolean(g.required), options: [] });
  }
  for (const opt of options) {
    const grp = groupMap.get(opt.group_id);
    if (grp) grp.options.push({ ...opt, is_available: Boolean(opt.is_available) });
  }

  const prodModsMap = new Map();
  for (const link of links) {
    if (!prodModsMap.has(link.product_id)) prodModsMap.set(link.product_id, []);
    const grp = groupMap.get(link.group_id);
    if (grp) prodModsMap.get(link.product_id).push(grp);
  }

  const enrichedProducts = products.map((p) => ({
    ...p,
    track_stock: Boolean(p.track_stock),
    is_available: Boolean(p.is_available),
    modifier_groups: prodModsMap.get(p.id) || [],
    modifier_group_ids: (prodModsMap.get(p.id) || []).map((g) => g.id),
  }));

  return {
    categories: categories.map((c) => ({ ...c, active: Boolean(c.active) })),
    products: enrichedProducts,
    modifier_groups: Array.from(groupMap.values()),
  };
}

catalogRouter.get('/full', requireAuth, (_req, res) => {
  res.json(getFullCatalog());
});

// Categories CRUD
catalogRouter.post('/categories', requireAuth, requireOwner, (req, res) => {
  const { name, icon = '🍜', sort_order = 0 } = req.body || {};
  if (!name?.trim()) return res.status(400).json({ error: 'Nama kategori wajib diisi.' });
  const r = db
    .prepare('INSERT INTO categories (name, icon, sort_order, active) VALUES (?, ?, ?, 1)')
    .run(name.trim(), icon, Number(sort_order) || 0);
  res.status(201).json({ category: db.prepare('SELECT * FROM categories WHERE id = ?').get(r.lastInsertRowid) });
});

catalogRouter.put('/categories/:id', requireAuth, requireOwner, (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM categories WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'Kategori tidak ditemukan.' });
  const { name, icon, sort_order, active } = req.body || {};
  db.prepare('UPDATE categories SET name = ?, icon = ?, sort_order = ?, active = ? WHERE id = ?').run(
    name ?? existing.name,
    icon ?? existing.icon,
    sort_order ?? existing.sort_order,
    active !== undefined ? (active ? 1 : 0) : existing.active,
    id
  );
  res.json({ category: db.prepare('SELECT * FROM categories WHERE id = ?').get(id) });
});

catalogRouter.delete('/categories/:id', requireAuth, requireOwner, (req, res) => {
  const id = Number(req.params.id);
  const count = db.prepare('SELECT COUNT(*) AS cnt FROM products WHERE category_id = ?').get(id).cnt;
  if (count > 0) {
    return res.status(400).json({ error: 'Kategori masih memiliki produk. Pindahkan atau hapus produk dahulu.' });
  }
  db.prepare('DELETE FROM categories WHERE id = ?').run(id);
  res.json({ ok: true });
});

// Products CRUD
catalogRouter.post('/products', requireAuth, requireOwner, (req, res) => {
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
  } = req.body || {};
  if (!category_id || !name?.trim() || price === undefined) {
    return res.status(400).json({ error: 'Kategori, nama produk, dan harga wajib diisi.' });
  }
  const finalSku = sku?.trim() || `MK-${Date.now().toString().slice(-5)}`;
  const r = db
    .prepare(
      `INSERT INTO products (category_id, sku, name, description, price, cost_price, stock, track_stock, image_emoji, is_available, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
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
  const pid = r.lastInsertRowid;
  const attach = db.prepare('INSERT OR IGNORE INTO product_modifier_groups (product_id, group_id) VALUES (?, ?)');
  for (const gid of modifier_group_ids) {
    attach.run(pid, Number(gid));
  }
  res.status(201).json(getFullCatalog());
});

catalogRouter.put('/products/:id', requireAuth, requireOwner, (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM products WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'Produk tidak ditemukan.' });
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
  } = req.body || {};
  db.prepare(
    `UPDATE products
     SET category_id = ?, sku = ?, name = ?, description = ?, price = ?, cost_price = ?, stock = ?, track_stock = ?, image_emoji = ?, is_available = ?
     WHERE id = ?`
  ).run(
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
    db.prepare('DELETE FROM product_modifier_groups WHERE product_id = ?').run(id);
    const attach = db.prepare('INSERT OR IGNORE INTO product_modifier_groups (product_id, group_id) VALUES (?, ?)');
    for (const gid of modifier_group_ids) attach.run(id, Number(gid));
  }
  res.json(getFullCatalog());
});

catalogRouter.patch('/products/:id/toggle', requireAuth, (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM products WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'Produk tidak ditemukan.' });
  const next = existing.is_available ? 0 : 1;
  db.prepare('UPDATE products SET is_available = ? WHERE id = ?').run(next, id);
  res.json({ is_available: Boolean(next) });
});

catalogRouter.delete('/products/:id', requireAuth, requireOwner, (req, res) => {
  const id = Number(req.params.id);
  db.prepare('DELETE FROM products WHERE id = ?').run(id);
  res.json({ ok: true });
});

// Modifier Groups & Options CRUD
catalogRouter.post('/modifiers', requireAuth, requireOwner, (req, res) => {
  const { name, selection_type = 'single', required = false, max_select = 5, options = [] } = req.body || {};
  if (!name?.trim()) return res.status(400).json({ error: 'Nama grup modifier wajib diisi.' });
  const r = db
    .prepare(
      `INSERT INTO modifier_groups (name, selection_type, required, min_select, max_select, sort_order)
       VALUES (?, ?, ?, ?, ?, 0)`
    )
    .run(
      name.trim(),
      selection_type === 'multiple' ? 'multiple' : 'single',
      required ? 1 : 0,
      required ? 1 : 0,
      selection_type === 'single' ? 1 : Number(max_select) || 5
    );
  const gid = r.lastInsertRowid;
  const insertOpt = db.prepare(
    'INSERT INTO modifier_options (group_id, name, price_delta, sort_order, is_available) VALUES (?, ?, ?, ?, 1)'
  );
  options.forEach((o, idx) => {
    if (o.name?.trim()) {
      insertOpt.run(gid, o.name.trim(), Number(o.price_delta) || 0, idx + 1);
    }
  });
  res.status(201).json(getFullCatalog());
});

catalogRouter.put('/modifiers/:id', requireAuth, requireOwner, (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM modifier_groups WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'Grup modifier tidak ditemukan.' });
  const { name, selection_type, required, max_select, options } = req.body || {};
  const nextType = selection_type ?? existing.selection_type;
  const nextReq = required !== undefined ? (required ? 1 : 0) : existing.required;
  db.prepare(
    `UPDATE modifier_groups SET name = ?, selection_type = ?, required = ?, min_select = ?, max_select = ? WHERE id = ?`
  ).run(
    name?.trim() ?? existing.name,
    nextType,
    nextReq,
    nextReq ? 1 : 0,
    nextType === 'single' ? 1 : Number(max_select ?? existing.max_select) || 5,
    id
  );
  if (Array.isArray(options)) {
    db.prepare('DELETE FROM modifier_options WHERE group_id = ?').run(id);
    const insertOpt = db.prepare(
      'INSERT INTO modifier_options (group_id, name, price_delta, sort_order, is_available) VALUES (?, ?, ?, ?, ?)'
    );
    options.forEach((o, idx) => {
      if (o.name?.trim()) {
        insertOpt.run(id, o.name.trim(), Number(o.price_delta) || 0, idx + 1, o.is_available === false ? 0 : 1);
      }
    });
  }
  res.json(getFullCatalog());
});

catalogRouter.delete('/modifiers/:id', requireAuth, requireOwner, (req, res) => {
  const id = Number(req.params.id);
  db.prepare('DELETE FROM modifier_groups WHERE id = ?').run(id);
  res.json({ ok: true });
});
