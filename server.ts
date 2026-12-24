import 'dotenv/config';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import express, { type NextFunction, type Request, type Response } from 'express';
import { initDatabase } from './server/db.ts';
import { authRouter } from './server/routes/auth.ts';
import { inventoryRouter } from './server/routes/inventory.ts';
import { discountsRouter } from './server/routes/discounts.ts';
import { salesRouter } from './server/routes/sales.ts';
import { financeRouter } from './server/routes/finance.ts';
import { migrationRouter } from './server/routes/migration.ts';
import { securityRouter } from './server/routes/security.ts';
import { aiRouter } from './server/routes/ai.ts';
import { ordersRouter } from './server/routes/orders.ts';
import { storageRouter } from './server/routes/storage.ts';
import { invoicesRouter } from './server/routes/invoices.ts';
import { verifySuperAdminPermission } from './server/routes/security.ts';

import {
  apiOriginCsrfMiddleware,
  createApiRateLimiter,
  prototypePollutionGuardMiddleware,
  sanitizePublicErrorMessage,
  securityHeadersMiddleware,
} from './server/securityMiddleware.ts';

initDatabase();

const isProd = process.env.NODE_ENV === 'production';
const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);
const PORT = Number(process.env.PORT) || 3000;

app.use(securityHeadersMiddleware);
const defaultJsonParser = express.json({ limit: '1mb' });
const largeMediaJsonParser = express.json({ limit: '25mb' });
app.use((req: Request, res: Response, next: NextFunction) => {
  if (req.path.startsWith('/api/ai/') || req.path.startsWith('/api/storage/upload')) {
    largeMediaJsonParser(req, res, next);
    return;
  }
  defaultJsonParser(req, res, next);
});
app.use(prototypePollutionGuardMiddleware);

const generalApiLimiter = createApiRateLimiter({
  windowMs: 60_000,
  maxRequests: 240,
  keyPrefix: 'api',
});
const aiApiLimiter = createApiRateLimiter({
  windowMs: 60_000,
  maxRequests: 30,
  keyPrefix: 'ai',
  message: 'AI rate limit exceeded. Please wait briefly before analyzing more media.',
});

app.use('/api', apiOriginCsrfMiddleware);
app.use('/api', generalApiLimiter);

app.get('/api/health', (_req, res) => {
  const mem = process.memoryUsage();
  const netlifyZip = path.resolve(process.cwd(), 'exports', 'muzammil-collection-netlify.zip');
  const backupZip = path.resolve(process.cwd(), 'exports', 'muzammil-collection-complete-backup.zip');
  const netlifyStat = fs.existsSync(netlifyZip) ? fs.statSync(netlifyZip) : null;
  const backupStat = fs.existsSync(backupZip) ? fs.statSync(backupZip) : null;
  const aiConfigured = Boolean(
    process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY.trim() !== 'MY_GEMINI_API_KEY'
  );
  res.json({
    ok: true,
    app: 'MUZAMMIL COLLECTION',
    timezone: 'Asia/Karachi',
    checkedAtUtc: new Date().toISOString(),
    uptimeSeconds: Math.round(process.uptime()),
    memoryRssMb: Number((mem.rss / (1024 * 1024)).toFixed(1)),
    aiConfigured,
    zips: {
      netlify: { ready: Boolean(netlifyStat), sizeBytes: netlifyStat?.size || 0 },
      backup: { ready: Boolean(backupStat), sizeBytes: backupStat?.size || 0 },
    },
  });
});

async function requireBackupDownloadAdmin(req: Request, res: Response, next: NextFunction): Promise<void> {
  const authHeader = req.headers.authorization || '';
  const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  const check = await verifySuperAdminPermission(bearer, 'canViewBackups');
  if (!check.allowed) {
    res.status(bearer ? 403 : 401).json({
      error: check.reason || 'Super Admin backup permission required to download project archives.',
    });
    return;
  }
  next();
}

