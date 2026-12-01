import app from '../server/app.js';

export default function handler(req, res) {
  // Normalize Vercel rewrite paths so Express always matches /api/*
  if (req.url === '/api/index' || req.url?.startsWith('/api/index?')) {
    req.url = req.url.replace(/^\/api\/index/, '/api/health');
  } else if (req.url && !req.url.startsWith('/api')) {
    req.url = `/api${req.url.startsWith('/') ? '' : '/'}${req.url}`;
  }
  return app(req, res);
}
