import express, { Router } from 'express';
import { requireAuth } from '../auth.js';

export const syncRouter = Router();

function getTursoHttpUrl() {
  const raw = process.env.TURSO_DATABASE_URL?.trim();
  if (!raw) return null;
  return raw.replace(/^(libsql|turso):\/\//i, 'https://').replace(/\/+$/, '');
}

syncRouter.use(requireAuth);
syncRouter.use(express.raw({ type: '*/*', limit: '4mb' }));

syncRouter.all('*', async (req, res, next) => {
  try {
    const baseUrl = getTursoHttpUrl();
    const token = process.env.TURSO_AUTH_TOKEN?.trim();
    if (!baseUrl) {
      return res.status(503).json({ error: 'TURSO_DATABASE_URL belum dikonfigurasi di server.' });
    }

    const targetUrl = `${baseUrl}${req.url}`;
    const fwdHeaders = {};
    if (token) {
      fwdHeaders.Authorization = `Bearer ${token}`;
    }
    const passHeaders = [
      'content-type',
      'accept',
      'x-turso-client-request-identity',
      'x-turso-encryption-key',
      'x-turso-encryption-cipher',
    ];
    for (const h of passHeaders) {
      const val = req.headers[h];
      if (typeof val === 'string' && val.length > 0) {
        fwdHeaders[h] = val;
      }
    }

    const hasBody = !['GET', 'HEAD'].includes(req.method.toUpperCase());
    const body =
      hasBody && Buffer.isBuffer(req.body) && req.body.length > 0 ? req.body : undefined;

    const upstream = await fetch(targetUrl, {
      method: req.method,
      headers: fwdHeaders,
      body,
    });

    res.status(upstream.status);
    const contentType = upstream.headers.get('content-type');
    if (contentType) {
      res.setHeader('Content-Type', contentType);
    }
    const buf = Buffer.from(await upstream.arrayBuffer());
    res.send(buf);
  } catch (err) {
    next(err);
  }
});
