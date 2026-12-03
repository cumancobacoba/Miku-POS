import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import { initSchema, seedIfEmpty, IS_VERCEL, IS_TURSO } from './db.js';
import { authRouter } from './routes/auth.js';
import { catalogRouter } from './routes/catalog.js';
import { tablesRouter } from './routes/tables.js';
import { ordersRouter } from './routes/orders.js';
import { inventoryRouter } from './routes/inventory.js';
import { reportsRouter } from './routes/reports.js';
import { syncRouter } from './routes/sync.js';

let initPromise = null;
export function ensureDatabase() {
  if (!initPromise) {
    initPromise = (async () => {
      await initSchema();
      await seedIfEmpty();
    })().catch((err) => {
      initPromise = null;
      throw err;
    });
  }
  return initPromise;
}

const extraOrigins = (process.env.CORS_ORIGIN || '')
  .split(',')
  .map((o) => o.trim())
  .filter(Boolean);

const app = express();

app.use(
  cors({
    origin(origin, callback) {
      if (!origin) return callback(null, true);
      if (
        origin.startsWith('http://localhost:') ||
        origin.startsWith('http://127.0.0.1:') ||
        /^https:\/\/[a-z0-9-]+\.vercel\.app$/i.test(origin) ||
        extraOrigins.includes(origin)
      ) {
        return callback(null, true);
      }
      return callback(null, false);
    },
    credentials: true,
  })
);

// Mount Turso sync proxy before express.json() so binary sync payloads stay intact
app.use(
  '/api/sync',
  async (_req, _res, next) => {
    try {
      await ensureDatabase();
      next();
    } catch (err) {
      next(err);
    }
  },
  syncRouter
);

app.use(express.json({ limit: '2mb' }));

const apiRouter = express.Router();

apiRouter.use(async (_req, _res, next) => {
  try {
    await ensureDatabase();
    next();
  } catch (err) {
    next(err);
  }
});

apiRouter.get('/health', (_req, res) => {
  res.json({
    ok: true,
    app: 'Miku POS',
    runtime: IS_VERCEL ? 'vercel-serverless' : 'node-server',
    storage: IS_TURSO ? 'turso-libsql' : IS_VERCEL ? 'ephemeral-tmp-sqlite' : 'local-sqlite',
  });
});

apiRouter.use('/auth', authRouter);
apiRouter.use('/catalog', catalogRouter);
apiRouter.use('/tables', tablesRouter);
apiRouter.use('/orders', ordersRouter);
apiRouter.use('/inventory', inventoryRouter);
apiRouter.use('/reports', reportsRouter);

app.use('/api', apiRouter);

app.use((err, _req, res, _next) => {
  console.error(err);
  res.status(500).json({ error: err.message || 'Terjadi kesalahan pada server.' });
});

export default app;
