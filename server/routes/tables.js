import { Router } from 'express';
import { db, asyncHandler, localDateTimeStr } from '../db.js';
import { requireAuth, requireOwner } from '../auth.js';

export const tablesRouter = Router();

async function recalculateOrderTotals(orderId, exec = db) {
  const order = await exec.get('SELECT * FROM orders WHERE id = ?', orderId);
  if (!order) return null;
  const items = await exec.all('SELECT * FROM order_items WHERE order_id = ?', orderId);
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

export async function getAllTables() {
  const tables = await db.all('SELECT * FROM restaurant_tables ORDER BY sort_order ASC, id ASC');

  const orderIds = tables.filter((t) => t.current_order_id).map((t) => t.current_order_id);
  const orderMap = new Map();
  if (orderIds.length > 0) {
    const placeholders = orderIds.map(() => '?').join(',');
    const [orders, allItems] = await Promise.all([
      db.all(`SELECT * FROM orders WHERE id IN (${placeholders})`, ...orderIds),
      db.all(`SELECT * FROM order_items WHERE order_id IN (${placeholders}) ORDER BY id ASC`, ...orderIds),
    ]);
    const itemsByOrder = new Map();
    for (const item of allItems) {
      if (!itemsByOrder.has(item.order_id)) itemsByOrder.set(item.order_id, []);
      itemsByOrder.get(item.order_id).push({
        ...item,
        modifiers: JSON.parse(item.modifiers_json || '[]'),
      });
    }
    for (const o of orders) {
      orderMap.set(o.id, {
        ...o,
        items: itemsByOrder.get(o.id) || [],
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

tablesRouter.get(
  '/',
  requireAuth,
  asyncHandler(async (_req, res) => {
    res.json({ tables: await getAllTables() });
  })
);

tablesRouter.post(
  '/',
  requireAuth,
  requireOwner,
  asyncHandler(async (req, res) => {
    const { table_number, label, area = 'Indoor', capacity = 4 } = req.body || {};
    if (!table_number?.trim() || !label?.trim()) {
      return res.status(400).json({ error: 'Nomor dan label meja wajib diisi.' });
    }
    const maxRow = await db.get('SELECT COALESCE(MAX(sort_order), 0) AS m FROM restaurant_tables');
    await db.run(
      `INSERT INTO restaurant_tables (table_number, label, area, capacity, status, sort_order)
       VALUES (?, ?, ?, ?, 'available', ?)`,
      table_number.trim(),
      label.trim(),
      area,
      Number(capacity) || 4,
      Number(maxRow?.m || 0) + 1
    );
    res.status(201).json({ tables: await getAllTables() });
  })
);

tablesRouter.delete(
  '/:id',
  requireAuth,
  requireOwner,
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    const t = await db.get('SELECT * FROM restaurant_tables WHERE id = ?', id);
    if (!t) return res.status(404).json({ error: 'Meja tidak ditemukan.' });
    if (t.status !== 'available') {
      return res.status(400).json({ error: 'Hanya meja berstatus kosong yang dapat dihapus.' });
    }
    await db.run('DELETE FROM restaurant_tables WHERE id = ?', id);
    res.json({ tables: await getAllTables() });
  })
);

// Pindah Meja (Move Table)
tablesRouter.post(
  '/move',
  requireAuth,
  asyncHandler(async (req, res) => {
    const { from_table_id, to_table_id } = req.body || {};
    const fromId = Number(from_table_id);
    const toId = Number(to_table_id);
    if (!fromId || !toId || fromId === toId) {
      return res.status(400).json({ error: 'Pilih meja asal dan meja tujuan yang berbeda.' });
    }

    const fromTable = await db.get('SELECT * FROM restaurant_tables WHERE id = ?', fromId);
    const toTable = await db.get('SELECT * FROM restaurant_tables WHERE id = ?', toId);
    if (!fromTable || !toTable) {
      return res.status(404).json({ error: 'Meja tidak ditemukan.' });
    }
    if (fromTable.status !== 'occupied' || !fromTable.current_order_id) {
      return res.status(400).json({ error: 'Meja asal tidak memiliki pesanan aktif.' });
    }
    if (toTable.status !== 'available') {
      return res.status(400).json({ error: 'Meja tujuan harus dalam status kosong.' });
    }

    await db.transaction(async (tx) => {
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

    res.json({
      tables: await getAllTables(),
      message: `Pesanan dipindahkan dari ${fromTable.label} ke ${toTable.label}.`,
    });
  })
);

// Merge Table (Gabung Meja)
tablesRouter.post(
  '/merge',
  requireAuth,
  asyncHandler(async (req, res) => {
    const { primary_table_id, secondary_table_ids = [] } = req.body || {};
    const primaryId = Number(primary_table_id);
    const secIds = (Array.isArray(secondary_table_ids) ? secondary_table_ids : [secondary_table_ids])
      .map(Number)
      .filter((id) => id && id !== primaryId);

    if (!primaryId || secIds.length === 0) {
      return res.status(400).json({ error: 'Pilih meja utama dan minimal satu meja untuk digabung.' });
    }

    const primary = await db.get('SELECT * FROM restaurant_tables WHERE id = ?', primaryId);
    if (!primary) return res.status(404).json({ error: 'Meja utama tidak ditemukan.' });
    if (primary.status === 'merged') {
      return res.status(400).json({ error: 'Meja utama sudah tergabung ke meja lain.' });
    }

    try {
      await db.transaction(async (tx) => {
        let targetOrderId = primary.current_order_id;

        for (const secId of secIds) {
          const sec = await tx.get('SELECT * FROM restaurant_tables WHERE id = ?', secId);
          if (!sec) throw new Error(`Meja ID ${secId} tidak ditemukan.`);
          if (sec.status === 'merged') {
            throw new Error(`${sec.label} sudah digabungkan dengan meja lain.`);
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
          await recalculateOrderTotals(targetOrderId, tx);
        }
      });
    } catch (err) {
      return res.status(400).json({ error: err.message || 'Gagal menggabungkan meja.' });
    }

    res.json({ tables: await getAllTables(), message: 'Meja berhasil digabungkan.' });
  })
);

// Unmerge Table (Pisah Meja)
tablesRouter.post(
  '/unmerge',
  requireAuth,
  asyncHandler(async (req, res) => {
    const { table_id } = req.body || {};
    const id = Number(table_id);
    const target = await db.get('SELECT * FROM restaurant_tables WHERE id = ?', id);
    if (!target) return res.status(404).json({ error: 'Meja tidak ditemukan.' });

    await db.transaction(async (tx) => {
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

    res.json({ tables: await getAllTables(), message: 'Meja berhasil dipisahkan.' });
  })
);
