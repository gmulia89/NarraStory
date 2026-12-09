import type { IncomingMessage, ServerResponse } from 'node:http';

const GDRIVE_ID_REGEX = /^[a-zA-Z0-9_-]{15,80}$/;
const RESOURCE_KEY_REGEX = /^[a-zA-Z0-9_-]{4,80}$/;
const TOKEN_REGEX = /^[a-zA-Z0-9_.:-]{1,200}$/;

const MAX_ASSET_BYTES = 25 * 1024 * 1024; // 25 MB safety cap
const BROWSER_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

function sendJson(res: ServerResponse, statusCode: number, body: Record<string, string>) {
  if (res.headersSent) return;
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(body));
}

function isAllowedExternalHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  return (
    host === 'raw.githubusercontent.com' ||
    host === 'github.com' ||
    host === 'www.github.com' ||
    host === 'drive.google.com' ||
    host === 'docs.google.com' ||
    host === 'drive.usercontent.google.com' ||
    host === 'lh3.googleusercontent.com' ||
    host.endsWith('.googleusercontent.com')
  );
}

function isTrustedRedirectUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    return (
      isAllowedExternalHost(host) ||
      host.endsWith('.githubusercontent.com') ||
      host.endsWith('.google.com')
    );
  } catch {
    return false;
  }
}

function convertGitHubBlobToRaw(parsed: URL): string {
  const host = parsed.hostname.toLowerCase();
  if (host === 'github.com' || host === 'www.github.com') {
    const match = parsed.pathname.match(/^\/([^/]+)\/([^/]+)\/(?:blob|raw)\/(.+)$/);
    if (match) {
      return `https://raw.githubusercontent.com/${match[1]}/${match[2]}/${match[3]}`;
    }
  }
  return parsed.toString();
}

function extractDriveInfo(parsed: URL): { fileId: string; resourceKey?: string } | null {
  const host = parsed.hostname.toLowerCase();
  let fileId: string | null = null;

  if (host === 'lh3.googleusercontent.com') {
    const match = parsed.pathname.match(/^\/d\/([a-zA-Z0-9_-]{15,80})(?:=.*)?$/);
    fileId = match?.[1] ?? null;
  } else if (
    host === 'drive.google.com' ||
    host === 'docs.google.com' ||
    host === 'drive.usercontent.google.com'
  ) {
    const pathMatch = parsed.pathname.match(/\/d\/([a-zA-Z0-9_-]{15,80})(?:\/|$)/);
    if (pathMatch?.[1] && GDRIVE_ID_REGEX.test(pathMatch[1])) {
      fileId = pathMatch[1];
    } else {
      const qId = parsed.searchParams.get('id')?.trim() ?? '';
      if (GDRIVE_ID_REGEX.test(qId)) {
        fileId = qId;
      }
    }
  }

  if (!fileId) return null;
  const rk = parsed.searchParams.get('resourcekey')?.trim() ?? '';
  return {
    fileId,
    resourceKey: rk && RESOURCE_KEY_REGEX.test(rk) ? rk : undefined,
  };
}

function looksLikeHtml(buf: Buffer): boolean {
  const head = buf.subarray(0, 256).toString('utf-8').trimStart().toLowerCase();
  return (
    head.startsWith('<!doctype html') ||
    head.startsWith('<html') ||
    head.startsWith('<head') ||
    head.startsWith('<body') ||
    head.includes('accounts.google.com/servicelogin') ||
    head.includes('download-form')
  );
}

function sniffMimeType(buf: Buffer, headerType: string, kind: 'image' | 'audio'): string {
  if (buf.length >= 12) {
    // PNG
    if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
      return 'image/png';
    }
    // JPEG
    if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
      return 'image/jpeg';
    }
    // GIF
    if (buf.subarray(0, 4).toString('ascii') === 'GIF8') {
      return 'image/gif';
    }
    // WEBP
    if (
      buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buf.subarray(8, 12).toString('ascii') === 'WEBP'
    ) {
      return 'image/webp';
    }
    // WAV
    if (
      buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buf.subarray(8, 12).toString('ascii') === 'WAVE'
    ) {
      return 'audio/wav';
    }
    // OGG
    if (buf.subarray(0, 4).toString('ascii') === 'OggS') {
      return 'audio/ogg';
    }
    // MP3
    if (
      buf.subarray(0, 3).toString('ascii') === 'ID3' ||
      (buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0)
    ) {
      return 'audio/mpeg';
    }
    // MP4/M4A
    if (buf.subarray(4, 8).toString('ascii') === 'ftyp') {
      return kind === 'audio' ? 'audio/mp4' : 'image/avif';
    }
  }

  const cleaned = headerType.split(';')[0]?.trim().toLowerCase() ?? '';
  if (cleaned.startsWith('image/') || cleaned.startsWith('audio/')) {
    return cleaned;
  }
  return kind === 'image' ? 'image/png' : 'audio/mpeg';
}

