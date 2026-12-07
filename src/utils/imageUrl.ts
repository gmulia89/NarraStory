/**
 * Utilities for normalizing external image URLs, including automatic conversion
 * of Google Drive sharing links into direct embeddable image URLs.
 */

const GDRIVE_FILE_ID_REGEX = /^[a-zA-Z0-9_-]{15,80}$/;
const GDRIVE_RESOURCE_KEY_REGEX = /^[a-zA-Z0-9_-]{4,80}$/;

function parsePossibleDriveUrl(rawUrl: string): URL | null {
  const trimmed = (rawUrl ?? '').trim();
  if (!trimmed) return null;

  const withScheme =
    /^(?:drive\.google\.com|docs\.google\.com|drive\.usercontent\.google\.com|lh3\.googleusercontent\.com)\//i.test(
      trimmed,
    )
      ? `https://${trimmed}`
      : trimmed;

  try {
    return new URL(withScheme);
  } catch {
    return null;
  }
}

/**
 * Extracts a Google Drive file ID from common Google Drive sharing URLs:
 * - https://drive.google.com/file/d/{ID}/view?usp=sharing
 * - https://drive.google.com/file/u/0/d/{ID}/view
 * - https://drive.google.com/open?id={ID}
 * - https://drive.google.com/uc?export=view&id={ID}
 * - https://drive.google.com/thumbnail?id={ID}&sz=w1600
 * - https://drive.usercontent.google.com/download?id={ID}
 * - https://docs.google.com/uc?id={ID}
 * - https://lh3.googleusercontent.com/d/{ID}
 */
export function extractGoogleDriveFileId(rawUrl: string): string | null {
  const parsed = parsePossibleDriveUrl(rawUrl);
  if (!parsed) return null;

  const host = parsed.hostname.toLowerCase();

  // Already a direct Google Drive CDN URL
  if (host === 'lh3.googleusercontent.com') {
    const match = parsed.pathname.match(/^\/d\/([a-zA-Z0-9_-]{15,80})(?:=.*)?$/);
    return match ? match[1] : null;
  }

  const isDriveHost =
    host === 'drive.google.com' ||
    host === 'docs.google.com' ||
    host === 'drive.usercontent.google.com';

  if (!isDriveHost) return null;

  // Path-based: /file/d/{ID}/... or /file/u/0/d/{ID}/...
  const pathMatch = parsed.pathname.match(/\/d\/([a-zA-Z0-9_-]{15,80})(?:\/|$)/);
  if (pathMatch && GDRIVE_FILE_ID_REGEX.test(pathMatch[1])) {
    return pathMatch[1];
  }

  // Query-based: ?id={ID}
  const queryId = parsed.searchParams.get('id')?.trim() ?? '';
  if (GDRIVE_FILE_ID_REGEX.test(queryId)) {
    return queryId;
  }

  return null;
}

export function extractGoogleDriveResourceKey(rawUrl: string): string | null {
  const parsed = parsePossibleDriveUrl(rawUrl);
  if (!parsed) return null;
  const key = parsed.searchParams.get('resourcekey')?.trim() ?? '';
  return GDRIVE_RESOURCE_KEY_REGEX.test(key) ? key : null;
}

export interface NormalizedImageUrlResult {
  url: string;
  convertedFromGDrive: boolean;
  isGoogleDrive: boolean;
  gdriveFileId: string | null;
}

/**
 * Automatically converts Google Drive share links to direct `lh3.googleusercontent.com/d/{ID}`
 * image URLs so images render directly in <img> tags without external converter websites.
 */
export function normalizeImageUrl(rawUrl: string): NormalizedImageUrlResult {
  const trimmed = (rawUrl ?? '').trim();
  if (!trimmed) {
    return {
      url: '',
      convertedFromGDrive: false,
      isGoogleDrive: false,
      gdriveFileId: null,
    };
  }

  const fileId = extractGoogleDriveFileId(trimmed);
  if (!fileId) {
    return {
      url: trimmed,
      convertedFromGDrive: false,
      isGoogleDrive: false,
      gdriveFileId: null,
    };
  }

  const directUrl = `https://lh3.googleusercontent.com/d/${fileId}`;
  const alreadyDirect =
    trimmed.startsWith('https://lh3.googleusercontent.com/d/') && trimmed.includes(fileId);

  return {
    url: alreadyDirect ? trimmed : directUrl,
    convertedFromGDrive: !alreadyDirect,
    isGoogleDrive: true,
    gdriveFileId: fileId,
  };
}

