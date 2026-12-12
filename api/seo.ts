import fs from 'node:fs';
import path from 'node:path';
import type { IncomingMessage, ServerResponse } from 'node:http';

export const SITE_NAME = 'Narrative Playground';
export const DEFAULT_SEO_TITLE = 'Narrative Playground – Visual Novel Interaktif & Galeri Cerita';
export const DEFAULT_SEO_DESCRIPTION =
  'Jelajahi dan mainkan visual novel interaktif dengan dialog bertahap, cabang pilihan cerita, efek suara, dan narasi voice over di Narrative Playground.';

const VALID_NOVEL_ID_REGEX = /^[a-zA-Z0-9_-]{1,128}$/;

interface FirebaseSeoConfig {
  projectId: string;
  firestoreDatabaseId: string;
  apiKey?: string;
}

interface FirestoreFieldValue {
  stringValue?: string;
  integerValue?: string;
  timestampValue?: string;
}

interface FirestoreDocument {
  name?: string;
  createTime?: string;
  updateTime?: string;
  fields?: Record<string, FirestoreFieldValue | undefined>;
}

export interface SeoNovelSummary {
  id: string;
  title: string;
  subtitle: string;
  authorName: string;
  status: string;
  coverImageUrl: string;
  coverVideoUrl: string;
  sceneCount: number;
  characterCount: number;
  createdAtIso: string;
  updatedAtIso: string;
}

let cachedFirebaseConfig: FirebaseSeoConfig | null = null;

function getFirebaseSeoConfig(): FirebaseSeoConfig | null {
  if (cachedFirebaseConfig) return cachedFirebaseConfig;

  const candidates = [
    path.resolve(process.cwd(), 'firebase-applet-config.json'),
    path.resolve(new URL('..', import.meta.url).pathname, 'firebase-applet-config.json'),
  ];

  for (const candidate of candidates) {
    try {
      if (!fs.existsSync(candidate)) continue;
      const parsed = JSON.parse(fs.readFileSync(candidate, 'utf-8')) as Partial<FirebaseSeoConfig>;
      if (parsed.projectId && parsed.firestoreDatabaseId) {
        cachedFirebaseConfig = {
          projectId: parsed.projectId,
          firestoreDatabaseId: parsed.firestoreDatabaseId,
          apiKey: parsed.apiKey,
        };
        return cachedFirebaseConfig;
      }
    } catch {
      // Try next candidate
    }
  }
  return null;
}

function readHeaderFirst(value: string | string[] | undefined): string {
  if (typeof value === 'string') return value.split(',')[0]?.trim() ?? '';
  if (Array.isArray(value) && value.length > 0) return value[0]?.split(',')[0]?.trim() ?? '';
  return '';
}

export function resolveRequestOrigin(req: IncomingMessage): string {
  const forwardedHost = readHeaderFirst(req.headers['x-forwarded-host']);
  const rawHost = (forwardedHost || readHeaderFirst(req.headers.host)).replace(
    /[^a-zA-Z0-9.:-]/g,
    '',
  );
  const forwardedProto = readHeaderFirst(req.headers['x-forwarded-proto']).toLowerCase();

  const isLocalHost =
    !rawHost ||
    rawHost.startsWith('localhost') ||
    rawHost.startsWith('127.0.0.1') ||
    rawHost.startsWith('0.0.0.0');

  if (rawHost && !rawHost.startsWith('0.0.0.0')) {
    const proto =
      forwardedProto === 'http' || forwardedProto === 'https'
        ? forwardedProto
        : isLocalHost
          ? 'http'
          : 'https';
    return `${proto}://${rawHost}`;
  }

  const appUrl = process.env.APP_URL?.trim().replace(/\/+$/, '');
  if (appUrl && /^https?:\/\//i.test(appUrl)) {
    return appUrl;
  }

  const vercelUrl = process.env.VERCEL_PROJECT_PRODUCTION_URL?.trim();
  if (vercelUrl) {
    return `https://${vercelUrl.replace(/^https?:\/\//i, '').replace(/\/+$/, '')}`;
  }

  return 'http://localhost:3000';
}

