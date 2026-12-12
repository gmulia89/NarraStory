import type { PublishedNovelSummary } from '../services/novelCloudService';
import type { AppView } from '../types/vn';
import { resolvePlayableImageUrl } from './imageUrl';
import { extractYouTubeVideoId, getYouTubeThumbnailUrl } from './youtube';

const BRAND_NAME = 'Narrative Playground';
const DEFAULT_TITLE = 'Narrative Playground – Visual Novel Interaktif & Galeri Cerita';
const DEFAULT_DESCRIPTION =
  'Jelajahi dan mainkan visual novel interaktif dengan dialog bertahap, cabang pilihan cerita, efek suara, dan narasi voice over di Narrative Playground.';

function upsertMetaByName(name: string, content: string): void {
  let el = document.head.querySelector<HTMLMetaElement>(`meta[name="${name}"]`);
  if (!el) {
    el = document.createElement('meta');
    el.setAttribute('name', name);
    document.head.appendChild(el);
  }
  el.setAttribute('content', content);
}

function upsertMetaByProperty(property: string, content: string): void {
  let el = document.head.querySelector<HTMLMetaElement>(`meta[property="${property}"]`);
  if (!el) {
    el = document.createElement('meta');
    el.setAttribute('property', property);
    document.head.appendChild(el);
  }
  el.setAttribute('content', content);
}

function upsertCanonical(href: string): void {
  let el = document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]');
  if (!el) {
    el = document.createElement('link');
    el.setAttribute('rel', 'canonical');
    document.head.appendChild(el);
  }
  el.setAttribute('href', href);
}

function upsertJsonLd(payload: Record<string, unknown>): void {
  let el = document.head.querySelector<HTMLScriptElement>('script#seo-jsonld');
  if (!el) {
    el = document.createElement('script');
    el.id = 'seo-jsonld';
    el.type = 'application/ld+json';
    document.head.appendChild(el);
  }
  el.textContent = JSON.stringify(payload);
}

function toAbsoluteUrl(rawUrl: string, origin: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) return `${origin}/og-cover.jpg`;
  if (trimmed.startsWith('/')) return `${origin}${trimmed}`;
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return `${origin}/og-cover.jpg`;
}

function buildNovelMetaDescription(summary: PublishedNovelSummary): string {
  const subtitle = summary.subtitle?.trim() || '';
  const tail = `Karya ${summary.authorName || BRAND_NAME} (${summary.sceneCount} babak) di ${BRAND_NAME}.`;
  if (!subtitle) {
    return `Baca dan mainkan visual novel interaktif "${summary.title}" — ${tail}`.slice(0, 160);
  }
  const combined = `${subtitle} · ${tail}`;
  if (combined.length <= 160) return combined;
  if (subtitle.length >= 115) return `${subtitle.slice(0, 156).trimEnd()}...`;
  return `${combined.slice(0, 157).trimEnd()}...`;
}

export function syncClientSeoHead(options: {
  activeView: AppView;
  readerNovel: PublishedNovelSummary | null;
  sharedLoadError: string | null;
}): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;

  const origin = window.location.origin;

  if (options.activeView === 'play' && options.readerNovel) {
    const novel = options.readerNovel;
    const title = `${novel.title} | ${BRAND_NAME}`;
    const description = buildNovelMetaDescription(novel);
    const canonicalUrl = `${origin}/?novel=${encodeURIComponent(novel.id)}`;
    const robots =
      novel.status === 'published'
        ? 'index, follow, max-image-preview:large'
        : 'noindex, follow';

    const playableCover = novel.coverImageUrl
      ? resolvePlayableImageUrl(novel.coverImageUrl)
      : '';
    const ytId = extractYouTubeVideoId(novel.coverVideoUrl);
    const rawCover = playableCover || (ytId ? getYouTubeThumbnailUrl(ytId) : '');
    const imageUrl = toAbsoluteUrl(rawCover, origin);
    const imageAlt = `${novel.title} — Visual Novel oleh ${novel.authorName} di ${BRAND_NAME}`;

    const createdAtIso =
      novel.createdAt?.toDate?.()?.toISOString?.() || new Date().toISOString();
    const updatedAtIso =
      novel.updatedAt?.toDate?.()?.toISOString?.() || createdAtIso;

    document.title = title;
    upsertMetaByName('description', description);
    upsertMetaByName('robots', robots);
    upsertCanonical(canonicalUrl);
    upsertMetaByProperty('og:type', 'book');
    upsertMetaByProperty('og:url', canonicalUrl);
    upsertMetaByProperty('og:title', title);
    upsertMetaByProperty('og:description', description);
    upsertMetaByProperty('og:image', imageUrl);
    upsertMetaByProperty('og:image:alt', imageAlt);
    upsertMetaByName('twitter:title', title);
    upsertMetaByName('twitter:description', description);
    upsertMetaByName('twitter:image', imageUrl);
    upsertJsonLd({
      '@context': 'https://schema.org',
      '@type': 'Book',
      name: novel.title,
      headline: novel.title,
      description,
      url: canonicalUrl,
      image: imageUrl,
      genre: 'Interactive Visual Novel',
      bookFormat: 'https://schema.org/EBook',
      inLanguage: 'id',
      datePublished: createdAtIso,
      dateModified: updatedAtIso,
      author: {
        '@type': 'Person',
        name: novel.authorName || BRAND_NAME,
      },
      publisher: {
        '@type': 'Organization',
        name: BRAND_NAME,
        url: `${origin}/`,
      },
      isPartOf: {
        '@type': 'WebSite',
        name: BRAND_NAME,
        url: `${origin}/`,
      },
    });
    return;
  }

  const isStudioMode =
    options.activeView === 'script' ||
    options.activeView === 'characters' ||
    options.activeView === 'backgrounds' ||
    (options.activeView === 'play' && !options.readerNovel);

  const canonicalUrl = `${origin}/`;
  const imageUrl = `${origin}/og-cover.jpg`;
  const robots =
    options.sharedLoadError || isStudioMode
      ? 'noindex, follow'
      : 'index, follow, max-image-preview:large';

  const pageTitle = isStudioMode
    ? `Studio Kreator | ${BRAND_NAME}`
    : DEFAULT_TITLE;

  document.title = pageTitle;
  upsertMetaByName('description', DEFAULT_DESCRIPTION);
  upsertMetaByName('robots', robots);
  upsertCanonical(canonicalUrl);
  upsertMetaByProperty('og:type', 'website');
  upsertMetaByProperty('og:url', canonicalUrl);
  upsertMetaByProperty('og:title', DEFAULT_TITLE);
  upsertMetaByProperty('og:description', DEFAULT_DESCRIPTION);
  upsertMetaByProperty('og:image', imageUrl);
  upsertMetaByProperty('og:image:alt', `${BRAND_NAME} — Visual Novel Interaktif`);
  upsertMetaByName('twitter:title', DEFAULT_TITLE);
  upsertMetaByName('twitter:description', DEFAULT_DESCRIPTION);
  upsertMetaByName('twitter:image', imageUrl);
  upsertJsonLd({
    '@context': 'https://schema.org',
    '@type': 'WebApplication',
    name: BRAND_NAME,
    alternateName: 'Narra Story',
    url: canonicalUrl,
    image: imageUrl,
    applicationCategory: 'EntertainmentApplication',
    operatingSystem: 'All',
    inLanguage: 'id',
    description: DEFAULT_DESCRIPTION,
    offers: {
      '@type': 'Offer',
      price: '0',
      priceCurrency: 'IDR',
    },
  });
}
