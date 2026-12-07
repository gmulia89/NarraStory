import type { IncomingMessage, ServerResponse } from 'node:http';
import { Readable } from 'node:stream';
import type { ReadableStream as NodeWebReadableStream } from 'node:stream/web';

const GDRIVE_ID_REGEX = /^[a-zA-Z0-9_-]{15,80}$/;
const RESOURCE_KEY_REGEX = /^[a-zA-Z0-9_-]{4,80}$/;
const TOKEN_REGEX = /^[a-zA-Z0-9_.:-]{1,200}$/;
const RANGE_HEADER_REGEX = /^bytes=\d*-\d*(?:,\s*\d*-\d*)*$/;

const BROWSER_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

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

export type GdriveMediaKind = 'audio' | 'video';

function inferMediaContentType(
  rawContentType: string,
  contentDisposition: string | null,
  kind: GdriveMediaKind,
): string {
  const cleaned = rawContentType.split(';')[0]?.trim().toLowerCase() ?? '';
  if (cleaned.startsWith('video/') || cleaned.startsWith('audio/')) {
    return cleaned;
  }

  const disp = (contentDisposition ?? '').toLowerCase();
  if (kind === 'video') {
    if (disp.includes('.webm')) return 'video/webm';
    if (disp.includes('.ogv') || disp.includes('.ogg')) return 'video/ogg';
    if (disp.includes('.mov')) return 'video/mp4';
    if (disp.includes('.m4v') || disp.includes('.mp4')) return 'video/mp4';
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

function pipeMediaResponse(
  req: IncomingMessage,
  res: ServerResponse,
  upstream: Response,
  kind: GdriveMediaKind,
): void {
  const rawContentType = upstream.headers.get('content-type') || '';
  const contentDisposition = upstream.headers.get('content-disposition');
  const resolvedContentType = inferMediaContentType(rawContentType, contentDisposition, kind);

  res.statusCode = upstream.status;
  res.setHeader('Content-Type', resolvedContentType);
  res.setHeader('Accept-Ranges', upstream.headers.get('accept-ranges') || 'bytes');
  res.setHeader('Cache-Control', 'public, max-age=3600');
  res.setHeader('X-Content-Type-Options', 'nosniff');

  const contentLength = upstream.headers.get('content-length');
  if (contentLength) res.setHeader('Content-Length', contentLength);
  const contentRange = upstream.headers.get('content-range');
  if (contentRange) res.setHeader('Content-Range', contentRange);

  if (req.method === 'HEAD' || !upstream.body) {
    if (upstream.body) {
      void upstream.body.cancel().catch(() => {});
    }
    res.end();
    return;
  }

  const nodeStream = Readable.fromWeb(
    upstream.body as unknown as NodeWebReadableStream<Uint8Array>,
  );
  nodeStream.on('error', () => {
    if (!res.headersSent) {
      res.statusCode = 502;
    }
    if (!res.writableEnded) {
      res.end();
    }
  });
  nodeStream.pipe(res);
}

/**
 * Shared Google Drive public audio & video streaming handler.
 * Works identically in Express (`server.ts`) and as a Vercel Node.js serverless function.
 * Strictly validates Google Drive file IDs and only requests hardcoded Google Drive origins.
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

  const rawRange = typeof req.headers.range === 'string' ? req.headers.range.trim() : '';
  const safeRange = rawRange && RANGE_HEADER_REGEX.test(rawRange) ? rawRange : undefined;

  const abortController = new AbortController();
  const timeoutHandle = setTimeout(() => abortController.abort(), 25_000);
  const onClose = () => abortController.abort();
  req.on('close', onClose);

  const buildBaseHeaders = (cookie?: string): Record<string, string> => {
    const headers: Record<string, string> = {
      'User-Agent': BROWSER_USER_AGENT,
      Accept:
        kind === 'video'
          ? 'video/*,application/octet-stream;q=0.9,*/*;q=0.5'
          : 'audio/*,application/octet-stream;q=0.9,*/*;q=0.5',
    };
    if (safeRange) headers.Range = safeRange;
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
      id: rawFileId,
      export: 'download',
      confirm: 't',
    }),
    makeUrl('https://drive.google.com/uc', {
      export: 'download',
      id: rawFileId,
      confirm: 't',
    }),
    makeUrl('https://docs.google.com/uc', {
      export: 'download',
      id: rawFileId,
    }),
  ];

  let sawPrivateOrBlocked = false;

  try {
    for (const targetUrl of candidateUrls) {
      try {
        const upstream = await fetch(targetUrl, {
          method: 'GET',
          headers: buildBaseHeaders(),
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

        // Handle Google Drive HTML interstitials (large-file virus-scan confirmation OR login/private page)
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
              id: rawFileId,
              export: 'download',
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
              headers: buildBaseHeaders(cookieHeader),
              redirect: 'follow',
              signal: abortController.signal,
            });

            if (confirmedResp.url && !isTrustedGoogleHost(confirmedResp.url)) {
              void confirmedResp.body?.cancel().catch(() => {});
              continue;
            }

            const confirmedType = (confirmedResp.headers.get('content-type') || '').toLowerCase();
            if (
              (confirmedResp.ok || confirmedResp.status === 206) &&
              !isNonMediaPayloadType(confirmedType)
            ) {
              clearTimeout(timeoutHandle);
              pipeMediaResponse(req, res, confirmedResp, kind);
              return;
            }

            if (confirmedResp.status === 401 || confirmedResp.status === 403) {
              sawPrivateOrBlocked = true;
            }
            void confirmedResp.body?.cancel().catch(() => {});
          }
          continue;
        }

        if (isNonMediaPayloadType(contentType)) {
          void upstream.body?.cancel().catch(() => {});
          continue;
        }

        clearTimeout(timeoutHandle);
        pipeMediaResponse(req, res, upstream, kind);
        return;
      } catch {
        if (abortController.signal.aborted) {
          clearTimeout(timeoutHandle);
          return;
        }
      }
    }

    clearTimeout(timeoutHandle);
    if (sawPrivateOrBlocked) {
      sendJson(res, 403, {
        error:
          'File Google Drive masih terkunci/privat. Ubah izin berbagi di Google Drive menjadi "Siapa saja yang memiliki link" (Pelihat).',
      });
    } else if (kind === 'video') {
      sendJson(res, 404, {
        error:
          'Video Google Drive tidak dapat diunduh. Pastikan tautan benar, berformat MP4/WebM, dan akses file diatur ke publik.',
      });
    } else {
      sendJson(res, 404, {
        error:
          'Audio Google Drive tidak dapat diunduh. Pastikan tautan benar, berformat MP3/OGG/WAV, dan akses file diatur ke publik.',
      });
    }
  } finally {
    clearTimeout(timeoutHandle);
    req.off('close', onClose);
  }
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
