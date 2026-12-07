/**
 * Utilities for normalizing external image URLs, including automatic conversion
 * of Google Drive sharing links into direct embeddable image URLs.
 */

const GDRIVE_FILE_ID_REGEX = /^[a-zA-Z0-9_-]{15,80}$/;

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
  const trimmed = (rawUrl ?? '').trim();
  if (!trimmed) return null;

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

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
 * (`https://docs.google.com/uc?export=download&id={ID}`).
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

  const canonicalUrl = `https://docs.google.com/uc?export=download&id=${fileId}`;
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
 * For Google Drive files, tries the same-origin `/api/gdrive-audio/:id` stream proxy first
 * (which supports Range requests and bypasses browser CORB/403 blocks), then falls back
 * through direct Google Drive audio endpoints for static deployments.
 */
export function getAudioPlaybackCandidates(rawUrl: string | undefined | null): string[] {
  const trimmed = (rawUrl ?? '').trim();
  if (!trimmed) return [];

  const fileId = extractGoogleDriveFileId(trimmed);
  if (fileId) {
    return [
      `/api/gdrive-audio/${encodeURIComponent(fileId)}`,
      `https://docs.google.com/uc?export=open&id=${fileId}`,
      `https://docs.google.com/uc?export=download&id=${fileId}`,
      `https://drive.usercontent.google.com/download?id=${fileId}&export=download&confirm=t`,
    ];
  }

  if (trimmed.startsWith('https://') || trimmed.startsWith('/')) {
    return [trimmed];
  }

  return [];
}
