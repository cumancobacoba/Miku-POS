import { Router } from 'express';
import { db, asyncHandler, localDateTimeStr } from '../db.js';
import { requireAuth, requireOwner } from '../auth.js';

export const catalogRouter = Router();

async function getFullCatalog() {
  const [categories, products, groups, options, links] = await Promise.all([
    db.all('SELECT * FROM categories ORDER BY sort_order ASC, id ASC'),
    db.all(
      `SELECT p.*, c.name AS category_name
       FROM products p
       JOIN categories c ON c.id = p.category_id
       ORDER BY c.sort_order ASC, p.id ASC`
    ),
    db.all('SELECT * FROM modifier_groups ORDER BY sort_order ASC, id ASC'),
    db.all('SELECT * FROM modifier_options ORDER BY sort_order ASC, id ASC'),
    db.all('SELECT * FROM product_modifier_groups'),
  ]);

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

catalogRouter.get(
  '/full',
  requireAuth,
  asyncHandler(async (_req, res) => {
    res.json(await getFullCatalog());
  })
);

// Categories CRUD
catalogRouter.post(
  '/categories',
  requireAuth,
  requireOwner,
  asyncHandler(async (req, res) => {
    const { name, icon = '🍜', sort_order = 0 } = req.body || {};
    if (!name?.trim()) return res.status(400).json({ error: 'Nama kategori wajib diisi.' });
    const r = await db.run(
      'INSERT INTO categories (name, icon, sort_order, active) VALUES (?, ?, ?, 1)',
      name.trim(),
      icon,
      Number(sort_order) || 0
    );
    const category = await db.get('SELECT * FROM categories WHERE id = ?', r.lastInsertRowid);
    res.status(201).json({ category });
  })
);

catalogRouter.put(
  '/categories/:id',
  requireAuth,
  requireOwner,
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    const existing = await db.get('SELECT * FROM categories WHERE id = ?', id);
    if (!existing) return res.status(404).json({ error: 'Kategori tidak ditemukan.' });
    const { name, icon, sort_order, active } = req.body || {};
    await db.run(
      'UPDATE categories SET name = ?, icon = ?, sort_order = ?, active = ? WHERE id = ?',
      name ?? existing.name,
      icon ?? existing.icon,
      sort_order ?? existing.sort_order,
      active !== undefined ? (active ? 1 : 0) : existing.active,
      id
    );
    const category = await db.get('SELECT * FROM categories WHERE id = ?', id);
    res.json({ category });
  })
);

catalogRouter.delete(
  '/categories/:id',
  requireAuth,
  requireOwner,
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    const row = await db.get('SELECT COUNT(*) AS cnt FROM products WHERE category_id = ?', id);
    if (Number(row?.cnt || 0) > 0) {
      return res.status(400).json({ error: 'Kategori masih memiliki produk. Pindahkan atau hapus produk dahulu.' });
    }
    await db.run('DELETE FROM categories WHERE id = ?', id);
    res.json({ ok: true });
  })
);

// Products CRUD
catalogRouter.post(
  '/products',
  requireAuth,
  requireOwner,
  asyncHandler(async (req, res) => {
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
    await db.transaction(async (tx) => {
      const r = await tx.run(
        `INSERT INTO products (category_id, sku, name, description, price, cost_price, stock, track_stock, image_emoji, is_available, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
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
      for (const gid of modifier_group_ids) {
        await tx.run(
          'INSERT OR IGNORE INTO product_modifier_groups (product_id, group_id) VALUES (?, ?)',
          pid,
          Number(gid)
        );
      }
    });
    res.status(201).json(await getFullCatalog());
  })
);

catalogRouter.put(
  '/products/:id',
  requireAuth,
  requireOwner,
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    const existing = await db.get('SELECT * FROM products WHERE id = ?', id);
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

    await db.transaction(async (tx) => {
      await tx.run(
        `UPDATE products
         SET category_id = ?, sku = ?, name = ?, description = ?, price = ?, cost_price = ?, stock = ?, track_stock = ?, image_emoji = ?, is_available = ?
         WHERE id = ?`,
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
    res.json(await getFullCatalog());
  })
);

catalogRouter.patch(
  '/products/:id/toggle',
  requireAuth,
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    const existing = await db.get('SELECT * FROM products WHERE id = ?', id);
    if (!existing) return res.status(404).json({ error: 'Produk tidak ditemukan.' });
    const next = existing.is_available ? 0 : 1;
    await db.run('UPDATE products SET is_available = ? WHERE id = ?', next, id);
    res.json({ is_available: Boolean(next) });
  })
);

catalogRouter.delete(
  '/products/:id',
  requireAuth,
  requireOwner,
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    await db.run('DELETE FROM products WHERE id = ?', id);
    res.json({ ok: true });
  })
);

// Modifier Groups & Options CRUD
catalogRouter.post(
  '/modifiers',
  requireAuth,
  requireOwner,
  asyncHandler(async (req, res) => {
    const { name, selection_type = 'single', required = false, max_select = 5, options = [] } = req.body || {};
    if (!name?.trim()) return res.status(400).json({ error: 'Nama grup modifier wajib diisi.' });
    await db.transaction(async (tx) => {
      const r = await tx.run(
        `INSERT INTO modifier_groups (name, selection_type, required, min_select, max_select, sort_order)
         VALUES (?, ?, ?, ?, ?, 0)`,
        name.trim(),
        selection_type === 'multiple' ? 'multiple' : 'single',
        required ? 1 : 0,
        required ? 1 : 0,
        selection_type === 'single' ? 1 : Number(max_select) || 5
      );
      const gid = r.lastInsertRowid;
      for (let idx = 0; idx < options.length; idx++) {
        const o = options[idx];
        if (o.name?.trim()) {
          await tx.run(
            'INSERT INTO modifier_options (group_id, name, price_delta, sort_order, is_available) VALUES (?, ?, ?, ?, 1)',
            gid,
            o.name.trim(),
            Number(o.price_delta) || 0,
            idx + 1
          );
        }
      }
    });
    res.status(201).json(await getFullCatalog());
  })
);

catalogRouter.put(
  '/modifiers/:id',
  requireAuth,
  requireOwner,
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    const existing = await db.get('SELECT * FROM modifier_groups WHERE id = ?', id);
    if (!existing) return res.status(404).json({ error: 'Grup modifier tidak ditemukan.' });
    const { name, selection_type, required, max_select, options } = req.body || {};
    const nextType = selection_type ?? existing.selection_type;
    const nextReq = required !== undefined ? (required ? 1 : 0) : existing.required;

    await db.transaction(async (tx) => {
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
              'INSERT INTO modifier_options (group_id, name, price_delta, sort_order, is_available) VALUES (?, ?, ?, ?, ?)',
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
    res.json(await getFullCatalog());
  })
);

catalogRouter.delete(
  '/modifiers/:id',
  requireAuth,
  requireOwner,
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    await db.run('DELETE FROM modifier_groups WHERE id = ?', id);
    res.json({ ok: true });
  })
);
