import crypto from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';

function getHmacKey(): string {
  const explicitSalt = process.env.VISITOR_HASH_SALT?.trim();
  if (explicitSalt) {
    return explicitSalt;
  }

  // Use stable deployment/project identifiers so hashes stay consistent across Vercel cold starts
  const stableScope =
    process.env.VERCEL_PROJECT_PRODUCTION_URL?.trim() ||
    process.env.VERCEL_PROJECT_ID?.trim() ||
    process.env.APP_URL?.trim() ||
    'local-runtime';

  return crypto.createHash('sha256').update(`narra-story:${stableScope}`).digest('hex');
}

function readFirstHeaderValue(value: string | string[] | undefined): string {
  if (typeof value === 'string') {
    const first = value.split(',')[0]?.trim();
    if (first) return first;
  } else if (Array.isArray(value) && value.length > 0) {
    const first = value[0]?.split(',')[0]?.trim();
    if (first) return first;
  }
  return '';
}

function extractClientIp(req: IncomingMessage): string {
  // Prefer Vercel's edge-verified client IP header when deployed on Vercel
  const vercelIp = readFirstHeaderValue(req.headers['x-vercel-forwarded-for']);
  if (vercelIp) return vercelIp;

  const realIp = readFirstHeaderValue(req.headers['x-real-ip']);
  if (realIp) return realIp;

  const forwarded = readFirstHeaderValue(req.headers['x-forwarded-for']);
  if (forwarded) return forwarded;

  return req.socket?.remoteAddress || 'unknown';
}

function getUtcDayBucket(): string {
  const now = new Date();
  const y = now.getUTCFullYear();
  const m = String(now.getUTCMonth() + 1).padStart(2, '0');
  const d = String(now.getUTCDate()).padStart(2, '0');
  return `${y}${m}${d}`;
}

export function handleVisitorKeyRequest(req: IncomingMessage, res: ServerResponse): void {
  const method = (req.method || 'GET').toUpperCase();
  if (method !== 'GET' && method !== 'HEAD') {
    res.statusCode = 405;
    res.setHeader('Allow', 'GET, HEAD');
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(JSON.stringify({ error: 'Method not allowed' }));
    return;
  }

  const clientIp = extractClientIp(req);
  const ipHash = crypto
    .createHmac('sha256', getHmacKey())
    .update(clientIp)
    .digest('hex')
    .slice(0, 20);
  const dayBucket = getUtcDayBucket();

  const body = JSON.stringify({
    ipHash,
    dayBucket,
    visitKey: `v_${ipHash}_${dayBucket}`,
    readKey: `r_${ipHash}`,
  });

  res.statusCode = 200;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store, max-age=0');
  res.setHeader('X-Content-Type-Options', 'nosniff');

  if (method === 'HEAD') {
    res.end();
    return;
  }

  res.end(body);
}

export default function handler(req: IncomingMessage, res: ServerResponse): void {
  handleVisitorKeyRequest(req, res);
}
