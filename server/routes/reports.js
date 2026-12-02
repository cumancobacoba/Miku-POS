import { Router } from 'express';
import { db, asyncHandler, localDateStr } from '../db.js';
import { requireAuth } from '../auth.js';

export const reportsRouter = Router();

reportsRouter.get(
  '/dashboard',
  requireAuth,
  asyncHandler(async (_req, res) => {
    const today = localDateStr();

    const [paidToday, openOrders, purchasesRow, expensesRow, topProducts, tables, lowStock] =
      await Promise.all([
        db.all(
          `SELECT * FROM orders
           WHERE substr(COALESCE(paid_at, created_at), 1, 10) = ? AND status = 'paid'`,
          today
        ),
        db.all(`SELECT * FROM orders WHERE status = 'open'`),
        db.get('SELECT COALESCE(SUM(total_amount), 0) AS total FROM purchases WHERE purchase_date = ?', today),
        db.get('SELECT COALESCE(SUM(amount), 0) AS total FROM expenses WHERE expense_date = ?', today),
        db.all(
          `SELECT oi.product_name, oi.category_name, SUM(oi.quantity) AS qty, SUM(oi.line_total) AS revenue
           FROM order_items oi
           JOIN orders o ON o.id = oi.order_id
           WHERE substr(COALESCE(o.paid_at, o.created_at), 1, 10) = ? AND o.status = 'paid'
           GROUP BY oi.product_name
           ORDER BY qty DESC, revenue DESC
           LIMIT 6`,
          today
        ),
        db.all('SELECT status FROM restaurant_tables'),
        db.all(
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

    const hourlyMap = new Map();
    for (let h = 9; h <= 22; h++) {
      hourlyMap.set(String(h).padStart(2, '0'), { hour: `${String(h).padStart(2, '0')}:00`, total: 0, count: 0 });
    }
    for (const o of paidToday) {
      const dt = o.paid_at || o.created_at;
      const hr = dt.slice(11, 13);
      if (!hourlyMap.has(hr)) {
        hourlyMap.set(hr, { hour: `${hr}:00`, total: 0, count: 0 });
      }
      const bucket = hourlyMap.get(hr);
      bucket.total += o.grand_total;
      bucket.count += 1;
    }

    const tableStats = {
      total: tables.length,
      available: tables.filter((t) => t.status === 'available').length,
      occupied: tables.filter((t) => t.status === 'occupied').length,
      merged: tables.filter((t) => t.status === 'merged').length,
    };

    res.json({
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
      table_stats: tableStats,
      low_stock: lowStock,
      recent_orders: paidToday.slice(-5).reverse(),
    });
  })
);

reportsRouter.get(
  '/daily',
  requireAuth,
  asyncHandler(async (req, res) => {
    const date = String(req.query.date || localDateStr());

    const [orders, purchases, expenses] = await Promise.all([
      db.all(
        `SELECT * FROM orders
         WHERE substr(COALESCE(paid_at, created_at), 1, 10) = ? AND status = 'paid'
         ORDER BY id ASC`,
        date
      ),
      db.all('SELECT * FROM purchases WHERE purchase_date = ? ORDER BY id ASC', date),
      db.all('SELECT * FROM expenses WHERE expense_date = ? ORDER BY id ASC', date),
    ]);

    const orderIds = orders.map((o) => o.id);
    let items = [];
    if (orderIds.length > 0) {
      const placeholders = orderIds.map(() => '?').join(',');
      items = await db.all(`SELECT * FROM order_items WHERE order_id IN (${placeholders})`, ...orderIds);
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

    const catMap = new Map();
    const prodMap = new Map();
    const spiceMap = new Map();

    for (const it of items) {
      const cat = it.category_name || 'Lainnya';
      if (!catMap.has(cat)) catMap.set(cat, { category: cat, qty: 0, total: 0 });
      catMap.get(cat).qty += it.quantity;
      catMap.get(cat).total += it.line_total;

      if (!prodMap.has(it.product_name)) {
        prodMap.set(it.product_name, { product_name: it.product_name, category_name: cat, qty: 0, total: 0 });
      }
      prodMap.get(it.product_name).qty += it.quantity;
      prodMap.get(it.product_name).total += it.line_total;

      const mods = JSON.parse(it.modifiers_json || '[]');
      for (const m of mods) {
        if (String(m.group || '').toLowerCase().includes('level')) {
          spiceMap.set(m.name, (spiceMap.get(m.name) || 0) + it.quantity);
        }
      }
    }

    const purchasesTotal = purchases.reduce((s, p) => s + p.total_amount, 0);
    const expensesTotal = expenses.reduce((s, e) => s + e.amount, 0);

    res.json({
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
    });
  })
);
