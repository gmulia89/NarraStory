import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { Readable } from 'node:stream';
import type { ReadableStream as NodeWebReadableStream } from 'node:stream/web';

export type GdriveMediaKind = 'audio' | 'video';

const GDRIVE_ID_REGEX = /^[a-zA-Z0-9_-]{15,80}$/;
const RESOURCE_KEY_REGEX = /^[a-zA-Z0-9_-]{4,80}$/;
const TOKEN_REGEX = /^[a-zA-Z0-9_.:-]{1,200}$/;
const SINGLE_RANGE_REGEX = /^bytes=(\d*)-(\d*)$/;

const BROWSER_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const CACHE_DIR = path.resolve(os.tmpdir(), 'narra-gdrive-media');
const MAX_CACHE_FILE_BYTES = 60 * 1024 * 1024; // 60 MB max per cached media file
const MAX_CACHE_ENTRIES = 6;
const CACHE_TTL_MS = 30 * 60 * 1000; // 30 minutes

interface CachedMediaMeta {
  contentType: string;
  size: number;
  cachedAt: number;
}

interface DownloadOutcome {
  ok: true;
  filePath: string;
  meta: CachedMediaMeta;
}

interface DownloadFailure {
  ok: false;
  statusCode: number;
  error: string;
  tooLarge?: boolean;
}

const inFlightDownloads = new Map<string, Promise<DownloadOutcome | DownloadFailure>>();

function isTrustedGoogleHost(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    return (
      host === 'drive.google.com' ||
      host === 'docs.google.com' ||
      host === 'drive.usercontent.google.com' ||
      host.endsWith('.googleusercontent.com') ||
      host.endsWith('.google.com')
    );
  } catch {
    return false;
  }
}

function inferMediaContentType(
  rawContentType: string,
  contentDisposition: string | null,
  kind: GdriveMediaKind,
  sniffedHead?: Buffer,
): string {
  // Inspect magic bytes if available for accurate container detection
  if (sniffedHead && sniffedHead.length >= 12) {
    // MP4 / MOV: bytes 4..8 === 'ftyp'
    if (sniffedHead.subarray(4, 8).toString('ascii') === 'ftyp') {
      return kind === 'audio' ? 'audio/mp4' : 'video/mp4';
    }
    // WebM / Matroska: 0x1A 0x45 0xDF 0xA3
    if (
      sniffedHead[0] === 0x1a &&
      sniffedHead[1] === 0x45 &&
      sniffedHead[2] === 0xdf &&
      sniffedHead[3] === 0xa3
    ) {
      return kind === 'audio' ? 'audio/webm' : 'video/webm';
    }
    // Ogg: 'OggS'
    if (sniffedHead.subarray(0, 4).toString('ascii') === 'OggS') {
      return kind === 'audio' ? 'audio/ogg' : 'video/ogg';
    }
    // MP3: 'ID3' or frame sync 0xFF 0xFB / 0xFF 0xF3 / 0xFF 0xF2
    if (
      sniffedHead.subarray(0, 3).toString('ascii') === 'ID3' ||
      (sniffedHead[0] === 0xff && (sniffedHead[1] & 0xe0) === 0xe0)
    ) {
      return 'audio/mpeg';
    }
    // WAV: 'RIFF' ... 'WAVE'
    if (
      sniffedHead.subarray(0, 4).toString('ascii') === 'RIFF' &&
      sniffedHead.subarray(8, 12).toString('ascii') === 'WAVE'
    ) {
      return 'audio/wav';
    }
  }

  const cleaned = rawContentType.split(';')[0]?.trim().toLowerCase() ?? '';
  if (cleaned.startsWith('video/') || cleaned.startsWith('audio/')) {
    return cleaned;
  }

  const disp = (contentDisposition ?? '').toLowerCase();
  if (kind === 'video') {
    if (disp.includes('.webm')) return 'video/webm';
    if (disp.includes('.ogv') || disp.includes('.ogg')) return 'video/ogg';
    if (disp.includes('.mov') || disp.includes('.m4v') || disp.includes('.mp4')) {
      return 'video/mp4';
    }
    return 'video/mp4';
  }

  if (disp.includes('.ogg') || disp.includes('.oga')) return 'audio/ogg';
  if (disp.includes('.wav')) return 'audio/wav';
  if (disp.includes('.m4a') || disp.includes('.mp4')) return 'audio/mp4';
  if (disp.includes('.aac')) return 'audio/aac';
  if (disp.includes('.flac')) return 'audio/flac';
  if (disp.includes('.webm')) return 'audio/webm';
  return 'audio/mpeg';
}