/**
 * Lightweight helper for rendering image URLs (converts raw Google Drive links on the fly).
 */
export function resolvePlayableImageUrl(rawUrl: string | undefined | null): string {
  if (!rawUrl) return '';
  return normalizeImageUrl(rawUrl).url;
}

/**
 * Fallback Google Drive thumbnail endpoint if direct lh3 fails to load in a specific browser.
 */
export function getGoogleDriveFallbackUrl(rawUrl: string | undefined | null): string | null {
  if (!rawUrl) return null;
  const fileId = extractGoogleDriveFileId(rawUrl);
  if (!fileId) return null;
  if (rawUrl.includes('drive.google.com/thumbnail')) return null;
  return `https://drive.google.com/thumbnail?id=${fileId}&sz=w1600`;
}

export interface NormalizedAudioUrlResult {
  url: string;
  convertedFromGDrive: boolean;
  isGoogleDrive: boolean;
  gdriveFileId: string | null;
}

/**
 * Automatically converts Google Drive share links into a canonical direct audio URL
 * (`https://docs.google.com/uc?export=download&id={ID}`), preserving `resourcekey` if present.
 */
export function normalizeAudioUrl(rawUrl: string): NormalizedAudioUrlResult {
  const trimmed = (rawUrl ?? '').trim();
  if (!trimmed) {
    return {
      url: '',
      convertedFromGDrive: false,
      isGoogleDrive: false,
      gdriveFileId: null,
    };
  }

  const fileId = extractGoogleDriveFileId(trimmed);
  if (!fileId) {
    return {
      url: trimmed,
      convertedFromGDrive: false,
      isGoogleDrive: false,
      gdriveFileId: null,
    };
  }

  const resourceKey = extractGoogleDriveResourceKey(trimmed);
  const rkSuffix = resourceKey ? `&resourcekey=${encodeURIComponent(resourceKey)}` : '';
  const canonicalUrl = `https://docs.google.com/uc?export=download&id=${fileId}${rkSuffix}`;
  const alreadyCanonical = trimmed === canonicalUrl;

  return {
    url: canonicalUrl,
    convertedFromGDrive: !alreadyCanonical,
    isGoogleDrive: true,
    gdriveFileId: fileId,
  };
}

/**
 * Builds an ordered list of playable audio URLs.
 * For Google Drive files, tries the same-origin `/api/gdrive-audio?id=...` stream proxy first
 * (which handles large-file confirmation tokens, Range requests, and bypasses browser CORB/403),
 * then falls back through direct Google Drive audio endpoints.
 */
export function getAudioPlaybackCandidates(rawUrl: string | undefined | null): string[] {
  const trimmed = (rawUrl ?? '').trim();
  if (!trimmed) return [];

  const fileId = extractGoogleDriveFileId(trimmed);
  if (fileId) {
    const resourceKey = extractGoogleDriveResourceKey(trimmed);
    const rkSuffix = resourceKey ? `&resourcekey=${encodeURIComponent(resourceKey)}` : '';
    return [
      `/api/gdrive-audio?id=${encodeURIComponent(fileId)}${rkSuffix}`,
      `https://drive.usercontent.google.com/download?id=${fileId}&export=download&confirm=t${rkSuffix}`,
      `https://docs.google.com/uc?export=open&id=${fileId}${rkSuffix}`,
      `https://docs.google.com/uc?export=download&id=${fileId}${rkSuffix}`,
    ];
  }

  if (trimmed.startsWith('https://') || trimmed.startsWith('/')) {
    return [trimmed];
  }

  return [];
}

/**
 * Probes the same-origin audio proxy after playback failure to surface an accurate Indonesian error
 * (e.g. Google Drive private file vs invalid link vs unsupported audio format).
 */
