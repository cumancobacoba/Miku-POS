import { Router } from 'express';
import { db, asyncHandler, generateInvoiceNumber, localDateTimeStr } from '../db.js';
import { requireAuth, requireOwner } from '../auth.js';

export const ordersRouter = Router();

async function getSettingsMap() {
  const rows = await db.all('SELECT key, value FROM settings');
  return Object.fromEntries(rows.map((r) => [r.key, r.value]));
}

async function hydrateOrder(order) {
  if (!order) return null;
  const items = await db.all('SELECT * FROM order_items WHERE order_id = ? ORDER BY id ASC', order.id);
  return {
    ...order,
    items: items.map((it) => ({
      ...it,
      modifiers: JSON.parse(it.modifiers_json || '[]'),
    })),
  };
}

async function hydrateOrders(orders) {
  if (!orders.length) return [];
  const ids = orders.map((o) => o.id);
  const placeholders = ids.map(() => '?').join(',');
  const allItems = await db.all(
    `SELECT * FROM order_items WHERE order_id IN (${placeholders}) ORDER BY id ASC`,
    ...ids
  );
  const itemsMap = new Map();
  for (const it of allItems) {
    if (!itemsMap.has(it.order_id)) itemsMap.set(it.order_id, []);
    itemsMap.get(it.order_id).push({
      ...it,
      modifiers: JSON.parse(it.modifiers_json || '[]'),
    });
  }
  return orders.map((o) => ({
    ...o,
    items: itemsMap.get(o.id) || [],
  }));
}

