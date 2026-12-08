/**
 * Safe URL validation and normalization for external Wattpad story links.
 * Strictly allows only https:// URLs (never javascript:, data:, or arbitrary schemes)
 * and recognizes official Wattpad domains (wattpad.com, m.wattpad.com, my.w.tt, w.tt).
 */

const WATTPAD_HOSTS = new Set([
  'wattpad.com',
  'www.wattpad.com',
  'm.wattpad.com',
  'my.w.tt',
  'w.tt',
]);

export interface NormalizedWattpadUrl {
  url: string;
  isValid: boolean;
  isWattpadDomain: boolean;
}

export function normalizeWattpadUrl(rawUrl: string | undefined | null): NormalizedWattpadUrl {
  const trimmed = (rawUrl ?? '').trim();
  if (!trimmed) {
    return { url: '', isValid: false, isWattpadDomain: false };
  }

  let candidate = trimmed;
  if (/^(?:www\.|m\.)?(?:wattpad\.com|my\.w\.tt|w\.tt)(?:\/|$)/i.test(candidate)) {
    candidate = `https://${candidate}`;
  } else if (/^http:\/\/(?:www\.|m\.)?(?:wattpad\.com|my\.w\.tt|w\.tt)(?:\/|$)/i.test(candidate)) {
    candidate = candidate.replace(/^http:\/\//i, 'https://');
  }

  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'https:') {
      return { url: '', isValid: false, isWattpadDomain: false };
    }
    const host = parsed.hostname.toLowerCase();
    if (!host || !host.includes('.')) {
      return { url: '', isValid: false, isWattpadDomain: false };
    }
    const cleanUrl = parsed.toString();
    if (cleanUrl.length > 600) {
      return { url: '', isValid: false, isWattpadDomain: false };
    }
    const isWattpadDomain =
      WATTPAD_HOSTS.has(host) || host.endsWith('.wattpad.com');

    return {
      url: cleanUrl,
      isValid: true,
      isWattpadDomain,
    };
  } catch {
    return { url: '', isValid: false, isWattpadDomain: false };
  }
}

export function getSafeWattpadUrl(rawUrl: string | undefined | null): string {
  const res = normalizeWattpadUrl(rawUrl);
  return res.isValid ? res.url : '';
}
