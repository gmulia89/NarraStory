import type { User } from 'firebase/auth';
import {
  collection,
  deleteField,
  doc,
  documentId,
  getDoc,
  getDocs,
  increment,
  limit,
  orderBy,
  query,
  serverTimestamp,
  where,
  writeBatch,
  type Timestamp,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from '../firebase';
import {
  CHARACTER_EXPRESSIONS,
  DEFAULT_BGM_VOLUME,
  DEFAULT_SFX_VOLUME,
  DEFAULT_VOICE_ADVANCE_MODE,
  DEFAULT_VOICE_VOLUME,
  DIALOGUE_SFX_OPTIONS,
  MAX_CUSTOM_EXPRESSIONS,
  MAX_EXPRESSION_LABEL_LENGTH,
  STAGE_EFFECTS,
  clampVolumePercent,
  countCoverCharacters,
  isBuiltinExpression,
  isVoiceAdvanceMode,
  type BackgroundFilter,
  type BuiltinCharacterExpression,
  type CharacterExpression,
  type CharacterPosition,
  type DialogueSfx,
  type SceneTransition,
  type StageEffect,
  type VNBackground,
  type VNChapter,
  type VNCharacter,
  type VNCustomExpression,
  type VNProject,
  type VNScene,
  type VoiceAdvanceMode,
} from '../types/vn';
import { BUILTIN_ASSETS } from '../data/starterProject';
import { normalizeAudioUrl, normalizeImageUrl } from '../utils/imageUrl';
import { extractYouTubeVideoId, getYouTubeCanonicalUrl } from '../utils/youtube';
import { getSafeWattpadUrl } from '../utils/wattpad';

export const OWNER_EMAIL = 'giri.muliawan@gmail.com';

export const MIN_READ_SECONDS = 15;
export const MIN_READ_DIALOGS = 3;

export function isOwnerUser(user: User | null): boolean {
  if (!user || !user.email) return false;
  return user.emailVerified && user.email.toLowerCase() === OWNER_EMAIL;
}

export type PublishVisibility = 'published' | 'unlisted';

export interface PublishedNovelSummary {
  id: string;
  ownerId: string;
  authorName: string;
  title: string;
  subtitle: string;
  coverImageUrl: string;
  coverVideoUrl?: string;
  wattpadUrl?: string;
  coverBackgroundId: string;
  startSceneId: string;
  defaultBgmVolume?: number;
  defaultSfxVolume?: number;
  defaultVoiceVolume?: number;
  defaultVoiceAdvanceMode?: VoiceAdvanceMode;
  status: PublishVisibility;
  sceneCount: number;
  characterCount: number;
  chapters?: VNChapter[];
  characters: VNCharacter[];
  backgrounds: VNBackground[];
  likesCount: number;
  visitCount?: number;
  readCount?: number;
  lastVisitKey?: string;
  lastReadKey?: string;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface PublishedSceneItem {
  id: string;
  order: number;
  title: string;
  chapterId?: string;
  backgroundId: string;
  lineCount: number;
  isEnding: boolean;
  endingTitle?: string;
}

export interface PublishResult {
  novelId: string;
  shareUrl: string;
  replacedLocalImages: number;
}

export interface VisitorKeyInfo {
  ipHash: string;
  dayBucket: string;
  visitKey: string;
  readKey: string;
}

const VALID_ID_REGEX = /^[a-zA-Z0-9_-]+$/;
const VALID_VISIT_KEY_REGEX = /^v_[a-f0-9]{20}_[0-9]{8}$/;
const VALID_READ_KEY_REGEX = /^r_[a-f0-9]{20}$/;
const VALID_FILTERS: BackgroundFilter[] = ['none', 'warm', 'night', 'rain', 'sepia'];
const VALID_TRANSITIONS: SceneTransition[] = ['fade', 'cut', 'flash'];
const VALID_STAGE_EFFECTS: StageEffect[] = STAGE_EFFECTS.map((e) => e.value);
const VALID_DIALOGUE_SFX: DialogueSfx[] = DIALOGUE_SFX_OPTIONS.map((s) => s.value);
const VALID_POSITIONS: CharacterPosition[] = ['left', 'center', 'right'];

let cachedVisitorKey: VisitorKeyInfo | null = null;
let visitorKeyPromise: Promise<VisitorKeyInfo | null> | null = null;

function sanitizeId(raw: string, fallbackPrefix: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 120);
  if (cleaned.length > 0 && VALID_ID_REGEX.test(cleaned)) {
    return cleaned;
  }
  return `${fallbackPrefix}-${Date.now().toString(36)}`;
}

function clampString(val: string | undefined | null, maxLen: number, fallback = ''): string {
  const s = (val ?? '').trim();
  if (!s) return fallback.slice(0, maxLen);
  return s.slice(0, maxLen);
}

function sanitizeImageUrl(url: string, fallbackUrl: string): { url: string; replaced: boolean } {
  const normalized = normalizeImageUrl(url ?? '').url;
  if (!normalized || normalized.includes('..')) return { url: '', replaced: false };
  if (
    normalized.length <= 600 &&
    (normalized.startsWith('/src/assets/') ||
      normalized.startsWith('/assets/') ||
      normalized.startsWith('https://'))
  ) {
    return { url: normalized, replaced: false };
  }
  return { url: fallbackUrl, replaced: true };
}

function sanitizeAudioUrl(url: string | undefined | null): string {
  const normalized = normalizeAudioUrl(url ?? '').url;
  if (!normalized || normalized.includes('..')) return '';
  if (
    normalized.length <= 600 &&
    (normalized.startsWith('https://') ||
      normalized.startsWith('/assets/') ||
      normalized.startsWith('/sfx/'))
  ) {
    return normalized;
  }
  return '';
}

function sanitizeYouTubeCoverUrl(url: string | undefined | null): string {
  const videoId = extractYouTubeVideoId(url);
  if (!videoId) return '';
  return getYouTubeCanonicalUrl(videoId).slice(0, 600);
}

function sanitizeWattpadUrl(url: string | undefined | null): string {
  return getSafeWattpadUrl(url).slice(0, 600);
}

export function buildShareUrl(novelId: string): string {
  if (typeof window === 'undefined') return `?novel=${encodeURIComponent(novelId)}`;
  const url = new URL(window.location.href);
  url.search = '';
  url.hash = '';
  url.searchParams.set('novel', novelId);
  return url.toString();
}

export function getNovelIdFromUrl(): string | null {
  if (typeof window === 'undefined') return null;
  const params = new URLSearchParams(window.location.search);
  const id = params.get('novel')?.trim() ?? '';
  if (!id || id.length > 128 || !VALID_ID_REGEX.test(id)) return null;
  return id;
}

export function setNovelIdInUrl(novelId: string | null, push = false) {
  if (typeof window === 'undefined') return;
  const url = new URL(window.location.href);
  if (novelId) {
    url.searchParams.set('novel', novelId);
  } else {
    url.searchParams.delete('novel');
  }
  const nextHref = url.toString();
  if (nextHref === window.location.href) return;
  if (push) {
    window.history.pushState({}, '', nextHref);
  } else {
    window.history.replaceState({}, '', nextHref);
  }
}

/**
 * Fetches a privacy-preserving per-IP visitor key from the Express server (/api/visitor-key).
 */
export async function fetchVisitorKey(): Promise<VisitorKeyInfo | null> {
  if (cachedVisitorKey) return cachedVisitorKey;
  if (visitorKeyPromise) return visitorKeyPromise;

  visitorKeyPromise = (async () => {
    try {
      const resp = await fetch('/api/visitor-key', { cache: 'no-store' });
      if (!resp.ok) return null;
      const data = (await resp.json()) as Partial<VisitorKeyInfo>;
      if (
        typeof data.visitKey === 'string' &&
        typeof data.readKey === 'string' &&
        VALID_VISIT_KEY_REGEX.test(data.visitKey) &&
        VALID_READ_KEY_REGEX.test(data.readKey)
      ) {
        cachedVisitorKey = {
          ipHash: String(data.ipHash ?? ''),
          dayBucket: String(data.dayBucket ?? ''),
          visitKey: data.visitKey,
          readKey: data.readKey,
        };
        return cachedVisitorKey;
      }
      return null;
    } catch {
      return null;
    } finally {
      visitorKeyPromise = null;
    }
  })();

  return visitorKeyPromise;
}

/**
 * Records a unique per-IP daily visit for a published novel via atomic batch.
 */
export async function recordNovelVisit(
  novelId: string,
): Promise<{ counted: boolean; alreadyVisited: boolean }> {
  const keyInfo = await fetchVisitorKey();
  if (!keyInfo) return { counted: false, alreadyVisited: false };

  const visitPath = `novels/${novelId}/visits/${keyInfo.visitKey}`;
  const visitRef = doc(db, 'novels', novelId, 'visits', keyInfo.visitKey);
  const novelRef = doc(db, 'novels', novelId);

  try {
    const existingVisit = await getDoc(visitRef);
    if (existingVisit.exists()) {
      return { counted: false, alreadyVisited: true };
    }

    const batch = writeBatch(db);
    batch.set(visitRef, {
      visitKey: keyInfo.visitKey,
      novelId,
      createdAt: serverTimestamp(),
    });
    batch.update(novelRef, {
      visitCount: increment(1),
      lastVisitKey: keyInfo.visitKey,
    });
    await batch.commit();
    return { counted: true, alreadyVisited: false };
  } catch (error) {
    // Non-fatal analytics failure (e.g. legacy doc missing counters or concurrent duplicate IP request)
    console.warn(`Visit counter skipped for ${visitPath}:`, error);
    return { counted: false, alreadyVisited: false };
  }
}

/**
 * Checks whether the current IP has already counted as a qualified read for this novel.
 */
export async function hasIpReadNovel(novelId: string): Promise<boolean> {
  const keyInfo = await fetchVisitorKey();
  if (!keyInfo) return false;
  try {
    const readRef = doc(db, 'novels', novelId, 'reads', keyInfo.readKey);
    const snap = await getDoc(readRef);
    return snap.exists();
  } catch {
    return false;
  }
}

/**
 * Records a qualified per-IP read once minimum active reading time (15s) and dialogue/scene progress are reached.
 */
export async function recordNovelRead(
  novelId: string,
  readSeconds: number,
  dialogsRead: number,
): Promise<{ counted: boolean; alreadyRead: boolean }> {
  const safeSeconds = Math.max(MIN_READ_SECONDS, Math.min(86400, Math.round(readSeconds)));
  const safeDialogs = Math.max(MIN_READ_DIALOGS, Math.min(10000, Math.round(dialogsRead)));

  const keyInfo = await fetchVisitorKey();
  if (!keyInfo) return { counted: false, alreadyRead: false };

  const readPath = `novels/${novelId}/reads/${keyInfo.readKey}`;
  const readRef = doc(db, 'novels', novelId, 'reads', keyInfo.readKey);
  const novelRef = doc(db, 'novels', novelId);

  try {
    const existingRead = await getDoc(readRef);
    if (existingRead.exists()) {
      return { counted: false, alreadyRead: true };
    }

    const batch = writeBatch(db);
    batch.set(readRef, {
      readKey: keyInfo.readKey,
      novelId,
      readSeconds: safeSeconds,
      dialogsRead: safeDialogs,
      createdAt: serverTimestamp(),
    });
    batch.update(novelRef, {
      readCount: increment(1),
      lastReadKey: keyInfo.readKey,
    });
    await batch.commit();
    return { counted: true, alreadyRead: false };
  } catch (error) {
    console.warn(`Read counter skipped for ${readPath}:`, error);
    return { counted: false, alreadyRead: false };
  }
}

/**
 * Publishes a new visual novel or updates an existing published novel (Owner-only).
 */
export async function publishNovelProject(
  project: VNProject,
  options: {
    authorName: string;
    status: PublishVisibility;
    existingNovelId?: string | null;
  },
): Promise<PublishResult> {
  const user = auth.currentUser;
  if (!isOwnerUser(user) || !user) {
    throw new Error('Hanya pemilik Narra Story yang dapat mempublikasikan atau memperbarui novel.');
  }

  let replacedLocalImages = 0;

  const limitedScenes = project.scenes.slice(0, 100);
  if (limitedScenes.length === 0) {
    throw new Error('Novel harus memiliki minimal 1 babak sebelum dipublikasikan.');
  }

  const chapterIdMap = new Map<string, string>();
  const sanitizedChapters: VNChapter[] = (project.chapters ?? []).slice(0, 30).map((ch, idx) => {
    const cleanId = sanitizeId(ch.id, `bab-${idx + 1}`);
    chapterIdMap.set(ch.id, cleanId);
    return {
      id: cleanId,
      title: clampString(ch.title, 120, `Bab ${idx + 1}`),
      description: clampString(ch.description, 240),
    };
  });

  const sceneIdMap = new Map<string, string>();
  limitedScenes.forEach((sc, idx) => {
    sceneIdMap.set(sc.id, sanitizeId(sc.id, `scene-${idx + 1}`));
  });

  const customExprIdMapByChar = new Map<string, Map<string, string>>();

  const sanitizedChars: VNCharacter[] = project.characters.slice(0, 20).map((ch, idx) => {
    const cleanCharId = sanitizeId(ch.id, `char-${idx + 1}`);
    const imgRes = sanitizeImageUrl(ch.imageUrl, BUILTIN_ASSETS.charNadia);
    if (imgRes.replaced) replacedLocalImages++;

    const sanitizedExpressions: Partial<Record<BuiltinCharacterExpression, string>> = {};
    if (ch.expressionImages && typeof ch.expressionImages === 'object') {
      for (const expr of CHARACTER_EXPRESSIONS) {
        if (expr.value === 'normal') continue;
        const rawUrl = ch.expressionImages[expr.value];
        if (typeof rawUrl === 'string' && rawUrl.trim()) {
          const exprRes = sanitizeImageUrl(rawUrl, '');
          if (exprRes.replaced) {
            replacedLocalImages++;
          } else if (exprRes.url) {
            sanitizedExpressions[expr.value] = exprRes.url;
          }
        }
      }
    }

    const exprIdMap = new Map<string, string>();
    const usedCustomIds = new Set<string>();
    const sanitizedCustomExpressions: VNCustomExpression[] = [];
    if (Array.isArray(ch.customExpressions)) {
      for (const [ci, ce] of ch.customExpressions.slice(0, MAX_CUSTOM_EXPRESSIONS).entries()) {
        if (!ce || typeof ce !== 'object') continue;
        let cleanExprId = sanitizeId(String(ce.id ?? ''), `cx-${ci + 1}`).slice(0, 64);
        if (isBuiltinExpression(cleanExprId) || usedCustomIds.has(cleanExprId)) {
          cleanExprId = sanitizeId(`cx-${ci + 1}-${Date.now().toString(36)}`, `cx-${ci + 1}`).slice(
            0,
            64,
          );
        }
        usedCustomIds.add(cleanExprId);
        if (typeof ce.id === 'string' && ce.id.trim()) {
          exprIdMap.set(ce.id, cleanExprId);
        }

        let cleanUrl = '';
        if (typeof ce.imageUrl === 'string' && ce.imageUrl.trim()) {
          const ceImgRes = sanitizeImageUrl(ce.imageUrl, '');
          if (ceImgRes.replaced) {
            replacedLocalImages++;
          } else if (ceImgRes.url) {
            cleanUrl = ceImgRes.url;
          }
        }

        sanitizedCustomExpressions.push({
          id: cleanExprId,
          label: clampString(ce.label, MAX_EXPRESSION_LABEL_LENGTH, `Ekspresi ${ci + 1}`),
          imageUrl: cleanUrl,
        });
      }
    }
    customExprIdMapByChar.set(cleanCharId, exprIdMap);

    const sanitizedExpressionLabels: Partial<Record<BuiltinCharacterExpression, string>> = {};
    if (ch.expressionLabels && typeof ch.expressionLabels === 'object') {
      for (const expr of CHARACTER_EXPRESSIONS) {
        const rawLabel = ch.expressionLabels[expr.value];
        if (typeof rawLabel === 'string') {
          const cleanLabel = clampString(rawLabel, MAX_EXPRESSION_LABEL_LENGTH);
          if (cleanLabel && cleanLabel !== expr.label) {
            sanitizedExpressionLabels[expr.value] = cleanLabel;
          }
        }
      }
    }

    return {
      id: cleanCharId,
      name: clampString(ch.name, 60, `Karakter ${idx + 1}`),
      role: clampString(ch.role, 160),
      color: clampString(ch.color, 20, '#E8B86D'),
      imageUrl: imgRes.url,
      expressionImages: sanitizedExpressions,
      expressionLabels: sanitizedExpressionLabels,
      customExpressions: sanitizedCustomExpressions,
      spriteMode: ch.spriteMode,
      category: ch.category === 'special_image' ? 'special_image' : 'character',
    };
  });

  const sanitizedBgs: VNBackground[] = project.backgrounds.slice(0, 20).map((bg, idx) => {
    const imgRes = sanitizeImageUrl(bg.imageUrl, BUILTIN_ASSETS.bgStationSunset);
    if (imgRes.replaced) replacedLocalImages++;
    return {
      id: sanitizeId(bg.id, `bg-${idx + 1}`),
      name: clampString(bg.name, 80, `Latar ${idx + 1}`),
      locationNote: clampString(bg.locationNote, 140),
      imageUrl: imgRes.url,
      defaultFilter: VALID_FILTERS.includes(bg.defaultFilter) ? bg.defaultFilter : 'none',
    };
  });

  const coverBg =
    (project.coverBackgroundId
      ? sanitizedBgs.find((b) => b.id === sanitizeId(project.coverBackgroundId, 'bg'))
      : undefined) ?? sanitizedBgs[0];
  const coverImageUrl = coverBg?.imageUrl ?? '';
  const coverVideoUrl = sanitizeYouTubeCoverUrl(project.coverVideoUrl);
  const wattpadUrl = sanitizeWattpadUrl(project.wattpadUrl);

  const novelId = options.existingNovelId
    ? sanitizeId(options.existingNovelId, 'novel')
    : sanitizeId(`vn-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`, 'vn');

  const startSceneId =
    sceneIdMap.get(project.startSceneId) ?? sceneIdMap.get(limitedScenes[0].id) ?? 'scene-1';
  const defaultBgmVolume = clampVolumePercent(project.defaultBgmVolume, DEFAULT_BGM_VOLUME);
  const defaultSfxVolume = clampVolumePercent(project.defaultSfxVolume, DEFAULT_SFX_VOLUME);
  const defaultVoiceVolume = clampVolumePercent(project.defaultVoiceVolume, DEFAULT_VOICE_VOLUME);
  const defaultVoiceAdvanceMode: VoiceAdvanceMode = isVoiceAdvanceMode(
    project.defaultVoiceAdvanceMode,
  )
    ? project.defaultVoiceAdvanceMode
    : DEFAULT_VOICE_ADVANCE_MODE;

  const novelPath = `novels/${novelId}`;
  const novelRef = doc(db, 'novels', novelId);

  try {
    const existingSnap = options.existingNovelId ? await getDoc(novelRef) : null;
    const existingData = existingSnap?.exists() ? existingSnap.data() : null;
    const isUpdate = Boolean(existingData && existingData.ownerId === user.uid);

    const batch = writeBatch(db);

    const sanitizeSceneLines = (sc: VNScene) =>
      sc.lines.slice(0, 100).map((ln, li) => {
        const rawCustomBg = ln.customBackgroundUrl?.trim() ?? '';
        let customBgUrl = '';
        if (rawCustomBg) {
          const customBgRes = sanitizeImageUrl(rawCustomBg, '');
          if (customBgRes.replaced) replacedLocalImages++;
          customBgUrl = customBgRes.url;
        }
        const rawFeatured = ln.featuredImageUrl?.trim() ?? '';
        const ytFeaturedId = rawFeatured ? extractYouTubeVideoId(rawFeatured) : null;
        let featuredMediaUrl = '';
        if (ytFeaturedId) {
          featuredMediaUrl = getYouTubeCanonicalUrl(ytFeaturedId).slice(0, 600);
        } else if (rawFeatured) {
          const featuredImgRes = sanitizeImageUrl(rawFeatured, '');
          if (featuredImgRes.replaced) replacedLocalImages++;
          featuredMediaUrl = featuredImgRes.url;
        }
        const safeEffect: StageEffect = VALID_STAGE_EFFECTS.includes(ln.effect)
          ? ln.effect
          : 'none';
        const safePosition: CharacterPosition =
          ln.featuredImagePosition && VALID_POSITIONS.includes(ln.featuredImagePosition)
            ? ln.featuredImagePosition
            : 'center';
        const safeSfx: DialogueSfx =
          ln.soundEffect && VALID_DIALOGUE_SFX.includes(ln.soundEffect)
            ? ln.soundEffect
            : 'none';

        return {
          id: sanitizeId(ln.id, `line-${li + 1}`),
          speakerId: ln.speakerId ? sanitizeId(ln.speakerId, 'char') : null,
          speakerAlias: clampString(ln.speakerAlias, 60),
          text: clampString(ln.text, 1200),
          stageCharacters: (ln.stageCharacters ?? []).slice(0, 5).map((stc) => {
            const safeCharId = sanitizeId(stc.characterId, 'char');
            const rawExpr = typeof stc.expression === 'string' ? stc.expression.trim() : 'normal';
            let safeExpr: CharacterExpression = 'normal';
            if (isBuiltinExpression(rawExpr)) {
              safeExpr = rawExpr;
            } else if (rawExpr) {
              const mappedCustom = customExprIdMapByChar.get(safeCharId)?.get(rawExpr);
              if (mappedCustom) {
                safeExpr = mappedCustom;
              }
            }
            return {
              characterId: safeCharId,
              position: VALID_POSITIONS.includes(stc.position) ? stc.position : 'center',
              expression: safeExpr,
              flipX: Boolean(stc.flipX),
            };
          }),
          effect: safeEffect,
          customBackgroundUrl: customBgUrl,
          featuredImageUrl: featuredMediaUrl,
          featuredImagePosition: safePosition,
          soundEffect: safeSfx,
          customSfxUrl: sanitizeAudioUrl(ln.customSfxUrl),
          ...(typeof ln.sfxVolume === 'number' && Number.isFinite(ln.sfxVolume)
            ? { sfxVolume: clampVolumePercent(ln.sfxVolume, DEFAULT_SFX_VOLUME) }
            : {}),
          voiceUrl: sanitizeAudioUrl(ln.voiceUrl),
          ...(typeof ln.voiceVolume === 'number' && Number.isFinite(ln.voiceVolume)
            ? { voiceVolume: clampVolumePercent(ln.voiceVolume, DEFAULT_VOICE_VOLUME) }
            : {}),
          ...(isVoiceAdvanceMode(ln.voiceAdvanceMode)
            ? { voiceAdvanceMode: ln.voiceAdvanceMode }
            : {}),
        };
      });

    if (isUpdate && existingData) {
      batch.update(novelRef, {
        authorName: clampString(options.authorName, 80, user.displayName || 'Penulis'),
        title: clampString(project.title, 120, 'Visual Novel Tanpa Judul'),
        subtitle: clampString(project.subtitle, 300),
        coverImageUrl: coverImageUrl.slice(0, 600),
        coverVideoUrl,
        wattpadUrl,
        coverBackgroundId: coverBg?.id ?? '',
        startSceneId,
        defaultBgmVolume,
        defaultSfxVolume,
        defaultVoiceVolume,
        defaultVoiceAdvanceMode,
        status: options.status,
        sceneCount: limitedScenes.length,
        characterCount: countCoverCharacters(sanitizedChars),
        chapters: sanitizedChapters,
        characters: sanitizedChars,
        backgrounds: sanitizedBgs,
        visitCount: typeof existingData.visitCount === 'number' ? existingData.visitCount : 0,
        readCount: typeof existingData.readCount === 'number' ? existingData.readCount : 0,
        lastVisitKey: typeof existingData.lastVisitKey === 'string' ? existingData.lastVisitKey : '',
        lastReadKey: typeof existingData.lastReadKey === 'string' ? existingData.lastReadKey : '',
        updatedAt: serverTimestamp(),
      });

      const remoteScenesSnap = await getDocs(collection(db, 'novels', novelId, 'scenes'));
      const remoteCreatedMap = new Map<string, Timestamp>();
      const newSceneIds = new Set(sceneIdMap.values());

      remoteScenesSnap.forEach((docSnap) => {
        if (!newSceneIds.has(docSnap.id)) {
          batch.delete(docSnap.ref);
        } else {
          const data = docSnap.data();
          if (data.createdAt) remoteCreatedMap.set(docSnap.id, data.createdAt as Timestamp);
        }
      });

      limitedScenes.forEach((sc, idx) => {
        const sId = sceneIdMap.get(sc.id)!;
        const sceneRef = doc(db, 'novels', novelId, 'scenes', sId);
        const mappedNext = sc.nextSceneId ? sceneIdMap.get(sc.nextSceneId) ?? '' : '';
        const mappedChapterId = sc.chapterId ? chapterIdMap.get(sc.chapterId) ?? '' : '';
        const resolvedBgId = sc.backgroundId || coverBg?.id || '';
        const hasCustomMusicVolume =
          typeof sc.musicVolume === 'number' && Number.isFinite(sc.musicVolume);
        const cleanMusicVolume = hasCustomMusicVolume
          ? clampVolumePercent(sc.musicVolume, DEFAULT_BGM_VOLUME)
          : undefined;
        const basePayload = {
          order: idx,
          title: clampString(sc.title, 120, `Babak ${idx + 1}`),
          chapterId: mappedChapterId,
          backgroundId: resolvedBgId ? sanitizeId(resolvedBgId, 'bg') : '',
          backgroundFilter: VALID_FILTERS.includes(sc.backgroundFilter)
            ? sc.backgroundFilter
            : 'none',
          transition: VALID_TRANSITIONS.includes(sc.transition) ? sc.transition : 'fade',
          lines: sanitizeSceneLines(sc),
          choices: sc.choices.slice(0, 8).map((ch, ci) => ({
            id: sanitizeId(ch.id, `choice-${ci + 1}`),
            label: clampString(ch.label, 180, `Pilihan ${ci + 1}`),
            targetSceneId: sceneIdMap.get(ch.targetSceneId) ?? startSceneId,
          })),
          nextSceneId: mappedNext,
          isEnding: Boolean(sc.isEnding),
          endingTitle: clampString(sc.endingTitle, 120),
          musicUrl: sanitizeAudioUrl(sc.musicUrl),
          updatedAt: serverTimestamp(),
        };

        if (remoteCreatedMap.has(sId)) {
          batch.update(sceneRef, {
            ...basePayload,
            musicVolume: hasCustomMusicVolume ? cleanMusicVolume : deleteField(),
          });
        } else {
          batch.set(sceneRef, {
            id: sId,
            novelId,
            ownerId: user.uid,
            ...basePayload,
            ...(hasCustomMusicVolume ? { musicVolume: cleanMusicVolume } : {}),
            createdAt: serverTimestamp(),
          });
        }
      });
    } else {
      batch.set(novelRef, {
        id: novelId,
        ownerId: user.uid,
        authorName: clampString(options.authorName, 80, user.displayName || 'Penulis'),
        title: clampString(project.title, 120, 'Visual Novel Tanpa Judul'),
        subtitle: clampString(project.subtitle, 300),
        coverImageUrl: coverImageUrl.slice(0, 600),
        coverVideoUrl,
        wattpadUrl,
        coverBackgroundId: coverBg?.id ?? '',
        startSceneId,
        defaultBgmVolume,
        defaultSfxVolume,
        defaultVoiceVolume,
        defaultVoiceAdvanceMode,
        status: options.status,
        sceneCount: limitedScenes.length,
        characterCount: countCoverCharacters(sanitizedChars),
        chapters: sanitizedChapters,
        characters: sanitizedChars,
        backgrounds: sanitizedBgs,
        likesCount: 0,
        visitCount: 0,
        readCount: 0,
        lastVisitKey: '',
        lastReadKey: '',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      limitedScenes.forEach((sc, idx) => {
        const sId = sceneIdMap.get(sc.id)!;
        const sceneRef = doc(db, 'novels', novelId, 'scenes', sId);
        const mappedNext = sc.nextSceneId ? sceneIdMap.get(sc.nextSceneId) ?? '' : '';
        const mappedChapterId = sc.chapterId ? chapterIdMap.get(sc.chapterId) ?? '' : '';
        const resolvedBgId = sc.backgroundId || coverBg?.id || '';
        const hasCustomMusicVolume =
          typeof sc.musicVolume === 'number' && Number.isFinite(sc.musicVolume);
        batch.set(sceneRef, {
          id: sId,
          novelId,
          ownerId: user.uid,
          order: idx,
          title: clampString(sc.title, 120, `Babak ${idx + 1}`),
          chapterId: mappedChapterId,
          backgroundId: resolvedBgId ? sanitizeId(resolvedBgId, 'bg') : '',
          backgroundFilter: VALID_FILTERS.includes(sc.backgroundFilter)
            ? sc.backgroundFilter
            : 'none',
          transition: VALID_TRANSITIONS.includes(sc.transition) ? sc.transition : 'fade',
          lines: sanitizeSceneLines(sc),
          choices: sc.choices.slice(0, 8).map((ch, ci) => ({
            id: sanitizeId(ch.id, `choice-${ci + 1}`),
            label: clampString(ch.label, 180, `Pilihan ${ci + 1}`),
            targetSceneId: sceneIdMap.get(ch.targetSceneId) ?? startSceneId,
          })),
          nextSceneId: mappedNext,
          isEnding: Boolean(sc.isEnding),
          endingTitle: clampString(sc.endingTitle, 120),
          musicUrl: sanitizeAudioUrl(sc.musicUrl),
          ...(hasCustomMusicVolume
            ? { musicVolume: clampVolumePercent(sc.musicVolume, DEFAULT_BGM_VOLUME) }
            : {}),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      });
    }

    await batch.commit();

    return {
      novelId,
      shareUrl: buildShareUrl(novelId),
      replacedLocalImages,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, novelPath);
  }
}

export async function listPublicNovels(): Promise<PublishedNovelSummary[]> {
  const path = 'novels';
  try {
    const q = query(
      collection(db, path),
      where('status', '==', 'published'),
      orderBy('updatedAt', 'desc'),
      orderBy(documentId(), 'desc'),
      limit(24),
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as PublishedNovelSummary);
  } catch (error) {
    try {
      const fallbackQ = query(
        collection(db, path),
        where('status', '==', 'published'),
        limit(24),
      );
      const snap = await getDocs(fallbackQ);
      const rows = snap.docs.map((d) => d.data() as PublishedNovelSummary);
      return rows.sort(
        (a, b) => (b.updatedAt?.toMillis?.() ?? 0) - (a.updatedAt?.toMillis?.() ?? 0),
      );
    } catch (fallbackErr) {
      handleFirestoreError(fallbackErr ?? error, OperationType.LIST, path);
    }
  }
}

export async function listMyPublishedNovels(ownerUid: string): Promise<PublishedNovelSummary[]> {
  const path = 'novels';
  try {
    const q = query(collection(db, path), where('ownerId', '==', ownerUid), limit(24));
    const snap = await getDocs(q);
    const rows = snap.docs.map((d) => d.data() as PublishedNovelSummary);
    return rows.sort(
      (a, b) => (b.updatedAt?.toMillis?.() ?? 0) - (a.updatedAt?.toMillis?.() ?? 0),
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fetchPublishedNovelScenesIndex(
  novelId: string,
): Promise<PublishedSceneItem[]> {
  const scenesPath = `novels/${novelId}/scenes`;
  try {
    const scenesSnap = await getDocs(query(collection(db, scenesPath), limit(100)));
    const items = scenesSnap.docs.map((d, idx) => {
      const data = d.data() as Partial<VNScene> & { order?: number };
      return {
        id: data.id || d.id,
        order: typeof data.order === 'number' ? data.order : idx,
        title: data.title || `Babak ${idx + 1}`,
        chapterId: data.chapterId || undefined,
        backgroundId: data.backgroundId || '',
        lineCount: Array.isArray(data.lines) ? data.lines.length : 0,
        isEnding: Boolean(data.isEnding),
        endingTitle: data.endingTitle || undefined,
      };
    });
    items.sort((a, b) => a.order - b.order);
    return items;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, scenesPath);
  }
}

export async function fetchPublishedNovelFull(novelId: string): Promise<{
  summary: PublishedNovelSummary;
  project: VNProject;
} | null> {
  const novelPath = `novels/${novelId}`;
  try {
    const novelSnap = await getDoc(doc(db, 'novels', novelId));
    if (!novelSnap.exists()) return null;
    const summary = novelSnap.data() as PublishedNovelSummary;

    const scenesPath = `novels/${novelId}/scenes`;
    const scenesSnap = await getDocs(query(collection(db, scenesPath), limit(100)));

    const rawScenes = scenesSnap.docs.map((d) => d.data() as VNScene & { order?: number });
    rawScenes.sort((a, b) => (a.order ?? 0) - (b.order ?? 0));

    const scenes: VNScene[] = rawScenes.map((s) => ({
      id: s.id,
      title: s.title,
      chapterId: s.chapterId || undefined,
      backgroundId: s.backgroundId,
      backgroundFilter: s.backgroundFilter,
      transition: s.transition,
      lines: Array.isArray(s.lines) ? s.lines : [],
      choices: Array.isArray(s.choices) ? s.choices : [],
      nextSceneId: s.nextSceneId ? s.nextSceneId : null,
      isEnding: Boolean(s.isEnding),
      endingTitle: s.endingTitle || undefined,
      musicUrl: s.musicUrl || undefined,
      musicVolume:
        typeof s.musicVolume === 'number' && Number.isFinite(s.musicVolume)
          ? clampVolumePercent(s.musicVolume, DEFAULT_BGM_VOLUME)
          : undefined,
    }));

    const project: VNProject = {
      id: summary.id,
      title: summary.title,
      subtitle: summary.subtitle,
      author: summary.authorName,
      coverBackgroundId: summary.coverBackgroundId,
      coverVideoUrl: sanitizeYouTubeCoverUrl(summary.coverVideoUrl) || undefined,
      wattpadUrl: sanitizeWattpadUrl(summary.wattpadUrl) || undefined,
      startSceneId: summary.startSceneId,
      defaultBgmVolume:
        typeof summary.defaultBgmVolume === 'number' && Number.isFinite(summary.defaultBgmVolume)
          ? clampVolumePercent(summary.defaultBgmVolume, DEFAULT_BGM_VOLUME)
          : undefined,
      defaultSfxVolume:
        typeof summary.defaultSfxVolume === 'number' && Number.isFinite(summary.defaultSfxVolume)
          ? clampVolumePercent(summary.defaultSfxVolume, DEFAULT_SFX_VOLUME)
          : undefined,
      defaultVoiceVolume:
        typeof summary.defaultVoiceVolume === 'number' &&
        Number.isFinite(summary.defaultVoiceVolume)
          ? clampVolumePercent(summary.defaultVoiceVolume, DEFAULT_VOICE_VOLUME)
          : undefined,
      defaultVoiceAdvanceMode: isVoiceAdvanceMode(summary.defaultVoiceAdvanceMode)
        ? summary.defaultVoiceAdvanceMode
        : undefined,
      chapters: Array.isArray(summary.chapters) ? summary.chapters : [],
      characters: summary.characters ?? [],
      backgrounds: summary.backgrounds ?? [],
      scenes,
      updatedAt: summary.updatedAt?.toDate?.()?.toISOString?.() ?? new Date().toISOString(),
    };

    return { summary, project };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, novelPath);
  }
}

export async function deletePublishedNovel(novelId: string): Promise<void> {
  const user = auth.currentUser;
  if (!isOwnerUser(user)) {
    throw new Error('Hanya pemilik Narra Story yang dapat menghapus publikasi.');
  }

  const novelPath = `novels/${novelId}`;
  try {
    const scenesSnap = await getDocs(collection(db, 'novels', novelId, 'scenes'));
    const batch = writeBatch(db);
    scenesSnap.forEach((docSnap) => {
      batch.delete(docSnap.ref);
    });
    batch.delete(doc(db, 'novels', novelId));
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, novelPath);
  }
}

export async function hasUserLikedNovel(novelId: string, uid: string): Promise<boolean> {
  const path = `novels/${novelId}/likes/${uid}`;
  try {
    const snap = await getDoc(doc(db, 'novels', novelId, 'likes', uid));
    return snap.exists();
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

/**
 * Checks which of the provided novel IDs the signed-in user has already liked.
 * Uses single-document getDoc calls per novel (respecting allow list: false on /likes).
 */
export async function fetchUserLikedNovelIds(
  novelIds: string[],
  uid: string,
): Promise<Set<string>> {
  const uniqueIds = Array.from(new Set(novelIds)).slice(0, 24);
  if (uniqueIds.length === 0) return new Set();

  const results = await Promise.all(
    uniqueIds.map(async (novelId) => {
      try {
        const snap = await getDoc(doc(db, 'novels', novelId, 'likes', uid));
        return snap.exists() ? novelId : null;
      } catch {
        return null;
      }
    }),
  );

  return new Set(results.filter((id): id is string => Boolean(id)));
}

export interface ToggleLikeResult {
  liked: boolean;
  delta: -1 | 0 | 1;
}

export async function toggleNovelLike(
  novelId: string,
  expectedCurrentlyLiked?: boolean,
): Promise<ToggleLikeResult> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Silakan masuk dengan Google untuk menyukai novel.');
  }

  const likePath = `novels/${novelId}/likes/${user.uid}`;
  const novelRef = doc(db, 'novels', novelId);
  const likeRef = doc(db, 'novels', novelId, 'likes', user.uid);

  try {
    const existingSnap = await getDoc(likeRef);
    const alreadyLiked = existingSnap.exists();

    // If user just signed in to like a story they had already liked previously, keep it liked cleanly
    if (expectedCurrentlyLiked === false && alreadyLiked) {
      return { liked: true, delta: 0 };
    }
    if (expectedCurrentlyLiked === true && !alreadyLiked) {
      return { liked: false, delta: 0 };
    }

    const batch = writeBatch(db);
    if (alreadyLiked) {
      batch.delete(likeRef);
      batch.update(novelRef, { likesCount: increment(-1) });
      await batch.commit();
      return { liked: false, delta: -1 };
    } else {
      batch.set(likeRef, {
        userId: user.uid,
        novelId,
        createdAt: serverTimestamp(),
      });
      batch.update(novelRef, { likesCount: increment(1) });
      await batch.commit();
      return { liked: true, delta: 1 };
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, likePath);
  }
}