function computeOrderTotals(items, orderDiscountType, orderDiscountValue, taxPercent, servicePercent) {
  let subtotal = 0;
  let itemDiscountTotal = 0;

  const computedItems = items.map((it) => {
    const qty = Math.max(1, Number(it.quantity) || 1);
    const unitPrice = Number(it.unit_price) || 0;
    const modifiers = Array.isArray(it.modifiers) ? it.modifiers : [];
    const modifiersTotal = modifiers.reduce((s, m) => s + (Number(m.price_delta) || 0), 0);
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

async function freeTableAndMerged(tableId, exec = db) {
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

async function deductStockForItems(items, exec = db) {
  for (const it of items) {
    if (!it.product_id) continue;
    const prod = await exec.get('SELECT id, stock, track_stock FROM products WHERE id = ?', it.product_id);
    if (prod && prod.track_stock) {
      await exec.run('UPDATE products SET stock = MAX(0, stock - ?) WHERE id = ?', it.quantity, prod.id);
    }
  }
}

ordersRouter.get(
  '/',
  requireAuth,
  asyncHandler(async (req, res) => {
    const { date, status, order_type, payment_method, search } = req.query;
    const conditions = [`status != 'merged'`];
    const params = [];

    if (date) {
      conditions.push(`substr(created_at, 1, 10) = ?`);
      params.push(String(date));
    }
    if (status && status !== 'all') {
      conditions.push(`status = ?`);
      params.push(String(status));
    }
    if (order_type && order_type !== 'all') {
      conditions.push(`order_type = ?`);
      params.push(String(order_type));
    }
    if (payment_method && payment_method !== 'all') {
      conditions.push(`payment_method = ?`);
      params.push(String(payment_method));
    }
    if (search) {
      conditions.push(`(invoice_number LIKE ? OR customer_name LIKE ? OR table_label LIKE ?)`);
      const q = `%${search}%`;
      params.push(q, q, q);
    }

    const sql = `SELECT * FROM orders WHERE ${conditions.join(' AND ')} ORDER BY id DESC LIMIT 200`;
    const rows = await db.all(sql, ...params);
    res.json({ orders: await hydrateOrders(rows) });
  })
);

ordersRouter.get(
  '/:id',
  requireAuth,
  asyncHandler(async (req, res) => {
    const order = await db.get('SELECT * FROM orders WHERE id = ?', Number(req.params.id));
    if (!order) return res.status(404).json({ error: 'Order tidak ditemukan.' });
    res.json({ order: await hydrateOrder(order) });
  })
);

// Create or Save Open Bill / Direct Pay
ordersRouter.post(
  '/',
  requireAuth,
  asyncHandler(async (req, res) => {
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
    } = req.body || {};

    if (!['dine_in', 'takeaway'].includes(order_type)) {
      return res.status(400).json({ error: 'Tipe order harus dine_in atau takeaway.' });
    }
    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ error: 'Keranjang masih kosong.' });
    }

    const [settings, activeShift] = await Promise.all([
      getSettingsMap(),
      db.get(`SELECT id FROM shifts WHERE status = 'open' ORDER BY id DESC LIMIT 1`),
    ]);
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
      return res.status(400).json({ error: 'Uang tunai yang diterima kurang dari total tagihan.' });
    }

    const now = localDateTimeStr();
    let targetTable = null;
    let tableLabel = order_type === 'takeaway' ? 'Takeaway' : 'Dine In';

    if (order_type === 'dine_in' && table_id) {
      targetTable = await db.get('SELECT * FROM restaurant_tables WHERE id = ?', Number(table_id));
      if (!targetTable) return res.status(404).json({ error: 'Meja tidak ditemukan.' });
      if (targetTable.status === 'merged') {
        return res.status(400).json({ error: `${targetTable.label} sedang tergabung ke meja lain.` });
      }
      if (targetTable.status === 'occupied' && targetTable.current_order_id !== Number(order_id || 0)) {
        return res.status(400).json({ error: `${targetTable.label} sedang terisi pesanan lain.` });
      }
      const children = await db.all(
        'SELECT label FROM restaurant_tables WHERE merged_into_table_id = ?',
        targetTable.id
      );
      tableLabel =
        children.length > 0
          ? `${targetTable.label} (+${children.map((c) => c.label).join(', ')})`
          : targetTable.label;
    }

    let savedOrderId = order_id ? Number(order_id) : null;

    try {
      await db.transaction(async (tx) => {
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
          if (!existing) throw new Error('Order tidak ditemukan.');
          if (existing.status !== 'open') throw new Error('Hanya order berstatus Open Bill yang dapat diubah.');

          if (existing.table_id && existing.table_id !== (targetTable?.id || null)) {
            await freeTableAndMerged(existing.table_id, tx);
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
          const invoiceNumber = await generateInvoiceNumber(order_type, new Date(), tx);
          const r = await tx.run(
            `INSERT INTO orders (
              invoice_number, order_type, table_id, table_label, customer_name, guest_count,
              user_id, cashier_name, shift_id, status,
              subtotal, item_discount_total, order_discount_type, order_discount_value, order_discount_amount,
              tax_percent, tax_amount, service_percent, service_amount, grand_total,
              payment_method, cash_received, cash_change, qris_ref, notes, created_at, updated_at, paid_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            invoiceNumber,
            order_type,
            targetTable?.id || null,
            tableLabel,
            customer_name || 'Tamu',
            Number(guest_count) || 1,
            req.user.id,
            req.user.name,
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
          savedOrderId = Number(r.lastInsertRowid);
        }

        const itemSql = `INSERT INTO order_items (
          order_id, product_id, product_name, category_name, unit_price,
          modifiers_json, modifiers_total, quantity,
          discount_type, discount_value, discount_amount, line_subtotal, line_total, notes
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`;

        for (const it of calc.computedItems) {
          await tx.run(
            itemSql,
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
          await deductStockForItems(calc.computedItems, tx);
          if (targetTable) await freeTableAndMerged(targetTable.id, tx);
        } else if (targetTable) {
          await tx.run(
            `UPDATE restaurant_tables SET status = 'occupied', current_order_id = ? WHERE id = ?`,
            savedOrderId,
            targetTable.id
          );
        }
      });
    } catch (err) {
      return res.status(400).json({ error: err.message || 'Gagal menyimpan pesanan.' });
    }

    const saved = await hydrateOrder(await db.get('SELECT * FROM orders WHERE id = ?', savedOrderId));
    res.status(201).json({ order: saved });
  })
);

// Pay an existing open bill
ordersRouter.post(
  '/:id/pay',
  requireAuth,
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    const order = await db.get('SELECT * FROM orders WHERE id = ?', id);
    if (!order) return res.status(404).json({ error: 'Order tidak ditemukan.' });
    if (order.status !== 'open') return res.status(400).json({ error: 'Order sudah dibayar atau dibatalkan.' });

    const { payment_method = 'tunai', cash_received = 0, qris_ref = '' } = req.body || {};
    if (!['tunai', 'qris'].includes(payment_method)) {
      return res.status(400).json({ error: 'Metode pembayaran harus tunai atau qris.' });
    }
    if (payment_method === 'tunai' && Number(cash_received) < order.grand_total) {
      return res.status(400).json({ error: 'Uang tunai kurang dari total tagihan.' });
    }

    const now = localDateTimeStr();
    const [activeShift, items] = await Promise.all([
      db.get(`SELECT id FROM shifts WHERE status = 'open' ORDER BY id DESC LIMIT 1`),
      db.all('SELECT * FROM order_items WHERE order_id = ?', id),
    ]);

    await db.transaction(async (tx) => {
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

      await deductStockForItems(items, tx);
      if (order.table_id) await freeTableAndMerged(order.table_id, tx);
    });

    const updated = await hydrateOrder(await db.get('SELECT * FROM orders WHERE id = ?', id));
    res.json({ order: updated });
  })
);

// Void order (Owner only)
ordersRouter.post(
  '/:id/void',
  requireAuth,
  requireOwner,
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    const order = await db.get('SELECT * FROM orders WHERE id = ?', id);
    if (!order) return res.status(404).json({ error: 'Order tidak ditemukan.' });
    if (order.status === 'void') return res.status(400).json({ error: 'Order sudah di-void.' });

    const { reason = 'Dibatalkan oleh Owner' } = req.body || {};
    await db.transaction(async (tx) => {
      await tx.run(
        `UPDATE orders SET status = 'void', notes = TRIM(notes || ' [VOID: ' || ? || ']'), updated_at = ? WHERE id = ?`,
        reason,
        localDateTimeStr(),
        id
      );
      if (order.table_id) await freeTableAndMerged(order.table_id, tx);
    });
    res.json({ order: await hydrateOrder(await db.get('SELECT * FROM orders WHERE id = ?', id)) });
  })
);
