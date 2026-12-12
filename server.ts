import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import express from 'express';
import { handleFetchExternalAssetRequest } from './api/fetch-external-asset.ts';
import { handleGdriveAudioRequest } from './api/gdrive-audio.ts';
import {
  handleRobotsRequest,
  handleSitemapRequest,
  injectSeoMetadataIntoHtml,
} from './api/seo.ts';
import { handleVisitorKeyRequest } from './api/visitor-key.ts';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

async function startServer() {
  const app = express();
  app.set('trust proxy', true);
  app.disable('x-powered-by');

  // Search engine discovery endpoints
  app.all('/robots.txt', (req, res) => {
    handleRobotsRequest(req, res);
  });
  app.all('/sitemap.xml', (req, res) => {
    void handleSitemapRequest(req, res);
  });

  // Privacy-preserving per-IP visitor key for visit & read deduplication
  app.get('/api/visitor-key', (req, res) => {
    handleVisitorKeyRequest(req, res);
  });

  // Safe Google Drive public audio streaming endpoints (supports ?id=... and /:fileId, GET & HEAD)
  app.all('/api/gdrive-audio', (req, res) => {
    void handleGdriveAudioRequest(req, res);
  });
  app.all('/api/gdrive-audio/:fileId', (req, res) => {
    void handleGdriveAudioRequest(req, res, String(req.params.fileId ?? ''));
  });

  // Safe allowlisted external asset fetcher (GitHub & public Google Drive) for legacy novel sync
  app.get('/api/fetch-external-asset', (req, res) => {
    void handleFetchExternalAssetRequest(req, res);
  });

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });

    app.get('/', async (req, res, next) => {
      try {
        const indexPath = path.resolve(__dirname, 'index.html');
        const template = fs.readFileSync(indexPath, 'utf-8');
        const seoInjected = await injectSeoMetadataIntoHtml(template, req);
        const transformed = await vite.transformIndexHtml(req.originalUrl, seoInjected);
        res.status(200).setHeader('Content-Type', 'text/html; charset=utf-8').end(transformed);
      } catch (err) {
        next(err);
      }
    });

    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir, { index: false }));
    app.get('*', async (req, res) => {
      const indexPath = path.join(distDir, 'index.html');
      if (!fs.existsSync(indexPath)) {
        res.status(404).send('Build output not found.');
        return;
      }
      try {
        const template = fs.readFileSync(indexPath, 'utf-8');
        const seoInjected = await injectSeoMetadataIntoHtml(template, req);
        res.status(200).setHeader('Content-Type', 'text/html; charset=utf-8').end(seoInjected);
      } catch {
        res.sendFile(indexPath);
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Narrative Playground server listening on http://0.0.0.0:${PORT}`);
  });
}

void startServer();
