/**
 * Strict YouTube URL validation and safe privacy-enhanced embed helpers.
 * Never passes raw user-supplied URLs directly into <iframe> src attributes;
 * only constructs official YouTube embed/thumbnail URLs from a strictly
 * validated 11-character video ID.
 */

const YOUTUBE_VIDEO_ID_REGEX = /^[a-zA-Z0-9_-]{11}$/;

const ALLOWED_YOUTUBE_HOSTS = new Set([
  'youtube.com',
  'www.youtube.com',
  'm.youtube.com',
  'music.youtube.com',
  'youtu.be',
  'www.youtu.be',
  'youtube-nocookie.com',
  'www.youtube-nocookie.com',
]);

function parsePossibleYouTubeUrl(rawUrl: string): URL | null {
  const trimmed = (rawUrl ?? '').trim();
  if (!trimmed) return null;

  const withScheme =
    /^(?:www\.|m\.|music\.)?(?:youtube\.com|youtu\.be|youtube-nocookie\.com)\//i.test(trimmed)
      ? `https://${trimmed}`
      : trimmed;

  try {
    const parsed = new URL(withScheme);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

/**
 * Extracts a validated 11-character YouTube video ID from common YouTube URL formats:
 * - https://www.youtube.com/watch?v={ID}
 * - https://youtu.be/{ID}
 * - https://www.youtube.com/embed/{ID}
 * - https://www.youtube-nocookie.com/embed/{ID}
 * - https://www.youtube.com/shorts/{ID}
 * - https://www.youtube.com/live/{ID}
 */
export function extractYouTubeVideoId(rawUrl: string | undefined | null): string | null {
  if (!rawUrl) return null;
  const parsed = parsePossibleYouTubeUrl(rawUrl);
  if (!parsed) return null;

  const host = parsed.hostname.toLowerCase();
  if (!ALLOWED_YOUTUBE_HOSTS.has(host)) return null;

  const segments = parsed.pathname.split('/').filter(Boolean);

  // Short link: https://youtu.be/{ID}
  if (host === 'youtu.be' || host === 'www.youtu.be') {
    const candidate = segments[0] ?? '';
    return YOUTUBE_VIDEO_ID_REGEX.test(candidate) ? candidate : null;
  }

  // Standard watch link: https://www.youtube.com/watch?v={ID}
  if (segments[0] === 'watch') {
    const vParam = parsed.searchParams.get('v')?.trim() ?? '';
    return YOUTUBE_VIDEO_ID_REGEX.test(vParam) ? vParam : null;
  }

  // Path-based formats: /embed/{ID}, /shorts/{ID}, /live/{ID}, /v/{ID}
  if (
    segments.length >= 2 &&
    (segments[0] === 'embed' ||
      segments[0] === 'shorts' ||
      segments[0] === 'live' ||
      segments[0] === 'v')
  ) {
    const candidate = segments[1] ?? '';
    return YOUTUBE_VIDEO_ID_REGEX.test(candidate) ? candidate : null;
  }

  return null;
}

export function getYouTubeCanonicalUrl(videoId: string): string {
  if (!YOUTUBE_VIDEO_ID_REGEX.test(videoId)) return '';
  return `https://www.youtube.com/watch?v=${videoId}`;
}

export function getYouTubeEmbedUrl(
  videoId: string,
  options?: { autoplay?: boolean },
): string {
  if (!YOUTUBE_VIDEO_ID_REGEX.test(videoId)) return '';
  const params = new URLSearchParams({
    rel: '0',
    modestbranding: '1',
  });
  if (options?.autoplay) {
    params.set('autoplay', '1');
  }
  return `https://www.youtube-nocookie.com/embed/${videoId}?${params.toString()}`;
}

export function getYouTubeThumbnailUrl(videoId: string): string {
  if (!YOUTUBE_VIDEO_ID_REGEX.test(videoId)) return '';
  return `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
}

export interface NormalizedYouTubeResult {
  videoId: string | null;
  canonicalUrl: string;
  embedUrl: string;
  thumbnailUrl: string;
  isValid: boolean;
}

export function normalizeYouTubeUrl(rawUrl: string | undefined | null): NormalizedYouTubeResult {
  const videoId = extractYouTubeVideoId(rawUrl);
  if (!videoId) {
    return {
      videoId: null,
      canonicalUrl: '',
      embedUrl: '',
      thumbnailUrl: '',
      isValid: false,
    };
  }
  return {
    videoId,
    canonicalUrl: getYouTubeCanonicalUrl(videoId),
    embedUrl: getYouTubeEmbedUrl(videoId),
    thumbnailUrl: getYouTubeThumbnailUrl(videoId),
    isValid: true,
  };
}
