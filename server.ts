import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import type { ReadableStream as NodeWebReadableStream } from 'node:stream/web';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import express from 'express';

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

  // Safe Google Drive public audio streaming endpoint (strict file ID allowlist, no arbitrary URLs)
  const GDRIVE_ID_REGEX = /^[a-zA-Z0-9_-]{15,80}$/;
  app.get('/api/gdrive-audio/:fileId', async (req, res) => {
    const fileId = String(req.params.fileId ?? '').trim();
    if (!GDRIVE_ID_REGEX.test(fileId)) {
      res.status(400).json({ error: 'Invalid Google Drive file ID' });
      return;
    }

    const upstreamUrls = [
      `https://drive.usercontent.google.com/download?id=${encodeURIComponent(fileId)}&export=download&confirm=t`,
      `https://docs.google.com/uc?export=download&id=${encodeURIComponent(fileId)}`,
    ];

    const rangeHeader = typeof req.headers.range === 'string' ? req.headers.range : undefined;
    const abortController = new AbortController();
    req.on('close', () => abortController.abort());

    for (const targetUrl of upstreamUrls) {
      try {
        const headers: Record<string, string> = {
          'User-Agent': 'Mozilla/5.0 (compatible; NarraStoryAudio/1.0)',
        };
        if (rangeHeader) {
          headers.Range = rangeHeader;
        }

        const upstream = await fetch(targetUrl, {
          headers,
          redirect: 'follow',
          signal: abortController.signal,
        });

        if (!upstream.ok && upstream.status !== 206) {
          continue;
        }

        const contentType = (upstream.headers.get('content-type') || '').toLowerCase();
        // Reject HTML login/warning pages returned for private or non-public Drive files
        if (contentType.includes('text/html')) {
          continue;
        }

        const resolvedContentType =
          contentType.startsWith('audio/') || contentType.startsWith('video/')
            ? contentType
            : 'audio/mpeg';

        res.status(upstream.status);
        res.setHeader('Content-Type', resolvedContentType);
        res.setHeader('Accept-Ranges', upstream.headers.get('accept-ranges') || 'bytes');
        res.setHeader('Cache-Control', 'public, max-age=3600');

        const contentLength = upstream.headers.get('content-length');
        if (contentLength) res.setHeader('Content-Length', contentLength);
        const contentRange = upstream.headers.get('content-range');
        if (contentRange) res.setHeader('Content-Range', contentRange);

        if (upstream.body) {
          const nodeStream = Readable.fromWeb(
            upstream.body as unknown as NodeWebReadableStream<Uint8Array>,
          );
          nodeStream.on('error', () => {
            if (!res.headersSent) res.status(502).end();
            else res.end();
          });
          nodeStream.pipe(res);
          return;
        }
      } catch {
        if (abortController.signal.aborted) return;
      }
    }

    if (!res.headersSent) {
      res.status(404).json({
        error: 'Audio Google Drive tidak dapat diakses. Pastikan akses file diatur ke publik.',
      });
    }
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
