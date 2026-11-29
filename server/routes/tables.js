import { Router } from 'express';
import { db, localDateTimeStr } from '../db.js';
import { requireAuth, requireOwner } from '../auth.js';

export const tablesRouter = Router();

function recalculateOrderTotals(orderId) {
  const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId);
  if (!order) return null;
  const items = db.prepare('SELECT * FROM order_items WHERE order_id = ?').all(orderId);
  const subtotal = items.reduce((sum, it) => sum + it.line_total, 0);
  const itemDiscountTotal = items.reduce((sum, it) => sum + it.discount_amount, 0);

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

  db.prepare(
    `UPDATE orders
     SET subtotal = ?, item_discount_total = ?, order_discount_amount = ?, tax_amount = ?, service_amount = ?, grand_total = ?, updated_at = ?
     WHERE id = ?`
  ).run(subtotal, itemDiscountTotal, orderDiscountAmount, taxAmount, serviceAmount, grandTotal, localDateTimeStr(), orderId);
  return db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId);
}

export function getAllTables() {
  const tables = db
    .prepare('SELECT * FROM restaurant_tables ORDER BY sort_order ASC, id ASC')
    .all();

  const orderIds = tables.filter((t) => t.current_order_id).map((t) => t.current_order_id);
  const orderMap = new Map();
  if (orderIds.length > 0) {
    const placeholders = orderIds.map(() => '?').join(',');
    const orders = db
      .prepare(`SELECT * FROM orders WHERE id IN (${placeholders})`)
      .all(...orderIds);
    for (const o of orders) {
      const items = db.prepare('SELECT * FROM order_items WHERE order_id = ?').all(o.id);
      orderMap.set(o.id, {
        ...o,
        items: items.map((i) => ({ ...i, modifiers: JSON.parse(i.modifiers_json || '[]') })),
      });
    }
  }

  const mergedChildrenMap = new Map();
  for (const t of tables) {
    if (t.merged_into_table_id) {
      if (!mergedChildrenMap.has(t.merged_into_table_id)) {
        mergedChildrenMap.set(t.merged_into_table_id, []);
      }
      mergedChildrenMap.get(t.merged_into_table_id).push({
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

tablesRouter.get('/', requireAuth, (_req, res) => {
  res.json({ tables: getAllTables() });
});

tablesRouter.post('/', requireAuth, requireOwner, (req, res) => {
  const { table_number, label, area = 'Indoor', capacity = 4 } = req.body || {};
  if (!table_number?.trim() || !label?.trim()) {
    return res.status(400).json({ error: 'Nomor dan label meja wajib diisi.' });
  }
  const maxOrder = db.prepare('SELECT COALESCE(MAX(sort_order), 0) AS m FROM restaurant_tables').get().m;
  db.prepare(
    `INSERT INTO restaurant_tables (table_number, label, area, capacity, status, sort_order)
     VALUES (?, ?, ?, ?, 'available', ?)`
  ).run(table_number.trim(), label.trim(), area, Number(capacity) || 4, maxOrder + 1);
  res.status(201).json({ tables: getAllTables() });
});

tablesRouter.delete('/:id', requireAuth, requireOwner, (req, res) => {
  const id = Number(req.params.id);
  const t = db.prepare('SELECT * FROM restaurant_tables WHERE id = ?').get(id);
  if (!t) return res.status(404).json({ error: 'Meja tidak ditemukan.' });
  if (t.status !== 'available') {
    return res.status(400).json({ error: 'Hanya meja berstatus kosong yang dapat dihapus.' });
  }
  db.prepare('DELETE FROM restaurant_tables WHERE id = ?').run(id);
  res.json({ tables: getAllTables() });
});

// Pindah Meja (Move Table)
tablesRouter.post('/move', requireAuth, (req, res) => {
  const { from_table_id, to_table_id } = req.body || {};
  const fromId = Number(from_table_id);
  const toId = Number(to_table_id);
  if (!fromId || !toId || fromId === toId) {
    return res.status(400).json({ error: 'Pilih meja asal dan meja tujuan yang berbeda.' });
  }

  const fromTable = db.prepare('SELECT * FROM restaurant_tables WHERE id = ?').get(fromId);
  const toTable = db.prepare('SELECT * FROM restaurant_tables WHERE id = ?').get(toId);
  if (!fromTable || !toTable) {
    return res.status(404).json({ error: 'Meja tidak ditemukan.' });
  }
  if (fromTable.status !== 'occupied' || !fromTable.current_order_id) {
    return res.status(400).json({ error: 'Meja asal tidak memiliki pesanan aktif.' });
  }
  if (toTable.status !== 'available') {
    return res.status(400).json({ error: 'Meja tujuan harus dalam status kosong.' });
  }

  db.exec('BEGIN');
  try {
    db.prepare(`UPDATE restaurant_tables SET status = 'occupied', current_order_id = ? WHERE id = ?`).run(
      fromTable.current_order_id,
      toId
    );
    db.prepare(`UPDATE restaurant_tables SET status = 'available', current_order_id = NULL WHERE id = ?`).run(
      fromId
    );
    // Transfer any tables previously merged into fromTable over to toTable
    db.prepare(`UPDATE restaurant_tables SET merged_into_table_id = ? WHERE merged_into_table_id = ?`).run(
      toId,
      fromId
    );

    const children = db
      .prepare('SELECT label FROM restaurant_tables WHERE merged_into_table_id = ?')
      .all(toId);
    const fullLabel =
      children.length > 0
        ? `${toTable.label} (+${children.map((c) => c.label).join(', ')})`
        : toTable.label;

    db.prepare(`UPDATE orders SET table_id = ?, table_label = ?, updated_at = ? WHERE id = ?`).run(
      toId,
      fullLabel,
      localDateTimeStr(),
      fromTable.current_order_id
    );
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  res.json({ tables: getAllTables(), message: `Pesanan dipindahkan dari ${fromTable.label} ke ${toTable.label}.` });
});

// Merge Table (Gabung Meja)
tablesRouter.post('/merge', requireAuth, (req, res) => {
  const { primary_table_id, secondary_table_ids = [] } = req.body || {};
  const primaryId = Number(primary_table_id);
  const secIds = (Array.isArray(secondary_table_ids) ? secondary_table_ids : [secondary_table_ids])
    .map(Number)
    .filter((id) => id && id !== primaryId);

  if (!primaryId || secIds.length === 0) {
    return res.status(400).json({ error: 'Pilih meja utama dan minimal satu meja untuk digabung.' });
  }

  const primary = db.prepare('SELECT * FROM restaurant_tables WHERE id = ?').get(primaryId);
  if (!primary) return res.status(404).json({ error: 'Meja utama tidak ditemukan.' });
  if (primary.status === 'merged') {
    return res.status(400).json({ error: 'Meja utama sudah tergabung ke meja lain.' });
  }

  db.exec('BEGIN');
  try {
    let targetOrderId = primary.current_order_id;

    for (const secId of secIds) {
      const sec = db.prepare('SELECT * FROM restaurant_tables WHERE id = ?').get(secId);
      if (!sec) throw new Error(`Meja ID ${secId} tidak ditemukan.`);
      if (sec.status === 'merged') {
        throw new Error(`${sec.label} sudah digabungkan dengan meja lain.`);
      }

      if (sec.status === 'occupied' && sec.current_order_id) {
        if (!targetOrderId) {
          // Primary was available, adopt secondary's active order
          targetOrderId = sec.current_order_id;
          db.prepare(`UPDATE restaurant_tables SET status = 'occupied', current_order_id = ? WHERE id = ?`).run(
            targetOrderId,
            primaryId
          );
        } else {
          // Both have orders -> merge items from sec order into primary order
          db.prepare('UPDATE order_items SET order_id = ? WHERE order_id = ?').run(
            targetOrderId,
            sec.current_order_id
          );
          db.prepare(
            `UPDATE orders SET status = 'merged', notes = TRIM(notes || ' [Digabung ke ' || ? || ']'), updated_at = ? WHERE id = ?`
          ).run(primary.label, localDateTimeStr(), sec.current_order_id);
        }
      }

      // Also re-point any tables merged into sec over to primary
      db.prepare('UPDATE restaurant_tables SET merged_into_table_id = ? WHERE merged_into_table_id = ?').run(
        primaryId,
        secId
      );
      db.prepare(
        `UPDATE restaurant_tables SET status = 'merged', current_order_id = NULL, merged_into_table_id = ? WHERE id = ?`
      ).run(primaryId, secId);
    }

    const updatedPrimary = db.prepare('SELECT * FROM restaurant_tables WHERE id = ?').get(primaryId);
    const children = db
      .prepare('SELECT label FROM restaurant_tables WHERE merged_into_table_id = ?')
      .all(primaryId);
    const fullLabel = `${updatedPrimary.label} (+${children.map((c) => c.label).join(', ')})`;

    if (targetOrderId) {
      db.prepare('UPDATE orders SET table_id = ?, table_label = ? WHERE id = ?').run(
        primaryId,
        fullLabel,
        targetOrderId
      );
      recalculateOrderTotals(targetOrderId);
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    return res.status(400).json({ error: err.message || 'Gagal menggabungkan meja.' });
  }

  res.json({ tables: getAllTables(), message: 'Meja berhasil digabungkan.' });
});

// Unmerge Table (Pisah Meja)
tablesRouter.post('/unmerge', requireAuth, (req, res) => {
  const { table_id } = req.body || {};
  const id = Number(table_id);
  const target = db.prepare('SELECT * FROM restaurant_tables WHERE id = ?').get(id);
  if (!target) return res.status(404).json({ error: 'Meja tidak ditemukan.' });

  db.exec('BEGIN');
  try {
    if (target.status === 'merged') {
      const parentId = target.merged_into_table_id;
      db.prepare(`UPDATE restaurant_tables SET status = 'available', merged_into_table_id = NULL WHERE id = ?`).run(id);
      if (parentId) {
        const parent = db.prepare('SELECT * FROM restaurant_tables WHERE id = ?').get(parentId);
        if (parent?.current_order_id) {
          const remaining = db
            .prepare('SELECT label FROM restaurant_tables WHERE merged_into_table_id = ?')
            .all(parentId);
          const fullLabel =
            remaining.length > 0
              ? `${parent.label} (+${remaining.map((c) => c.label).join(', ')})`
              : parent.label;
          db.prepare('UPDATE orders SET table_label = ? WHERE id = ?').run(fullLabel, parent.current_order_id);
        }
      }
    } else {
      // Unmerge all children from this primary table
      db.prepare(
        `UPDATE restaurant_tables SET status = 'available', merged_into_table_id = NULL WHERE merged_into_table_id = ?`
      ).run(id);
      if (target.current_order_id) {
        db.prepare('UPDATE orders SET table_label = ? WHERE id = ?').run(target.label, target.current_order_id);
      }
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  res.json({ tables: getAllTables(), message: 'Meja berhasil dipisahkan.' });
});