function escapeHtmlAttr(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function extractYouTubeId(rawUrl: string): string | null {
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  if (/^[a-zA-Z0-9_-]{11}$/.test(trimmed)) return trimmed;
  try {
    const parsed = new URL(trimmed);
    const host = parsed.hostname.toLowerCase();
    if (host === 'youtu.be' || host.endsWith('.youtu.be')) {
      const seg = parsed.pathname.split('/').filter(Boolean)[0] ?? '';
      return /^[a-zA-Z0-9_-]{11}$/.test(seg) ? seg : null;
    }
    if (host.includes('youtube.com') || host.includes('youtube-nocookie.com')) {
      const v = parsed.searchParams.get('v')?.trim() ?? '';
      if (/^[a-zA-Z0-9_-]{11}$/.test(v)) return v;
      const parts = parsed.pathname.split('/').filter(Boolean);
      const markerIdx = parts.findIndex((p) => p === 'embed' || p === 'shorts' || p === 'live');
      const id = markerIdx >= 0 ? parts[markerIdx + 1] ?? '' : '';
      return /^[a-zA-Z0-9_-]{11}$/.test(id) ? id : null;
    }
  } catch {
    return null;
  }
  return null;
}

function extractDriveId(rawUrl: string): string | null {
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    const host = parsed.hostname.toLowerCase();
    if (host === 'lh3.googleusercontent.com') {
      const match = parsed.pathname.match(/^\/d\/([a-zA-Z0-9_-]{15,80})(?:=.*)?$/);
      return match?.[1] ?? null;
    }
    if (
      host === 'drive.google.com' ||
      host === 'docs.google.com' ||
      host === 'drive.usercontent.google.com'
    ) {
      const pathMatch = parsed.pathname.match(/\/d\/([a-zA-Z0-9_-]{15,80})(?:\/|$)/);
      if (pathMatch?.[1]) return pathMatch[1];
      const qId = parsed.searchParams.get('id')?.trim() ?? '';
      if (/^[a-zA-Z0-9_-]{15,80}$/.test(qId)) return qId;
    }
  } catch {
    return null;
  }
  return null;
}

export function resolveSeoImageUrl(
  coverImageUrl: string,
  coverVideoUrl: string,
  origin: string,
): string {
  const raw = coverImageUrl.trim();
  if (raw) {
    if (raw.startsWith('/')) {
      return `${origin}${raw}`;
    }
    const driveId = extractDriveId(raw);
    if (driveId) {
      return `https://lh3.googleusercontent.com/d/${driveId}`;
    }
    if (/^https?:\/\//i.test(raw)) {
      return raw;
    }
  }

  const ytId = extractYouTubeId(coverVideoUrl);
  if (ytId) {
    return `https://img.youtube.com/vi/${ytId}/hqdefault.jpg`;
  }

  return `${origin}/og-cover.jpg`;
}

function parseFirestoreDoc(doc: FirestoreDocument): SeoNovelSummary | null {
  const fields = doc.fields;
  if (!fields) return null;

  const docNameTail = doc.name?.split('/').pop() ?? '';
  const id = fields.id?.stringValue?.trim() || docNameTail;
  if (!VALID_NOVEL_ID_REGEX.test(id)) return null;

  const title = fields.title?.stringValue?.trim() || '';
  if (!title) return null;

  const updatedAtIso =
    fields.updatedAt?.timestampValue || doc.updateTime || new Date().toISOString();
  const createdAtIso =
    fields.createdAt?.timestampValue || doc.createTime || updatedAtIso;

  return {
    id,
    title,
    subtitle: fields.subtitle?.stringValue?.trim() || '',
    authorName: fields.authorName?.stringValue?.trim() || SITE_NAME,
    status: fields.status?.stringValue?.trim() || '',
    coverImageUrl: fields.coverImageUrl?.stringValue?.trim() || '',
    coverVideoUrl: fields.coverVideoUrl?.stringValue?.trim() || '',
    sceneCount: Number.parseInt(fields.sceneCount?.integerValue ?? '1', 10) || 1,
    characterCount: Number.parseInt(fields.characterCount?.integerValue ?? '0', 10) || 0,
    createdAtIso,
    updatedAtIso,
  };
}