app.use((req: Request, res: Response, next: NextFunction) => {
  let reqPath = req.path || '';
  try {
    reqPath = decodeURIComponent(reqPath);
  } catch {
    res.status(400).json({ error: 'Malformed request path.' });
    return;
  }
  const normalized = reqPath.replace(/\\+/g, '/').toLowerCase();
  const isFsProtected =
    normalized.startsWith('/@fs/') &&
    (normalized.includes('/exports/') ||
      normalized.includes('/backups/') ||
      normalized.includes('/data/') ||
      normalized.includes('/.git/') ||
      (normalized.includes('/.env') && !normalized.endsWith('/.env.example')));
  if (
    isFsProtected ||
    normalized === '/exports' ||
    normalized.startsWith('/exports/') ||
    normalized === '/backups' ||
    normalized.startsWith('/backups/') ||
    normalized === '/data' ||
    normalized.startsWith('/data/') ||
    normalized === '/.env' ||
    (normalized.startsWith('/.env.') && normalized !== '/.env.example') ||
    normalized === '/.git' ||
    normalized.startsWith('/.git/') ||
    normalized.endsWith('.db') ||
    normalized.endsWith('.db-wal') ||
    normalized.endsWith('.db-shm') ||
    normalized.endsWith('.sqlite') ||
    normalized.endsWith('.sqlite3')
  ) {
    res.status(403).json({ error: 'Direct public access to protected server files is forbidden.' });
    return;
  }
  next();
});

app.get('/api/download-project-zip', requireBackupDownloadAdmin, (_req, res) => {
  const zipPath = path.resolve(process.cwd(), 'exports', 'muzammil-collection-netlify.zip');
  if (!fs.existsSync(zipPath)) {
    res.status(404).json({ error: 'Deployment ZIP package not generated yet.' });
    return;
  }
  res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
  res.download(zipPath, 'muzammil-collection-netlify.zip');
});

app.get('/api/download-project-backup', requireBackupDownloadAdmin, (_req, res) => {
  const zipPath = path.resolve(process.cwd(), 'exports', 'muzammil-collection-complete-backup.zip');
  if (!fs.existsSync(zipPath)) {
    res.status(404).json({ error: 'Project backup ZIP not generated yet.' });
    return;
  }
  res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
  res.download(zipPath, 'muzammil-collection-complete-backup.zip');
});

app.use('/api/auth', authRouter);
app.use('/api/security', securityRouter);
app.use('/api/ai', aiApiLimiter, aiRouter);
app.use('/api/orders', ordersRouter);
app.use('/api/storage', storageRouter);
app.use('/api/invoices', invoicesRouter);
app.use('/api', inventoryRouter);
app.use('/api/discounts', discountsRouter);
app.use('/api', salesRouter);
app.use('/api', financeRouter);
app.use('/api/migration', migrationRouter);

app.use('/api/*', (_req, res) => {
  res.status(404).json({ error: 'API endpoint not found.' });
});

app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  console.error('Server Error:', err);
  res.status(500).json({ error: sanitizePublicErrorMessage(err, isProd) });
});

async function startServer(): Promise<void> {
  const httpServer = http.createServer(app);

  if (!isProd) {
    // Prevent VitePWA's dev virtual helper from calling import.meta.hot.send before WS connects
    // and ensure any previously installed dev-sw.js / sw.js cleanly updates & unregisters itself.
    app.get('/@vite-plugin-pwa/pwa-entry-point-loaded', (_req, res) => {
      res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      res.send('export default function registerDevSW() {}\n');
    });

    app.get(['/dev-sw.js', '/sw.js'], (_req, res) => {
      res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      res.send(
        [
          "self.addEventListener('install', () => { self.skipWaiting(); });",
          "self.addEventListener('activate', (event) => {",
          '  event.waitUntil((async () => {',
          '    try {',
          '      const keys = await caches.keys();',
          '      await Promise.all(keys.map((k) => caches.delete(k)));',
          '    } catch {}',
          '    try {',
          '      await self.registration.unregister();',
          '    } catch {}',
          '    try {',
          "      const clientsList = await self.clients.matchAll({ type: 'window' });",
          '      for (const client of clientsList) {',
          '        client.navigate(client.url);',
          '      }',
          '    } catch {}',
          '  })());',
          '});',
        ].join('\n')
      );
    });

    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        ws: { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(
      express.static(distDir, {
        dotfiles: 'ignore',
        setHeaders: (res, filePath) => {
          if (filePath.endsWith(`${path.sep}sw.js`)) {
            res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
          } else if (filePath.endsWith('.webmanifest') || filePath.endsWith(`${path.sep}manifest.json`)) {
            res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
          }
        },
      })
    );
    app.get('*', (_req, res) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build not found. Run npm run build first.');
      }
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`MUZAMMIL COLLECTION server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