export async function diagnoseAudioFailure(rawUrl: string): Promise<string> {
  const fileId = extractGoogleDriveFileId(rawUrl);
  if (!fileId) {
    return 'Audio gagal diputar. Pastikan tautan mengarah langsung ke file audio (MP3/OGG/WAV) yang dapat diakses publik.';
  }

  const resourceKey = extractGoogleDriveResourceKey(rawUrl);
  const rkSuffix = resourceKey ? `&resourcekey=${encodeURIComponent(resourceKey)}` : '';
  const probeUrl = `/api/gdrive-audio?id=${encodeURIComponent(fileId)}${rkSuffix}`;

  try {
    const resp = await fetch(probeUrl, {
      method: 'GET',
      headers: { Range: 'bytes=0-1' },
      cache: 'no-store',
    });
    const contentType = (resp.headers.get('content-type') || '').toLowerCase();
    if (contentType.includes('application/json')) {
      const data = (await resp.json()) as { error?: string };
      if (typeof data.error === 'string' && data.error.trim()) {
        return data.error.trim();
      }
    }
    if (resp.status === 403) {
      return 'File Google Drive masih terkunci/privat. Ubah izin berbagi menjadi "Siapa saja yang memiliki link" (Pelihat).';
    }
  } catch {
    // Fallback to generic diagnostic below
  }

  return 'Audio Google Drive gagal diputar. Pastikan akses file diatur ke "Siapa saja yang memiliki link" dan format file adalah MP3/OGG/WAV.';
}

export type NormalizedVideoUrlResult = NormalizedAudioUrlResult;

/**
 * Automatically converts Google Drive share links into a canonical direct video URL
 * (`https://docs.google.com/uc?export=download&id={ID}`), preserving `resourcekey` if present.
 */
export function normalizeVideoUrl(rawUrl: string): NormalizedVideoUrlResult {
  return normalizeAudioUrl(rawUrl);
}

/**
 * Builds an ordered list of playable HTML5 video URLs.
 * For Google Drive videos, uses the same-origin `/api/gdrive-video?id=...` Range-capable proxy first
 * (handling large-file confirmation tokens and MIME headers cleanly), then falls back to direct Drive URLs.
 */
export function getVideoPlaybackCandidates(rawUrl: string | undefined | null): string[] {
  const trimmed = (rawUrl ?? '').trim();
  if (!trimmed) return [];

  const fileId = extractGoogleDriveFileId(trimmed);
  if (fileId) {
    const resourceKey = extractGoogleDriveResourceKey(trimmed);
    const rkSuffix = resourceKey ? `&resourcekey=${encodeURIComponent(resourceKey)}` : '';
    return [
      `/api/gdrive-video?id=${encodeURIComponent(fileId)}${rkSuffix}`,
      `https://drive.usercontent.google.com/download?id=${fileId}&export=download&confirm=t${rkSuffix}`,
      `https://docs.google.com/uc?export=download&id=${fileId}${rkSuffix}`,
    ];
  }

  if (trimmed.startsWith('https://') || trimmed.startsWith('/')) {
    return [trimmed];
  }

  return [];
}

/**
 * Probes the same-origin video proxy after playback failure to return an accurate Indonesian message.
 */
export async function diagnoseVideoFailure(rawUrl: string): Promise<string> {
  const fileId = extractGoogleDriveFileId(rawUrl);
  if (!fileId) {
    return 'Video gagal diputar. Pastikan tautan mengarah langsung ke file video MP4/WebM yang dapat diakses publik.';
  }

  const resourceKey = extractGoogleDriveResourceKey(rawUrl);
  const rkSuffix = resourceKey ? `&resourcekey=${encodeURIComponent(resourceKey)}` : '';
  const probeUrl = `/api/gdrive-video?id=${encodeURIComponent(fileId)}${rkSuffix}`;

  try {
    const resp = await fetch(probeUrl, {
      method: 'GET',
      headers: { Range: 'bytes=0-1' },
      cache: 'no-store',
    });
    const contentType = (resp.headers.get('content-type') || '').toLowerCase();
    if (contentType.includes('application/json')) {
      const data = (await resp.json()) as { error?: string };
      if (typeof data.error === 'string' && data.error.trim()) {
        return data.error.trim();
      }
    }
    if (resp.status === 403) {
      return 'File video Google Drive masih terkunci/privat. Ubah izin berbagi menjadi "Siapa saja yang memiliki link" (Pelihat).';
    }
  } catch {
    // Fallback below
  }

  return 'Video Google Drive gagal diputar. Pastikan akses file diatur ke "Siapa saja yang memiliki link" dan format file adalah MP4/WebM.';
}