export async function fetchPublicNovelsForSeo(): Promise<SeoNovelSummary[]> {
  const cfg = getFirebaseSeoConfig();
  if (!cfg) return [];

  const endpoint = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    cfg.projectId,
  )}/databases/${encodeURIComponent(cfg.firestoreDatabaseId)}/documents:runQuery`;

  try {
    const resp = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(cfg.apiKey ? { 'x-goog-api-key': cfg.apiKey } : {}),
      },
      body: JSON.stringify({
        structuredQuery: {
          from: [{ collectionId: 'novels' }],
          where: {
            fieldFilter: {
              field: { fieldPath: 'status' },
              op: 'EQUAL',
              value: { stringValue: 'published' },
            },
          },
          limit: 100,
        },
      }),
      signal: AbortSignal.timeout(3500),
    });

    if (!resp.ok) return [];
    const payload = (await resp.json()) as Array<{ document?: FirestoreDocument }>;
    if (!Array.isArray(payload)) return [];

    const parsed = payload
      .map((row) => (row?.document ? parseFirestoreDoc(row.document) : null))
      .filter((item): item is SeoNovelSummary => Boolean(item && item.status === 'published'));

    parsed.sort((a, b) => {
      const ta = Date.parse(a.updatedAtIso) || 0;
      const tb = Date.parse(b.updatedAtIso) || 0;
      return tb - ta;
    });

    return parsed;
  } catch {
    return [];
  }
}

export async function fetchNovelSeoSummaryById(
  novelId: string,
): Promise<SeoNovelSummary | null> {
  if (!VALID_NOVEL_ID_REGEX.test(novelId)) return null;
  const cfg = getFirebaseSeoConfig();
  if (!cfg) return null;

  const endpoint = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    cfg.projectId,
  )}/databases/${encodeURIComponent(cfg.firestoreDatabaseId)}/documents/novels/${encodeURIComponent(
    novelId,
  )}`;

  try {
    const resp = await fetch(endpoint, {
      method: 'GET',
      headers: cfg.apiKey ? { 'x-goog-api-key': cfg.apiKey } : undefined,
      signal: AbortSignal.timeout(2500),
    });

    if (!resp.ok) return null;
    const doc = (await resp.json()) as FirestoreDocument;
    const parsed = parseFirestoreDoc(doc);
    if (!parsed || (parsed.status !== 'published' && parsed.status !== 'unlisted')) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function replaceTagOrMeta(
  html: string,
  pattern: RegExp,
  replacement: string,
): string {
  if (pattern.test(html)) {
    return html.replace(pattern, replacement);
  }
  return html.replace('</head>', `    ${replacement}\n  </head>`);
}

function buildNovelDescription(novel: SeoNovelSummary): string {
  const baseSubtitle = novel.subtitle.trim();
  const suffix = `Baca dan mainkan visual novel interaktif "${novel.title}" karya ${novel.authorName} (${novel.sceneCount} babak) di ${SITE_NAME}.`;
  if (!baseSubtitle) {
    return suffix.slice(0, 160);
  }
  const combined = `${baseSubtitle} · Karya ${novel.authorName} (${novel.sceneCount} babak) di ${SITE_NAME}.`;
  if (combined.length <= 160) return combined;
  if (baseSubtitle.length >= 115) return `${baseSubtitle.slice(0, 156).trimEnd()}...`;
  return combined.slice(0, 157).trimEnd() + '...';
}

export async function injectSeoMetadataIntoHtml(
  rawHtml: string,
  req: IncomingMessage,
): Promise<string> {
  const origin = resolveRequestOrigin(req);
  const parsedUrl = new URL(req.url || '/', origin);
  const rawNovelId = parsedUrl.searchParams.get('novel')?.trim() ?? '';
  const novelId = VALID_NOVEL_ID_REGEX.test(rawNovelId) ? rawNovelId : '';

  let title = DEFAULT_SEO_TITLE;
  let description = DEFAULT_SEO_DESCRIPTION;
  let canonicalUrl = `${origin}/`;
  let robotsContent = 'index, follow, max-image-preview:large';
  let ogType = 'website';
  let imageUrl = `${origin}/og-cover.jpg`;
  let imageAlt = `${SITE_NAME} — Visual Novel Interaktif`;
  let jsonLd: Record<string, unknown> = {
    '@context': 'https://schema.org',
    '@type': 'WebApplication',
    name: SITE_NAME,
    alternateName: 'Narra Story',
    url: `${origin}/`,
    image: imageUrl,
    applicationCategory: 'EntertainmentApplication',
    operatingSystem: 'All',
    inLanguage: 'id',
    description: DEFAULT_SEO_DESCRIPTION,
    offers: {
      '@type': 'Offer',
      price: '0',
      priceCurrency: 'IDR',
    },
  };

  if (novelId) {
    const novel = await fetchNovelSeoSummaryById(novelId);
    if (novel) {
      title = `${novel.title} | ${SITE_NAME}`;
      description = buildNovelDescription(novel);
      canonicalUrl = `${origin}/?novel=${encodeURIComponent(novel.id)}`;
      robotsContent =
        novel.status === 'published'
          ? 'index, follow, max-image-preview:large'
          : 'noindex, follow';
      ogType = 'book';
      imageUrl = resolveSeoImageUrl(novel.coverImageUrl, novel.coverVideoUrl, origin);
      imageAlt = `${novel.title} — Visual Novel oleh ${novel.authorName} di ${SITE_NAME}`;
      jsonLd = {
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
        datePublished: novel.createdAtIso,
        dateModified: novel.updatedAtIso,
        author: {
          '@type': 'Person',
          name: novel.authorName,
        },
        publisher: {
          '@type': 'Organization',
          name: SITE_NAME,
          url: `${origin}/`,
        },
        isPartOf: {
          '@type': 'WebSite',
          name: SITE_NAME,
          url: `${origin}/`,
        },
      };
    } else {
      canonicalUrl = `${origin}/?novel=${encodeURIComponent(novelId)}`;
      robotsContent = 'noindex, follow';
    }
  }

  const safeTitle = escapeHtmlAttr(title);
  const safeDesc = escapeHtmlAttr(description);
  const safeCanonical = escapeHtmlAttr(canonicalUrl);
  const safeRobots = escapeHtmlAttr(robotsContent);
  const safeImage = escapeHtmlAttr(imageUrl);
  const safeImageAlt = escapeHtmlAttr(imageAlt);
  const safeJsonLd = JSON.stringify(jsonLd).replace(/</g, '\\u003c');

  let html = rawHtml;
  html = replaceTagOrMeta(html, /<title>[\s\S]*?<\/title>/i, `<title>${safeTitle}</title>`);
  html = replaceTagOrMeta(
    html,
    /<meta\s+name="description"[\s\S]*?\/>/i,
    `<meta name="description" content="${safeDesc}" />`,
  );
  html = replaceTagOrMeta(
    html,
    /<meta\s+name="robots"[\s\S]*?\/>/i,
    `<meta name="robots" content="${safeRobots}" />`,
  );
  html = replaceTagOrMeta(
    html,
    /<link\s+rel="canonical"[\s\S]*?\/>/i,
    `<link rel="canonical" href="${safeCanonical}" />`,
  );
  html = replaceTagOrMeta(
    html,
    /<meta\s+property="og:type"[\s\S]*?\/>/i,
    `<meta property="og:type" content="${ogType}" />`,
  );
  html = replaceTagOrMeta(
    html,
    /<meta\s+property="og:url"[\s\S]*?\/>/i,
    `<meta property="og:url" content="${safeCanonical}" />`,
  );
  html = replaceTagOrMeta(
    html,
    /<meta\s+property="og:title"[\s\S]*?\/>/i,
    `<meta property="og:title" content="${safeTitle}" />`,
  );
  html = replaceTagOrMeta(
    html,
    /<meta\s+property="og:description"[\s\S]*?\/>/i,
    `<meta property="og:description" content="${safeDesc}" />`,
  );
  html = replaceTagOrMeta(
    html,
    /<meta\s+property="og:image"[\s\S]*?\/>/i,
    `<meta property="og:image" content="${safeImage}" />`,
  );
  html = replaceTagOrMeta(
    html,
    /<meta\s+property="og:image:alt"[\s\S]*?\/>/i,
    `<meta property="og:image:alt" content="${safeImageAlt}" />`,
  );
  html = replaceTagOrMeta(
    html,
    /<meta\s+name="twitter:title"[\s\S]*?\/>/i,
    `<meta name="twitter:title" content="${safeTitle}" />`,
  );
  html = replaceTagOrMeta(
    html,
    /<meta\s+name="twitter:description"[\s\S]*?\/>/i,
    `<meta name="twitter:description" content="${safeDesc}" />`,
  );
  html = replaceTagOrMeta(
    html,
    /<meta\s+name="twitter:image"[\s\S]*?\/>/i,
    `<meta name="twitter:image" content="${safeImage}" />`,
  );
  html = replaceTagOrMeta(
    html,
    /<script\s+id="seo-jsonld"\s+type="application\/ld\+json">[\s\S]*?<\/script>/i,
    `<script id="seo-jsonld" type="application/ld+json">${safeJsonLd}</script>`,
  );

  return html;
}

export function handleRobotsRequest(req: IncomingMessage, res: ServerResponse): void {
  const method = (req.method || 'GET').toUpperCase();
  if (method !== 'GET' && method !== 'HEAD') {
    res.statusCode = 405;
    res.setHeader('Allow', 'GET, HEAD');
    res.end();
    return;
  }

  const origin = resolveRequestOrigin(req);
  const body = [
    'User-agent: *',
    'Allow: /',
    'Disallow: /api/',
    'Disallow: /__/',
    '',
    `Sitemap: ${origin}/sitemap.xml`,
    '',
  ].join('\n');

  res.statusCode = 200;
  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=3600');
  res.setHeader('X-Content-Type-Options', 'nosniff');

  if (method === 'HEAD') {
    res.end();
    return;
  }
  res.end(body);
}

export async function handleSitemapRequest(
  req: IncomingMessage,
  res: ServerResponse,
): Promise<void> {
  const method = (req.method || 'GET').toUpperCase();
  if (method !== 'GET' && method !== 'HEAD') {
    res.statusCode = 405;
    res.setHeader('Allow', 'GET, HEAD');
    res.end();
    return;
  }

  const origin = resolveRequestOrigin(req);
  const novels = await fetchPublicNovelsForSeo();
  const latestNovelIso = novels[0]?.updatedAtIso || new Date().toISOString();

  const urlNodes: string[] = [
    [
      '  <url>',
      `    <loc>${escapeXml(`${origin}/`)}</loc>`,
      `    <lastmod>${escapeXml(latestNovelIso)}</lastmod>`,
      '    <changefreq>daily</changefreq>',
      '    <priority>1.0</priority>',
      '    <image:image>',
      `      <image:loc>${escapeXml(`${origin}/og-cover.jpg`)}</image:loc>`,
      `      <image:title>${escapeXml(SITE_NAME)}</image:title>`,
      '    </image:image>',
      '  </url>',
    ].join('\n'),
  ];

  for (const novel of novels) {
    const loc = `${origin}/?novel=${encodeURIComponent(novel.id)}`;
    const imageUrl = resolveSeoImageUrl(novel.coverImageUrl, novel.coverVideoUrl, origin);
    urlNodes.push(
      [
        '  <url>',
        `    <loc>${escapeXml(loc)}</loc>`,
        `    <lastmod>${escapeXml(novel.updatedAtIso)}</lastmod>`,
        '    <changefreq>weekly</changefreq>',
        '    <priority>0.8</priority>',
        '    <image:image>',
        `      <image:loc>${escapeXml(imageUrl)}</image:loc>`,
        `      <image:title>${escapeXml(novel.title)}</image:title>`,
        '    </image:image>',
        '  </url>',
      ].join('\n'),
    );
  }

  const xml = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">',
    ...urlNodes,
    '</urlset>',
    '',
  ].join('\n');

  res.statusCode = 200;
  res.setHeader('Content-Type', 'application/xml; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=300, stale-while-revalidate=600');
  res.setHeader('X-Content-Type-Options', 'nosniff');

  if (method === 'HEAD') {
    res.end();
    return;
  }
  res.end(xml);
}
