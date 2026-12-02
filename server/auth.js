import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { db, IS_VERCEL } from './db.js';

const SECRET_FILE = path.resolve(process.cwd(), 'data', '.token-secret');

function getSecret() {
  if (process.env.MIKU_JWT_SECRET) return process.env.MIKU_JWT_SECRET;
  if (IS_VERCEL) {
    return crypto
      .createHash('sha256')
      .update(process.env.VERCEL_PROJECT_ID || 'miku-pos-vercel-default-secret')
      .digest('hex');
  }
  if (fs.existsSync(SECRET_FILE)) {
    return fs.readFileSync(SECRET_FILE, 'utf8').trim();
  }
  const secret = crypto.randomBytes(32).toString('hex');
  fs.mkdirSync(path.dirname(SECRET_FILE), { recursive: true });
  fs.writeFileSync(SECRET_FILE, secret, 'utf8');
  return secret;
}

const SECRET = getSecret();

export function signToken(payload) {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const body = Buffer.from(
    JSON.stringify({ ...payload, exp: Date.now() + 1000 * 60 * 60 * 24 * 7 })
  ).toString('base64url');
  const sig = crypto.createHmac('sha256', SECRET).update(`${header}.${body}`).digest('base64url');
  return `${header}.${body}.${sig}`;
}

export function verifyToken(token) {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [header, body, sig] = parts;
  const expected = crypto.createHmac('sha256', SECRET).update(`${header}.${body}`).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    if (!parsed.exp || Date.now() > parsed.exp) return null;
    return parsed;
  } catch {
    return null;
  }
}

export async function requireAuth(req, res, next) {
  try {
    const authHeader = req.headers.authorization || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : null;
    const payload = verifyToken(token);
    if (!payload) {
      return res.status(401).json({ error: 'Sesi tidak valid atau telah berakhir. Silakan login kembali.' });
    }
    const user = await db.get(
      'SELECT id, username, name, role, active FROM users WHERE id = ?',
      payload.id
    );
    if (!user || !user.active) {
      return res.status(401).json({ error: 'Akun tidak aktif atau tidak ditemukan.' });
    }
    if (user.role !== 'owner') {
      const sysRow = await db.get("SELECT value FROM settings WHERE key = 'system_open'");
      if (sysRow && sysRow.value === 'false') {
        return res.status(403).json({
          error: 'Web kasir sedang ditutup oleh Owner. Karyawan tidak dapat mengakses sistem.',
          code: 'SYSTEM_CLOSED',
        });
      }
    }
    req.user = user;
    next();
  } catch (err) {
    next(err);
  }
}

export function requireOwner(req, res, next) {
  if (req.user?.role !== 'owner') {
    return res.status(403).json({ error: 'Akses ditolak. Fitur ini khusus Owner.' });
  }
  next();
}