function extractFilenameFromDisposition(disposition: string | null): string | null {
  if (!disposition) return null;
  const utf8Match = disposition.match(/filename\*\s*=\s*UTF-8''([^;\r\n]+)/i);
  if (utf8Match?.[1]) {
    try {
      return decodeURIComponent(utf8Match[1].trim());
    } catch {
      return utf8Match[1].trim();
    }
  }
  const basicMatch = disposition.match(/filename\s*=\s*"?([^";\r\n]+)"?/i);
  return basicMatch?.[1]?.trim() ?? null;
}

function extractDriveConfirmParams(html: string): {
  confirm?: string;
  uuid?: string;
  at?: string;
} | null {
  const uuid =
    html.match(/name=["']uuid["'][^>]*value=["']([^"']+)["']/i)?.[1]?.trim() ??
    html.match(/[?&;]uuid=([a-zA-Z0-9_.:-]+)/i)?.[1]?.trim();
  const confirm =
    html.match(/name=["']confirm["'][^>]*value=["']([^"']+)["']/i)?.[1]?.trim() ??
    html.match(/[?&;]confirm=([a-zA-Z0-9_.:-]+)/i)?.[1]?.trim();
  const at = html.match(/name=["']at["'][^>]*value=["']([^"']+)["']/i)?.[1]?.trim();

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

async function readBoundedBuffer(resp: Response, maxBytes: number): Promise<Buffer> {
  if (!resp.body) return Buffer.alloc(0);
  const reader = resp.body.getReader();
  const chunks: Buffer[] = [];
  let total = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value || value.byteLength === 0) continue;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => {});
      throw new Error('TOO_LARGE');
    }
    chunks.push(Buffer.from(value));
  }

  return Buffer.concat(chunks, total);
}

export async function handleFetchExternalAssetRequest(
  req: IncomingMessage,
  res: ServerResponse,
): Promise<void> {
  if (req.method !== 'GET') {
    sendJson(res, 405, { error: 'Method not allowed' });
    return;
  }

  const parsedReq = new URL(req.url || '/', 'http://localhost');
  const rawTarget = (parsedReq.searchParams.get('url') ?? '').trim();
  const rawKind = (parsedReq.searchParams.get('kind') ?? '').trim().toLowerCase();
  const kind: 'image' | 'audio' = rawKind === 'audio' ? 'audio' : 'image';

  if (!rawTarget) {
    sendJson(res, 400, { error: 'Parameter url wajib diisi.' });
    return;
  }

  let parsedTarget: URL;
  try {
    parsedTarget = new URL(rawTarget);
  } catch {
    sendJson(res, 400, { error: 'Format tautan aset tidak valid.' });
    return;
  }

  if (parsedTarget.protocol !== 'https:' || !isAllowedExternalHost(parsedTarget.hostname)) {
    sendJson(res, 403, {
      error: 'Hanya tautan publik dari GitHub dan Google Drive yang didukung untuk sinkronisasi.',
    });
    return;
  }

  const driveInfo = extractDriveInfo(parsedTarget);
  const candidateUrls: string[] = [];

  if (driveInfo) {
    const makeDriveUrl = (base: string, params: Record<string, string>) => {
      const sp = new URLSearchParams(params);
      if (driveInfo.resourceKey) sp.set('resourcekey', driveInfo.resourceKey);
      return `${base}?${sp.toString()}`;
    };
    if (kind === 'image') {
      candidateUrls.push(`https://lh3.googleusercontent.com/d/${driveInfo.fileId}`);
    }
    candidateUrls.push(
      makeDriveUrl('https://drive.usercontent.google.com/download', {
        id: driveInfo.fileId,
        export: 'download',
        authuser: '0',
        confirm: 't',
      }),
      makeDriveUrl('https://drive.google.com/uc', {
        export: 'download',
        id: driveInfo.fileId,
        confirm: 't',
      }),
    );
  } else {
    candidateUrls.push(convertGitHubBlobToRaw(parsedTarget));
  }

  const abortController = new AbortController();
  const timeout = setTimeout(() => abortController.abort(), 35_000);

  try {
    let sawPrivate = false;

    for (const url of candidateUrls) {
      try {
        const resp = await fetch(url, {
          method: 'GET',
          headers: { 'User-Agent': BROWSER_USER_AGENT },
          redirect: 'follow',
          signal: abortController.signal,
        });

        if (resp.url && !isTrustedRedirectUrl(resp.url)) {
          void resp.body?.cancel().catch(() => {});
          continue;
        }

        if (resp.status === 401 || resp.status === 403) {
          sawPrivate = true;
          void resp.body?.cancel().catch(() => {});
          continue;
        }

        if (!resp.ok) {
          void resp.body?.cancel().catch(() => {});
          continue;
        }

        const ctype = (resp.headers.get('content-type') || '').toLowerCase();
        if (ctype.includes('text/html') && driveInfo) {
          const cookie = extractCookieHeader(resp.headers);
          const htmlBuf = await readBoundedBuffer(resp, 131_072);
          const html = htmlBuf.toString('utf-8');
          const lower = html.toLowerCase();
          if (
            lower.includes('servicelogin') ||
            lower.includes('you need access') ||
            lower.includes('request access') ||
            lower.includes('minta akses')
          ) {
            sawPrivate = true;
            continue;
          }

          const confirmParams = extractDriveConfirmParams(html);
          if (confirmParams) {
            const sp = new URLSearchParams({
              id: driveInfo.fileId,
              export: 'download',
              authuser: '0',
              confirm: confirmParams.confirm ?? 't',
            });
            if (confirmParams.uuid) sp.set('uuid', confirmParams.uuid);
            if (confirmParams.at) sp.set('at', confirmParams.at);
            if (driveInfo.resourceKey) sp.set('resourcekey', driveInfo.resourceKey);

            const confirmed = await fetch(
              `https://drive.usercontent.google.com/download?${sp.toString()}`,
              {
                method: 'GET',
                headers: {
                  'User-Agent': BROWSER_USER_AGENT,
                  ...(cookie ? { Cookie: cookie } : {}),
                },
                redirect: 'follow',
                signal: abortController.signal,
              },
            );

            if (confirmed.ok && (!confirmed.url || isTrustedRedirectUrl(confirmed.url))) {
              const buf = await readBoundedBuffer(confirmed, MAX_ASSET_BYTES);
              if (buf.length > 0 && !looksLikeHtml(buf)) {
                const mime = sniffMimeType(
                  buf,
                  confirmed.headers.get('content-type') || '',
                  kind,
                );
                const fname = extractFilenameFromDisposition(
                  confirmed.headers.get('content-disposition'),
                );
                res.statusCode = 200;
                res.setHeader('Content-Type', mime);
                res.setHeader('Content-Length', String(buf.length));
                res.setHeader('Cache-Control', 'no-store');
                res.setHeader('X-Content-Type-Options', 'nosniff');
                if (fname) res.setHeader('X-Asset-Filename', encodeURIComponent(fname));
                res.end(buf);
                return;
              }
            }
          }
          continue;
        }

        const buf = await readBoundedBuffer(resp, MAX_ASSET_BYTES);
        if (buf.length === 0 || looksLikeHtml(buf)) {
          continue;
        }

        const mime = sniffMimeType(buf, ctype, kind);
        const fname = extractFilenameFromDisposition(resp.headers.get('content-disposition'));

        res.statusCode = 200;
        res.setHeader('Content-Type', mime);
        res.setHeader('Content-Length', String(buf.length));
        res.setHeader('Cache-Control', 'no-store');
        res.setHeader('X-Content-Type-Options', 'nosniff');
        if (fname) res.setHeader('X-Asset-Filename', encodeURIComponent(fname));
        res.end(buf);
        return;
      } catch (err) {
        if (err instanceof Error && err.message === 'TOO_LARGE') {
          sendJson(res, 413, {
            error: 'Ukuran file sumber melebihi batas maksimal sinkronisasi (25 MB).',
          });
          return;
        }
      }
    }

    if (sawPrivate) {
      sendJson(res, 403, {
        error:
          'File sumber masih terkunci/privat. Pastikan file lama diatur ke "Siapa saja yang memiliki link" agar bisa disalin.',
      });
      return;
    }

    sendJson(res, 404, {
      error: 'File sumber tidak ditemukan atau tidak dapat diunduh dari tautan lama.',
    });
  } finally {
    clearTimeout(timeout);
  }
}

export default async function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
  await handleFetchExternalAssetRequest(req, res);
}
