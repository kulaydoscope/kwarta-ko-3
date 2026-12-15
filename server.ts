import 'dotenv/config';
import express from 'express';
import path from 'node:path';
import { registerAuthRoutes, verifyCsrfForCookieMutations } from './server/auth.ts';
import { getDb } from './server/db.ts';
import { publishSessionRevoked, registerLedgerAndSyncRoutes } from './server/sync.ts';

export async function createApp() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '5mb' }));
  app.use('/api', verifyCsrfForCookieMutations);

  // Initialize SQLite database schema on startup
  getDb();

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  registerAuthRoutes(app, publishSessionRevoked);
  registerLedgerAndSyncRoutes(app);

  // Global error handler for malformed JSON or unexpected errors (never leaks stack/secrets)
  app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    if (err instanceof SyntaxError && 'body' in err) {
      res.status(400).json({ error: 'Malformed JSON request body.', code: 'BAD_JSON' });
      return;
    }
    res.status(500).json({ error: 'Internal server error.', code: 'INTERNAL_ERROR' });
  });

  if (process.env.NODE_ENV === 'production') {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(
      express.static(distDir, {
        setHeaders: (res, filePath) => {
          if (
            filePath.endsWith('index.html') ||
            filePath.endsWith('sw.js') ||
            filePath.endsWith('registerSW.js') ||
            filePath.endsWith('manifest.webmanifest')
          ) {
            res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
          }
        },
      })
    );
    app.get('*', (req, res) => {
      if (
        req.path.startsWith('/assets/') ||
        /\.(?:js|mjs|css|map|png|jpe?g|svg|ico|webp|woff2?|json|webmanifest)$/i.test(req.path)
      ) {
        res.status(404).end();
        return;
      }
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  return app;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(import.meta.filename);
if (isMain) {
  const port = Number(process.env.PORT || 3000);
  createApp().then((app) => {
    app.listen(port, '0.0.0.0', () => {
      console.log(`KwartaKo server listening on http://0.0.0.0:${port}`);
    });
  });
}