function looksLikeHtmlBuffer(buf: Buffer): boolean {
  const snippet = buf.subarray(0, 256).toString('utf-8').trimStart().toLowerCase();
  return (
    snippet.startsWith('<!doctype html') ||
    snippet.startsWith('<html') ||
    snippet.startsWith('<head') ||
    snippet.startsWith('<body') ||
    snippet.includes('accounts.google.com/servicelogin') ||
    snippet.includes('download-form')
  );
}

function isNonMediaPayloadType(rawContentType: string): boolean {
  const cleaned = rawContentType.split(';')[0]?.trim().toLowerCase() ?? '';
  return (
    cleaned.includes('text/html') ||
    cleaned.includes('application/json') ||
    cleaned.includes('text/plain') ||
    cleaned.includes('application/xml') ||
    cleaned.includes('text/xml')
  );
}

function isPrivateOrLoginHtml(html: string): boolean {
  const lower = html.toLowerCase();
  return (
    lower.includes('accounts.google.com/servicelogin') ||
    lower.includes('sign in to continue') ||
    lower.includes('you need access') ||
    lower.includes('request access') ||
    lower.includes('minta akses') ||
    lower.includes('anda perlu akses')
  );
}

function extractDriveConfirmParams(html: string): {
  confirm?: string;
  uuid?: string;
  at?: string;
} | null {
  const uuidMatch =
    html.match(/name=["']uuid["'][^>]*value=["']([^"']+)["']/i) ??
    html.match(/value=["']([^"']+)["'][^>]*name=["']uuid["']/i) ??
    html.match(/[?&;]uuid=([a-zA-Z0-9_.:-]+)/i);

  const confirmMatch =
    html.match(/name=["']confirm["'][^>]*value=["']([^"']+)["']/i) ??
    html.match(/value=["']([^"']+)["'][^>]*name=["']confirm["']/i) ??
    html.match(/[?&;]confirm=([a-zA-Z0-9_.:-]+)/i);

  const atMatch =
    html.match(/name=["']at["'][^>]*value=["']([^"']+)["']/i) ??
    html.match(/value=["']([^"']+)["'][^>]*name=["']at["']/i);

  const uuid = uuidMatch?.[1]?.trim();
  const confirm = confirmMatch?.[1]?.trim();
  const at = atMatch?.[1]?.trim();

  const validUuid = uuid && TOKEN_REGEX.test(uuid) ? uuid : undefined;
  const validConfirm = confirm && TOKEN_REGEX.test(confirm) ? confirm : undefined;
  const validAt = at && TOKEN_REGEX.test(at) ? at : undefined;

  if (!validUuid && !validConfirm) return null;
  return { confirm: validConfirm ?? 't', uuid: validUuid, at: validAt };
}

function extractCookieHeader(headers: Headers): string | undefined {
  const maybeGetSetCookie = (headers as Headers & { getSetCookie?: () => string[] }).getSetCookie;
  let rawCookies: string[] = [];

  if (typeof maybeGetSetCookie === 'function') {
    rawCookies = maybeGetSetCookie.call(headers);
  } else {
    const single = headers.get('set-cookie');
    if (single) rawCookies = [single];
  }

  const pairs = rawCookies
    .map((entry) => entry.split(';')[0]?.trim())
    .filter((pair): pair is string => Boolean(pair && pair.includes('=')));

  return pairs.length > 0 ? pairs.join('; ') : undefined;
}

async function readBoundedText(response: Response, maxBytes = 131072): Promise<string> {
  if (!response.body) return '';
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;

  try {
    while (total < maxBytes) {
      const { done, value } = await reader.read();
      if (done || !value) break;
      chunks.push(value);
      total += value.byteLength;
    }
  } finally {
    try {
      await reader.cancel();
    } catch {
      // Ignore cancel errors
    }
  }

  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder('utf-8', { fatal: false }).decode(merged);
}

function sendJson(res: ServerResponse, statusCode: number, body: Record<string, string>) {
  if (res.headersSent) return;
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(body));
}

function getSafeCachePaths(
  fileId: string,
  resourceKey: string | undefined,
  kind: GdriveMediaKind,
): { binPath: string; metaPath: string; partPath: string; cacheKey: string } {
  const hash = crypto
    .createHash('sha256')
    .update(`${kind}:${fileId}:${resourceKey ?? ''}`)
    .digest('hex');
  const binPath = path.resolve(CACHE_DIR, `${hash}.bin`);
  const metaPath = path.resolve(CACHE_DIR, `${hash}.meta.json`);
  const partPath = path.resolve(
    CACHE_DIR,
    `${hash}.${Date.now()}.${Math.random().toString(36).slice(2, 8)}.part`,
  );

  // Strict directory confinement boundary check
  const prefix = CACHE_DIR + path.sep;
  if (
    !binPath.startsWith(prefix) ||
    !metaPath.startsWith(prefix) ||
    !partPath.startsWith(prefix)
  ) {
    throw new Error('Unsafe cache path');
  }

  return { binPath, metaPath, partPath, cacheKey: hash };
}

function ensureCacheDir(): boolean {
  try {
    fs.mkdirSync(CACHE_DIR, { recursive: true });
    return true;
  } catch {
    return false;
  }
}

function pruneCacheLru(): void {
  try {
    const entries = fs
      .readdirSync(CACHE_DIR)
      .filter((name) => name.endsWith('.bin'))
      .map((name) => {
        const fullPath = path.resolve(CACHE_DIR, name);
        const stat = fs.statSync(fullPath);
        return { name, fullPath, mtimeMs: stat.mtimeMs };
      })
      .sort((a, b) => b.mtimeMs - a.mtimeMs);

    for (const stale of entries.slice(MAX_CACHE_ENTRIES)) {
      try {
        fs.unlinkSync(stale.fullPath);
      } catch {
        // Ignore cleanup failure
      }
      const metaFull = stale.fullPath.replace(/\.bin$/, '.meta.json');
      try {
        fs.unlinkSync(metaFull);
      } catch {
        // Ignore cleanup failure
      }
    }
  } catch {
    // Non-fatal
  }
}

function readValidCacheEntry(
  binPath: string,
  metaPath: string,
): { filePath: string; meta: CachedMediaMeta } | null {
  try {
    if (!fs.existsSync(binPath) || !fs.existsSync(metaPath)) return null;
    const rawMeta = JSON.parse(fs.readFileSync(metaPath, 'utf-8')) as Partial<CachedMediaMeta>;
    if (
      typeof rawMeta.contentType !== 'string' ||
      typeof rawMeta.size !== 'number' ||
      typeof rawMeta.cachedAt !== 'number'
    ) {
      return null;
    }
    if (Date.now() - rawMeta.cachedAt > CACHE_TTL_MS) return null;
    const stat = fs.statSync(binPath);
    if (stat.size <= 0 || stat.size !== rawMeta.size) return null;
    return {
      filePath: binPath,
      meta: {
        contentType: rawMeta.contentType,
        size: rawMeta.size,
        cachedAt: rawMeta.cachedAt,
      },
    };
  } catch {
    return null;
  }
}

/**
 * Serves exact HTTP 200 or 206 Partial Content Range requests directly from a cached local file.
 * Crucial for MP4 videos whose `moov` metadata atom sits at the end of the file (so browsers can
 * instantly seek to the final bytes and loop seamlessly without re-hitting Google Drive).
 */
function serveFileWithRanges(
  req: IncomingMessage,
  res: ServerResponse,
  filePath: string,
  meta: CachedMediaMeta,
): void {
  const totalSize = meta.size;
  const rawRange = typeof req.headers.range === 'string' ? req.headers.range.trim() : '';

  res.setHeader('Content-Type', meta.contentType);
  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('Cache-Control', 'public, max-age=3600');
  res.setHeader('X-Content-Type-Options', 'nosniff');

  if (rawRange) {
    const match = rawRange.match(SINGLE_RANGE_REGEX);
    if (!match) {
      res.statusCode = 416;
      res.setHeader('Content-Range', `bytes */${totalSize}`);
      res.end();
      return;
    }

    const startStr = match[1];
    const endStr = match[2];
    let start: number;
    let end: number;

    if (startStr === '' && endStr !== '') {
      // Suffix range: bytes=-500
      const suffixLen = Number.parseInt(endStr, 10);
      if (!Number.isFinite(suffixLen) || suffixLen <= 0) {
        res.statusCode = 416;
        res.setHeader('Content-Range', `bytes */${totalSize}`);
        res.end();
        return;
      }
      start = Math.max(0, totalSize - suffixLen);
      end = totalSize - 1;
    } else {
      start = startStr === '' ? 0 : Number.parseInt(startStr, 10);
      end = endStr === '' ? totalSize - 1 : Math.min(totalSize - 1, Number.parseInt(endStr, 10));
    }

    if (
      !Number.isFinite(start) ||
      !Number.isFinite(end) ||
      start < 0 ||
      start >= totalSize ||
      end < start
    ) {
      res.statusCode = 416;
      res.setHeader('Content-Range', `bytes */${totalSize}`);
      res.end();
      return;
    }

    const chunkLength = end - start + 1;
    res.statusCode = 206;
    res.setHeader('Content-Range', `bytes ${start}-${end}/${totalSize}`);
    res.setHeader('Content-Length', String(chunkLength));

    if (req.method === 'HEAD') {
      res.end();
      return;
    }

    const stream = fs.createReadStream(filePath, { start, end });
    stream.on('error', () => {
      if (!res.headersSent) res.statusCode = 500;
      if (!res.writableEnded) res.end();
    });
    res.on('close', () => {
      if (!res.writableEnded) stream.destroy();
    });
    stream.pipe(res);
    return;
  }

  res.statusCode = 200;
  res.setHeader('Content-Length', String(totalSize));

  if (req.method === 'HEAD') {
    res.end();
    return;
  }

  const stream = fs.createReadStream(filePath);
  stream.on('error', () => {
    if (!res.headersSent) res.statusCode = 500;
    if (!res.writableEnded) res.end();
  });
  res.on('close', () => {
    if (!res.writableEnded) stream.destroy();
  });
  stream.pipe(res);
}

/**
 * Downloads a Google Drive public media file ONCE (without Range headers, automatically handling
 * large-file virus-scan HTML confirmation forms + cookies) and writes it atomically to `/tmp`.
 */
async function downloadDriveMediaToCache(
  fileId: string,
  resourceKey: string | undefined,
  kind: GdriveMediaKind,
  binPath: string,
  metaPath: string,
  partPath: string,
): Promise<DownloadOutcome | DownloadFailure> {
  const abortController = new AbortController();
  const timeoutHandle = setTimeout(() => abortController.abort(), 45_000);

  const buildHeaders = (cookie?: string): Record<string, string> => {
    const headers: Record<string, string> = {
      'User-Agent': BROWSER_USER_AGENT,
      Accept:
        kind === 'video'
          ? 'video/*,application/octet-stream;q=0.9,*/*;q=0.5'
          : 'audio/*,application/octet-stream;q=0.9,*/*;q=0.5',
    };
    if (cookie) headers.Cookie = cookie;
    return headers;
  };

  const makeUrl = (base: string, params: Record<string, string>) => {
    const sp = new URLSearchParams(params);
    if (resourceKey) sp.set('resourcekey', resourceKey);
    return `${base}?${sp.toString()}`;
  };

  const candidateUrls = [
    makeUrl('https://drive.usercontent.google.com/download', {
      id: fileId,
      export: 'download',
      authuser: '0',
      confirm: 't',
    }),
    makeUrl('https://drive.google.com/uc', {
      export: 'download',
      id: fileId,
      confirm: 't',
    }),
    makeUrl('https://docs.google.com/uc', {
      export: 'download',
      id: fileId,
    }),
  ];

  const saveResponseToDisk = async (
    upstream: Response,
  ): Promise<DownloadOutcome | DownloadFailure | null> => {
    if (!upstream.body) return null;

    const declaredLength = Number.parseInt(upstream.headers.get('content-length') || '', 10);
    if (Number.isFinite(declaredLength) && declaredLength > MAX_CACHE_FILE_BYTES) {
      void upstream.body.cancel().catch(() => {});
      return {
        ok: false,
        statusCode: 413,
        tooLarge: true,
        error: 'Ukuran file Google Drive terlalu besar untuk streaming langsung (maksimal 60 MB).',
      };
    }

    const reader = upstream.body.getReader();
    let ws: fs.WriteStream | null = null;
    let totalBytes = 0;
    let headBuf = Buffer.alloc(0);

    try {
      ws = fs.createWriteStream(partPath);
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (!value || value.byteLength === 0) continue;

        const chunk = Buffer.from(value);
        if (headBuf.length < 512) {
          headBuf = Buffer.concat([headBuf, chunk]).subarray(0, 512);
          if (headBuf.length >= 32 && looksLikeHtmlBuffer(headBuf)) {
            await reader.cancel().catch(() => {});
            ws.destroy();
            try {
              fs.unlinkSync(partPath);
            } catch {
              // Ignore
            }
            return null;
          }
        }

        totalBytes += chunk.byteLength;
        if (totalBytes > MAX_CACHE_FILE_BYTES) {
          await reader.cancel().catch(() => {});
          ws.destroy();
          try {
            fs.unlinkSync(partPath);
          } catch {
            // Ignore
          }
          return {
            ok: false,
            statusCode: 413,
            tooLarge: true,
            error:
              'Ukuran file Google Drive terlalu besar untuk streaming langsung (maksimal 60 MB).',
          };
        }

        if (!ws.write(chunk)) {
          await new Promise<void>((resolve, reject) => {
            ws!.once('drain', resolve);
            ws!.once('error', reject);
          });
        }
      }

      if (totalBytes === 0 || looksLikeHtmlBuffer(headBuf)) {
        ws.destroy();
        try {
          fs.unlinkSync(partPath);
        } catch {
          // Ignore
        }
        return null;
      }

      await new Promise<void>((resolve, reject) => {
        ws!.end(() => resolve());
        ws!.once('error', reject);
      });

      const resolvedContentType = inferMediaContentType(
        upstream.headers.get('content-type') || '',
        upstream.headers.get('content-disposition'),
        kind,
        headBuf,
      );

      const meta: CachedMediaMeta = {
        contentType: resolvedContentType,
        size: totalBytes,
        cachedAt: Date.now(),
      };

      fs.renameSync(partPath, binPath);
      fs.writeFileSync(metaPath, JSON.stringify(meta));
      pruneCacheLru();

      return { ok: true, filePath: binPath, meta };
    } catch {
      if (ws) ws.destroy();
      try {
        if (fs.existsSync(partPath)) fs.unlinkSync(partPath);
      } catch {
        // Ignore
      }
      return null;
    }
  };

  let sawPrivateOrBlocked = false;

  try {
    for (const targetUrl of candidateUrls) {
      try {
        const upstream = await fetch(targetUrl, {
          method: 'GET',
          headers: buildHeaders(),
          redirect: 'follow',
          signal: abortController.signal,
        });

        if (upstream.url && !isTrustedGoogleHost(upstream.url)) {
          void upstream.body?.cancel().catch(() => {});
          continue;
        }

        if (upstream.status === 401 || upstream.status === 403) {
          sawPrivateOrBlocked = true;
          void upstream.body?.cancel().catch(() => {});
          continue;
        }

        if (!upstream.ok && upstream.status !== 206) {
          void upstream.body?.cancel().catch(() => {});
          continue;
        }

        const contentType = (upstream.headers.get('content-type') || '').toLowerCase();

        // Handle Google Drive HTML interstitials (large-file virus-scan confirmation OR private login page)
        if (contentType.includes('text/html')) {
          const cookieHeader = extractCookieHeader(upstream.headers);
          const html = await readBoundedText(upstream);

          if (isPrivateOrLoginHtml(html)) {
            sawPrivateOrBlocked = true;
            continue;
          }

          const confirmParams = extractDriveConfirmParams(html);
          if (confirmParams) {
            const confirmedQuery: Record<string, string> = {
              id: fileId,
              export: 'download',
              authuser: '0',
              confirm: confirmParams.confirm ?? 't',
            };
            if (confirmParams.uuid) confirmedQuery.uuid = confirmParams.uuid;
            if (confirmParams.at) confirmedQuery.at = confirmParams.at;

            const confirmedUrl = makeUrl(
              'https://drive.usercontent.google.com/download',
              confirmedQuery,
            );

            const confirmedResp = await fetch(confirmedUrl, {
              method: 'GET',
              headers: buildHeaders(cookieHeader),
              redirect: 'follow',
              signal: abortController.signal,
            });

            if (confirmedResp.url && !isTrustedGoogleHost(confirmedResp.url)) {
              void confirmedResp.body?.cancel().catch(() => {});
              continue;
            }

            if (confirmedResp.status === 401 || confirmedResp.status === 403) {
              sawPrivateOrBlocked = true;
              void confirmedResp.body?.cancel().catch(() => {});
              continue;
            }

            const confirmedType = (confirmedResp.headers.get('content-type') || '').toLowerCase();
            if (
              (confirmedResp.ok || confirmedResp.status === 206) &&
              !isNonMediaPayloadType(confirmedType)
            ) {
              const saved = await saveResponseToDisk(confirmedResp);
              if (saved) return saved;
            } else {
              void confirmedResp.body?.cancel().catch(() => {});
            }
          }
          continue;
        }

        if (isNonMediaPayloadType(contentType)) {
          void upstream.body?.cancel().catch(() => {});
          continue;
        }

        const saved = await saveResponseToDisk(upstream);
        if (saved) return saved;
      } catch {
        if (abortController.signal.aborted) {
          return {
            ok: false,
            statusCode: 504,
            error:
              kind === 'video'
                ? 'Waktu tunggu mengunduh video dari Google Drive habis. Coba ukuran video lebih ringkas (< 30 MB).'
                : 'Waktu tunggu mengunduh audio dari Google Drive habis. Silakan coba lagi.',
          };
        }
      }
    }

    if (sawPrivateOrBlocked) {
      return {
        ok: false,
        statusCode: 403,
        error:
          'File Google Drive masih terkunci/privat. Ubah izin berbagi di Google Drive menjadi "Siapa saja yang memiliki link" (Pelihat).',
      };
    }

    return {
      ok: false,
      statusCode: 404,
      error:
        kind === 'video'
          ? 'Video Google Drive tidak dapat diunduh. Pastikan tautan benar, berformat MP4/WebM, dan akses file diatur ke publik.'
          : 'Audio Google Drive tidak dapat diunduh. Pastikan tautan benar, berformat MP3/OGG/WAV, dan akses file diatur ke publik.',
    };
  } finally {
    clearTimeout(timeoutHandle);
  }
}

/**
 * Fallback direct streaming pipe if local `/tmp` caching is unavailable or file exceeds cache cap.
 */
async function streamDirectlyWithoutCache(
  req: IncomingMessage,
  res: ServerResponse,
  fileId: string,
  resourceKey: string | undefined,
  kind: GdriveMediaKind,
): Promise<void> {
  const sp = new URLSearchParams({
    id: fileId,
    export: 'download',
    authuser: '0',
    confirm: 't',
  });
  if (resourceKey) sp.set('resourcekey', resourceKey);
  const url = `https://drive.usercontent.google.com/download?${sp.toString()}`;

  const abortController = new AbortController();
  const onClose = () => {
    if (!res.writableEnded) abortController.abort();
  };
  res.on('close', onClose);

  try {
    const upstream = await fetch(url, {
      method: 'GET',
      headers: {
        'User-Agent': BROWSER_USER_AGENT,
      },
      redirect: 'follow',
      signal: abortController.signal,
    });

    if (
      !upstream.ok ||
      (upstream.url && !isTrustedGoogleHost(upstream.url)) ||
      isNonMediaPayloadType(upstream.headers.get('content-type') || '') ||
      !upstream.body
    ) {
      sendJson(res, 404, {
        error:
          kind === 'video'
            ? 'Video Google Drive tidak dapat diakses secara langsung.'
            : 'Audio Google Drive tidak dapat diakses secara langsung.',
      });
      return;
    }

    res.statusCode = 200;
    res.setHeader(
      'Content-Type',
      inferMediaContentType(
        upstream.headers.get('content-type') || '',
        upstream.headers.get('content-disposition'),
        kind,
      ),
    );
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    const cl = upstream.headers.get('content-length');
    if (cl) res.setHeader('Content-Length', cl);

    if (req.method === 'HEAD') {
      void upstream.body.cancel().catch(() => {});
      res.end();
      return;
    }

    const nodeStream = Readable.fromWeb(
      upstream.body as unknown as NodeWebReadableStream<Uint8Array>,
    );
    nodeStream.on('error', () => {
      if (!res.headersSent) res.statusCode = 502;
      if (!res.writableEnded) res.end();
    });
    nodeStream.pipe(res);
  } catch {
    if (!res.headersSent) {
      sendJson(res, 502, { error: 'Gagal mengalirkan media dari Google Drive.' });
    }
  } finally {
    res.off('close', onClose);
  }
}

/**
 * Shared Google Drive public audio & video streaming handler.
 * Downloads once into bounded `/tmp` cache and serves exact HTTP 206 Partial Content Range responses
 * so MP4 videos (even with `moov` at EOF) and MP3 tracks play and loop reliably on desktop & mobile.
 */
export async function handleGdriveMediaRequest(
  req: IncomingMessage,
  res: ServerResponse,
  overrideFileId?: string,
  defaultKind: GdriveMediaKind = 'audio',
): Promise<void> {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    sendJson(res, 405, { error: 'Method not allowed' });
    return;
  }

  const parsedReqUrl = new URL(req.url || '/', 'http://localhost');
  const queryKind = parsedReqUrl.searchParams.get('kind')?.trim().toLowerCase();
  const kind: GdriveMediaKind =
    queryKind === 'video' ? 'video' : queryKind === 'audio' ? 'audio' : defaultKind;

  let rawFileId = (overrideFileId ?? parsedReqUrl.searchParams.get('id') ?? '').trim();

  if (!rawFileId) {
    const pathMatch = parsedReqUrl.pathname.match(/\/api\/gdrive-(?:audio|video)\/([^/]+)$/);
    if (pathMatch?.[1]) {
      rawFileId = decodeURIComponent(pathMatch[1]).trim();
    }
  }

  if (!GDRIVE_ID_REGEX.test(rawFileId)) {
    sendJson(res, 400, { error: 'ID file Google Drive tidak valid.' });
    return;
  }

  const rawResourceKey = (parsedReqUrl.searchParams.get('resourcekey') ?? '').trim();
  const resourceKey =
    rawResourceKey && RESOURCE_KEY_REGEX.test(rawResourceKey) ? rawResourceKey : undefined;

  if (!ensureCacheDir()) {
    await streamDirectlyWithoutCache(req, res, rawFileId, resourceKey, kind);
    return;
  }

  const { binPath, metaPath, partPath, cacheKey } = getSafeCachePaths(
    rawFileId,
    resourceKey,
    kind,
  );

  // Fast path: serve exact 200/206 Range bytes directly from warm disk cache
  const cached = readValidCacheEntry(binPath, metaPath);
  if (cached) {
    serveFileWithRanges(req, res, cached.filePath, cached.meta);
    return;
  }

  // Deduplicate concurrent Range requests from the browser while fetching once from Google Drive
  let pending = inFlightDownloads.get(cacheKey);
  if (!pending) {
    pending = downloadDriveMediaToCache(
      rawFileId,
      resourceKey,
      kind,
      binPath,
      metaPath,
      partPath,
    ).finally(() => {
      inFlightDownloads.delete(cacheKey);
    });
    inFlightDownloads.set(cacheKey, pending);
  }

  const result = await pending;
  if (res.writableEnded || res.destroyed) return;

  if (result.ok) {
    serveFileWithRanges(req, res, result.filePath, result.meta);
    return;
  }

  if (result.tooLarge) {
    await streamDirectlyWithoutCache(req, res, rawFileId, resourceKey, kind);
    return;
  }

  sendJson(res, result.statusCode, { error: result.error });
}

export async function handleGdriveAudioRequest(
  req: IncomingMessage,
  res: ServerResponse,
  overrideFileId?: string,
): Promise<void> {
  await handleGdriveMediaRequest(req, res, overrideFileId, 'audio');
}

export default async function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
  await handleGdriveMediaRequest(req, res, undefined, 'audio');
}
