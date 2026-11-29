import { Router } from 'express';
import { db, hashPassword, verifyPassword, localDateTimeStr } from '../db.js';
import { signToken, requireAuth, requireOwner } from '../auth.js';

export const authRouter = Router();

authRouter.post('/login', (req, res) => {
  const { username, password, pin } = req.body || {};
  let user = null;

  if (pin && !username) {
    user = db.prepare('SELECT * FROM users WHERE pin = ? AND active = 1').get(String(pin));
    if (!user) {
      return res.status(401).json({ error: 'PIN tidak ditemukan atau akun nonaktif.' });
    }
  } else {
    if (!username || !password) {
      return res.status(400).json({ error: 'Username dan password wajib diisi.' });
    }
    user = db
      .prepare('SELECT * FROM users WHERE LOWER(username) = LOWER(?) AND active = 1')
      .get(String(username).trim());
    if (!user || !verifyPassword(String(password), user.password_hash)) {
      return res.status(401).json({ error: 'Username atau password salah.' });
    }
  }

  const token = signToken({ id: user.id, role: user.role, username: user.username });
  res.json({
    token,
    user: { id: user.id, username: user.username, name: user.name, role: user.role },
  });
});

authRouter.get('/me', requireAuth, (req, res) => {
  res.json({ user: req.user });
});

// Users management (Owner only)
authRouter.get('/users', requireAuth, requireOwner, (_req, res) => {
  const users = db
    .prepare('SELECT id, username, name, role, pin, active, created_at FROM users ORDER BY id ASC')
    .all();
  res.json({ users });
});

authRouter.post('/users', requireAuth, requireOwner, (req, res) => {
  const { username, name, role, pin, password } = req.body || {};
  if (!username || !name || !role || !password || !pin) {
    return res.status(400).json({ error: 'Semua field user wajib diisi.' });
  }
  if (!['owner', 'kasir'].includes(role)) {
    return res.status(400).json({ error: 'Role harus owner atau kasir.' });
  }
  const existing = db
    .prepare('SELECT id FROM users WHERE LOWER(username) = LOWER(?)')
    .get(String(username).trim());
  if (existing) {
    return res.status(409).json({ error: 'Username sudah digunakan.' });
  }
  const result = db
    .prepare(
      `INSERT INTO users (username, name, role, pin, password_hash, active, created_at)
       VALUES (?, ?, ?, ?, ?, 1, ?)`
    )
    .run(
      String(username).trim(),
      String(name).trim(),
      role,
      String(pin).trim(),
      hashPassword(String(password)),
      localDateTimeStr()
    );
  const created = db
    .prepare('SELECT id, username, name, role, pin, active, created_at FROM users WHERE id = ?')
    .get(result.lastInsertRowid);
  res.status(201).json({ user: created });
});

authRouter.put('/users/:id', requireAuth, requireOwner, (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'User tidak ditemukan.' });

  const { name, role, pin, password, active } = req.body || {};

  // Prevent owner from deactivating their own account
  if (id === req.user.id && active === false) {
    return res.status(400).json({ error: 'Anda tidak bisa menonaktifkan akun Anda sendiri.' });
  }
  const nextPasswordHash = password ? hashPassword(String(password)) : existing.password_hash;
  db.prepare(
    `UPDATE users SET name = ?, role = ?, pin = ?, password_hash = ?, active = ? WHERE id = ?`
  ).run(
    name ?? existing.name,
    role ?? existing.role,
    pin ?? existing.pin,
    nextPasswordHash,
    active !== undefined ? (active ? 1 : 0) : existing.active,
    id
  );
  const updated = db
    .prepare('SELECT id, username, name, role, pin, active, created_at FROM users WHERE id = ?')
    .get(id);
  res.json({ user: updated });
});

