import { Router } from 'express';
import { db, asyncHandler, hashPassword, verifyPassword, localDateTimeStr } from '../db.js';
import { signToken, requireAuth, requireOwner } from '../auth.js';

export const authRouter = Router();

async function isSystemOpen() {
  const row = await db.get("SELECT value FROM settings WHERE key = 'system_open'");
  return row ? row.value !== 'false' : true;
}

authRouter.get(
  '/system-status',
  asyncHandler(async (_req, res) => {
    res.json({ system_open: await isSystemOpen() });
  })
);

authRouter.put(
  '/system-status',
  requireAuth,
  requireOwner,
  asyncHandler(async (req, res) => {
    const { system_open } = req.body || {};
    const nextVal = Boolean(system_open) ? 'true' : 'false';
    await db.run(
      `INSERT INTO settings (key, value) VALUES ('system_open', ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
      nextVal
    );
    res.json({ system_open: nextVal === 'true' });
  })
);

authRouter.post(
  '/login',
  asyncHandler(async (req, res) => {
    const { username, password, pin } = req.body || {};
    let user = null;

    if (pin && !username) {
      user = await db.get('SELECT * FROM users WHERE pin = ? AND active = 1', String(pin));
      if (!user) {
        return res.status(401).json({ error: 'PIN tidak ditemukan atau akun nonaktif.' });
      }
    } else {
      if (!username || !password) {
        return res.status(400).json({ error: 'Username dan password wajib diisi.' });
      }
      user = await db.get(
        'SELECT * FROM users WHERE LOWER(username) = LOWER(?) AND active = 1',
        String(username).trim()
      );
      if (!user || !verifyPassword(String(password), user.password_hash)) {
        return res.status(401).json({ error: 'Username atau password salah.' });
      }
    }

    if (user.role !== 'owner' && !(await isSystemOpen())) {
      return res.status(403).json({
        error: 'Web kasir sedang ditutup oleh Owner. Karyawan belum dapat login saat ini.',
        code: 'SYSTEM_CLOSED',
      });
    }

    const token = signToken({ id: user.id, role: user.role, username: user.username });
    res.json({
      token,
      user: { id: user.id, username: user.username, name: user.name, role: user.role },
    });
  })
);

authRouter.get('/me', requireAuth, (req, res) => {
  res.json({ user: req.user });
});

// Users management (Owner only)
authRouter.get(
  '/users',
  requireAuth,
  requireOwner,
  asyncHandler(async (_req, res) => {
    const users = await db.all(
      'SELECT id, username, name, role, pin, active, created_at FROM users ORDER BY id ASC'
    );
    res.json({ users });
  })
);

authRouter.post(
  '/users',
  requireAuth,
  requireOwner,
  asyncHandler(async (req, res) => {
    const { username, name, role, pin, password } = req.body || {};
    if (!username || !name || !role || !password || !pin) {
      return res.status(400).json({ error: 'Semua field user wajib diisi.' });
    }
    if (!['owner', 'kasir'].includes(role)) {
      return res.status(400).json({ error: 'Role harus owner atau kasir.' });
    }
    const existing = await db.get(
      'SELECT id FROM users WHERE LOWER(username) = LOWER(?)',
      String(username).trim()
    );
    if (existing) {
      return res.status(409).json({ error: 'Username sudah digunakan.' });
    }
    const trimmedPin = String(pin).trim();
    const existingPin = await db.get('SELECT id FROM users WHERE pin = ?', trimmedPin);
    if (existingPin) {
      return res.status(409).json({ error: 'PIN sudah digunakan oleh akun lain.' });
    }
    const result = await db.run(
      `INSERT INTO users (username, name, role, pin, password_hash, active, created_at)
       VALUES (?, ?, ?, ?, ?, 1, ?)`,
      String(username).trim(),
      String(name).trim(),
      role,
      trimmedPin,
      hashPassword(String(password)),
      localDateTimeStr()
    );
    const created = await db.get(
      'SELECT id, username, name, role, pin, active, created_at FROM users WHERE id = ?',
      result.lastInsertRowid
    );
    res.status(201).json({ user: created });
  })
);

authRouter.put(
  '/users/:id',
  requireAuth,
  requireOwner,
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    const existing = await db.get('SELECT * FROM users WHERE id = ?', id);
    if (!existing) return res.status(404).json({ error: 'User tidak ditemukan.' });

    const { name, role, pin, password, active } = req.body || {};

    // Prevent owner from deactivating or demoting their own account
    if (id === req.user.id && active === false) {
      return res.status(400).json({ error: 'Anda tidak bisa menonaktifkan akun Anda sendiri.' });
    }
    if (id === req.user.id && role && role !== 'owner') {
      return res.status(400).json({ error: 'Anda tidak bisa mengubah role akun Owner Anda sendiri.' });
    }
    if (role !== undefined && !['owner', 'kasir'].includes(role)) {
      return res.status(400).json({ error: 'Role harus owner atau kasir.' });
    }

    const nextName = name !== undefined ? String(name).trim() : existing.name;
    if (!nextName) {
      return res.status(400).json({ error: 'Nama akun tidak boleh kosong.' });
    }

    const nextPin = pin !== undefined ? String(pin).trim() : existing.pin;
    if (!nextPin || nextPin.length < 4) {
      return res.status(400).json({ error: 'PIN minimal 4 karakter.' });
    }
    const duplicatePin = await db.get('SELECT id FROM users WHERE pin = ? AND id != ?', nextPin, id);
    if (duplicatePin) {
      return res.status(409).json({ error: 'PIN sudah digunakan oleh akun lain.' });
    }

    const nextPassword = typeof password === 'string' ? password.trim() : '';
    const nextPasswordHash = nextPassword ? hashPassword(nextPassword) : existing.password_hash;

    await db.run(
      `UPDATE users SET name = ?, role = ?, pin = ?, password_hash = ?, active = ? WHERE id = ?`,
      nextName,
      role ?? existing.role,
      nextPin,
      nextPasswordHash,
      active !== undefined ? (active ? 1 : 0) : existing.active,
      id
    );
    const updated = await db.get(
      'SELECT id, username, name, role, pin, active, created_at FROM users WHERE id = ?',
      id
    );
    res.json({ user: updated });
  })
);

// Shifts (Cash drawer)
authRouter.get(
  '/shifts/current',
  requireAuth,
  asyncHandler(async (_req, res) => {
    const shift = await db.get(`SELECT * FROM shifts WHERE status = 'open' ORDER BY id DESC LIMIT 1`);
    if (!shift) return res.json({ shift: null });

    const shiftDate = shift.opened_at.slice(0, 10);
    const [cashSalesRow, qrisSalesRow, cashExpensesRow] = await Promise.all([
      db.get(
        `SELECT COALESCE(SUM(grand_total), 0) AS total
         FROM orders WHERE shift_id = ? AND status = 'paid' AND payment_method = 'tunai'`,
        shift.id
      ),
      db.get(
        `SELECT COALESCE(SUM(grand_total), 0) AS total
         FROM orders WHERE shift_id = ? AND status = 'paid' AND payment_method = 'qris'`,
        shift.id
      ),
      db.get(
        `SELECT COALESCE(SUM(amount), 0) AS total
         FROM expenses WHERE expense_date >= ? AND created_at >= ? AND payment_source = 'kas_kasir'`,
        shiftDate,
        shift.opened_at
      ),
    ]);

    const cashSales = Number(cashSalesRow?.total || 0);
    const qrisSales = Number(qrisSalesRow?.total || 0);
    const cashExpenses = Number(cashExpensesRow?.total || 0);

    res.json({
      shift: {
        ...shift,
        cash_sales: cashSales,
        qris_sales: qrisSales,
        expenses_cash: cashExpenses,
        expected_cash: shift.opening_cash + cashSales - cashExpenses,
      },
    });
  })
);

authRouter.get(
  '/shifts',
  requireAuth,
  asyncHandler(async (_req, res) => {
    const shifts = await db.all('SELECT * FROM shifts ORDER BY id DESC LIMIT 30');
    res.json({ shifts });
  })
);

authRouter.post(
  '/shifts/open',
  requireAuth,
  asyncHandler(async (req, res) => {
    const active = await db.get(`SELECT id FROM shifts WHERE status = 'open'`);
    if (active) {
      return res.status(400).json({ error: 'Masih ada shift yang aktif. Tutup shift sebelumnya terlebih dahulu.' });
    }
    const { opening_cash = 0, notes = '' } = req.body || {};
    const result = await db.run(
      `INSERT INTO shifts (user_id, user_name, opened_at, opening_cash, status, notes)
       VALUES (?, ?, ?, ?, 'open', ?)`,
      req.user.id,
      req.user.name,
      localDateTimeStr(),
      Number(opening_cash) || 0,
      String(notes)
    );
    const shift = await db.get('SELECT * FROM shifts WHERE id = ?', result.lastInsertRowid);
    res.status(201).json({ shift });
  })
);

authRouter.post(
  '/shifts/:id/close',
  requireAuth,
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    const shift = await db.get(`SELECT * FROM shifts WHERE id = ? AND status = 'open'`, id);
    if (!shift) return res.status(404).json({ error: 'Shift aktif tidak ditemukan.' });

    const { actual_cash = 0, notes = '' } = req.body || {};
    const shiftDate = shift.opened_at.slice(0, 10);
    const [cashSalesRow, qrisSalesRow, cashExpensesRow] = await Promise.all([
      db.get(
        `SELECT COALESCE(SUM(grand_total), 0) AS total
         FROM orders WHERE shift_id = ? AND status = 'paid' AND payment_method = 'tunai'`,
        id
      ),
      db.get(
        `SELECT COALESCE(SUM(grand_total), 0) AS total
         FROM orders WHERE shift_id = ? AND status = 'paid' AND payment_method = 'qris'`,
        id
      ),
      db.get(
        `SELECT COALESCE(SUM(amount), 0) AS total
         FROM expenses WHERE expense_date >= ? AND created_at >= ? AND payment_source = 'kas_kasir'`,
        shiftDate,
        shift.opened_at
      ),
    ]);

    const cashSales = Number(cashSalesRow?.total || 0);
    const qrisSales = Number(qrisSalesRow?.total || 0);
    const cashExpenses = Number(cashExpensesRow?.total || 0);
    const expectedCash = shift.opening_cash + cashSales - cashExpenses;

    await db.run(
      `UPDATE shifts
       SET closed_at = ?, expected_cash = ?, actual_cash = ?, cash_sales = ?, qris_sales = ?, expenses_cash = ?, status = 'closed', notes = ?
       WHERE id = ?`,
      localDateTimeStr(),
      expectedCash,
      Number(actual_cash) || 0,
      cashSales,
      qrisSales,
      cashExpenses,
      notes || shift.notes,
      id
    );
    const closed = await db.get('SELECT * FROM shifts WHERE id = ?', id);
    res.json({ shift: closed });
  })
);

// Settings
authRouter.get(
  '/settings',
  requireAuth,
  asyncHandler(async (_req, res) => {
    const rows = await db.all('SELECT key, value FROM settings');
    const settings = Object.fromEntries(rows.map((r) => [r.key, r.value]));
    res.json({ settings });
  })
);

authRouter.put(
  '/settings',
  requireAuth,
  requireOwner,
  asyncHandler(async (req, res) => {
    const updates = req.body || {};
    await db.transaction(async (tx) => {
      for (const [k, v] of Object.entries(updates)) {
        await tx.run(
          `INSERT INTO settings (key, value) VALUES (?, ?)
           ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
          String(k),
          String(v ?? '')
        );
      }
    });
    const rows = await db.all('SELECT key, value FROM settings');
    res.json({ settings: Object.fromEntries(rows.map((r) => [r.key, r.value])) });
  })
);
