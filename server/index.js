import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import app from './app.js';
import { IS_VERCEL } from './db.js';

// Serve production build in standalone Node mode (Vercel serves dist/ statically via CDN)
if (!IS_VERCEL) {
  const distDir = path.resolve(process.cwd(), 'dist');
  if (fs.existsSync(distDir)) {
    app.use((req, res, next) => {
      if (!req.path.startsWith('/api')) {
        res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
        res.setHeader('Cross-Origin-Embedder-Policy', 'require-corp');
      }
      next();
    });
    app.use(express.static(distDir));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api')) return next();
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const PORT = Number(process.env.PORT || 3001);
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Miku POS API listening on http://127.0.0.1:${PORT}`);
  });
}

export default app;