// Shifts (Cash drawer)
authRouter.get('/shifts/current', requireAuth, (_req, res) => {
  const shift = db
    .prepare(`SELECT * FROM shifts WHERE status = 'open' ORDER BY id DESC LIMIT 1`)
    .get();
  if (!shift) return res.json({ shift: null });

  const cashSales = db
    .prepare(
      `SELECT COALESCE(SUM(grand_total), 0) AS total
       FROM orders WHERE shift_id = ? AND status = 'paid' AND payment_method = 'tunai'`
    )
    .get(shift.id).total;
  const qrisSales = db
    .prepare(
      `SELECT COALESCE(SUM(grand_total), 0) AS total
       FROM orders WHERE shift_id = ? AND status = 'paid' AND payment_method = 'qris'`
    )
    .get(shift.id).total;
  const shiftDate = shift.opened_at.slice(0, 10);
  const cashExpenses = db
    .prepare(
      `SELECT COALESCE(SUM(amount), 0) AS total
       FROM expenses WHERE expense_date >= ? AND created_at >= ? AND payment_source = 'kas_kasir'`
    )
    .get(shiftDate, shift.opened_at).total;

  res.json({
    shift: {
      ...shift,
      cash_sales: cashSales,
      qris_sales: qrisSales,
      expenses_cash: cashExpenses,
      expected_cash: shift.opening_cash + cashSales - cashExpenses,
    },
  });
});

authRouter.get('/shifts', requireAuth, (_req, res) => {
  const shifts = db.prepare('SELECT * FROM shifts ORDER BY id DESC LIMIT 30').all();
  res.json({ shifts });
});

authRouter.post('/shifts/open', requireAuth, (req, res) => {
  const active = db.prepare(`SELECT id FROM shifts WHERE status = 'open'`).get();
  if (active) {
    return res.status(400).json({ error: 'Masih ada shift yang aktif. Tutup shift sebelumnya terlebih dahulu.' });
  }
  const { opening_cash = 0, notes = '' } = req.body || {};
  const result = db
    .prepare(
      `INSERT INTO shifts (user_id, user_name, opened_at, opening_cash, status, notes)
       VALUES (?, ?, ?, ?, 'open', ?)`
    )
    .run(req.user.id, req.user.name, localDateTimeStr(), Number(opening_cash) || 0, String(notes));
  const shift = db.prepare('SELECT * FROM shifts WHERE id = ?').get(result.lastInsertRowid);
  res.status(201).json({ shift });
});

authRouter.post('/shifts/:id/close', requireAuth, (req, res) => {
  const id = Number(req.params.id);
  const shift = db.prepare(`SELECT * FROM shifts WHERE id = ? AND status = 'open'`).get(id);
  if (!shift) return res.status(404).json({ error: 'Shift aktif tidak ditemukan.' });

  const { actual_cash = 0, notes = '' } = req.body || {};
  const cashSales = db
    .prepare(
      `SELECT COALESCE(SUM(grand_total), 0) AS total
       FROM orders WHERE shift_id = ? AND status = 'paid' AND payment_method = 'tunai'`
    )
    .get(id).total;
  const qrisSales = db
    .prepare(
      `SELECT COALESCE(SUM(grand_total), 0) AS total
       FROM orders WHERE shift_id = ? AND status = 'paid' AND payment_method = 'qris'`
    )
    .get(id).total;
  const shiftDate = shift.opened_at.slice(0, 10);
  const cashExpenses = db
    .prepare(
      `SELECT COALESCE(SUM(amount), 0) AS total
       FROM expenses WHERE expense_date >= ? AND created_at >= ? AND payment_source = 'kas_kasir'`
    )
    .get(shiftDate, shift.opened_at).total;
  const expectedCash = shift.opening_cash + cashSales - cashExpenses;

  db.prepare(
    `UPDATE shifts
     SET closed_at = ?, expected_cash = ?, actual_cash = ?, cash_sales = ?, qris_sales = ?, expenses_cash = ?, status = 'closed', notes = ?
     WHERE id = ?`
  ).run(
    localDateTimeStr(),
    expectedCash,
    Number(actual_cash) || 0,
    cashSales,
    qrisSales,
    cashExpenses,
    notes || shift.notes,
    id
  );
  const closed = db.prepare('SELECT * FROM shifts WHERE id = ?').get(id);
  res.json({ shift: closed });
});

// Settings
authRouter.get('/settings', requireAuth, (_req, res) => {
  const rows = db.prepare('SELECT key, value FROM settings').all();
  const settings = Object.fromEntries(rows.map((r) => [r.key, r.value]));
  res.json({ settings });
});

authRouter.put('/settings', requireAuth, requireOwner, (req, res) => {
  const updates = req.body || {};
  const stmt = db.prepare(
    `INSERT INTO settings (key, value) VALUES (?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`
  );
  for (const [k, v] of Object.entries(updates)) {
    stmt.run(String(k), String(v ?? ''));
  }
  const rows = db.prepare('SELECT key, value FROM settings').all();
  res.json({ settings: Object.fromEntries(rows.map((r) => [r.key, r.value])) });
});
