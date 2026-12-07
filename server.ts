import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import express from 'express';
import { handleGdriveAudioRequest, handleGdriveMediaRequest } from './api/gdrive-audio.ts';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

// Derive a consistent server-side HMAC key for privacy-preserving IP hashing
const VISITOR_HMAC_KEY =
  process.env.VISITOR_HASH_SALT?.trim() ||
  crypto
    .createHash('sha256')
    .update(`narra-story:${process.env.APP_URL || 'local-runtime'}`)
    .digest('hex');

function extractClientIp(req: express.Request): string {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim().length > 0) {
    const first = forwarded.split(',')[0]?.trim();
    if (first) return first;
  } else if (Array.isArray(forwarded) && forwarded.length > 0) {
    const first = forwarded[0]?.split(',')[0]?.trim();
    if (first) return first;
  }
  return req.ip || req.socket.remoteAddress || 'unknown';
}

function getUtcDayBucket(): string {
  const now = new Date();
  const y = now.getUTCFullYear();
  const m = String(now.getUTCMonth() + 1).padStart(2, '0');
  const d = String(now.getUTCDate()).padStart(2, '0');
  return `${y}${m}${d}`;
}

async function startServer() {
  const app = express();
  app.set('trust proxy', true);
  app.disable('x-powered-by');

  // Privacy-preserving per-IP visitor key for visit & read deduplication
  app.get('/api/visitor-key', (req, res) => {
    const clientIp = extractClientIp(req);
    const ipHash = crypto
      .createHmac('sha256', VISITOR_HMAC_KEY)
      .update(clientIp)
      .digest('hex')
      .slice(0, 20);
    const dayBucket = getUtcDayBucket();

    res.setHeader('Cache-Control', 'no-store');
    res.json({
      ipHash,
      dayBucket,
      visitKey: `v_${ipHash}_${dayBucket}`,
      readKey: `r_${ipHash}`,
    });
  });

  // Safe Google Drive public audio & video streaming endpoints (supports ?id=... and /:fileId, GET & HEAD)
  app.all('/api/gdrive-audio', (req, res) => {
    void handleGdriveAudioRequest(req, res);
  });
  app.all('/api/gdrive-audio/:fileId', (req, res) => {
    void handleGdriveAudioRequest(req, res, String(req.params.fileId ?? ''));
  });
  app.all('/api/gdrive-video', (req, res) => {
    void handleGdriveMediaRequest(req, res, undefined, 'video');
  });
  app.all('/api/gdrive-video/:fileId', (req, res) => {
    void handleGdriveMediaRequest(req, res, String(req.params.fileId ?? ''), 'video');
  });

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexPath = path.join(distDir, 'index.html');
      if (fs.existsSync(indexPath)) {
        res.sendFile(indexPath);
      } else {
        res.status(404).send('Build output not found.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Narra Story server listening on http://0.0.0.0:${PORT}`);
  });
}

void startServer();
