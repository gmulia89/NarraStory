import {
  resolveCharacterImage,
  type VNProject,
  type VNScene,
} from '../types/vn';
import {
  getAudioPlaybackCandidates,
  getGoogleDriveFallbackUrl,
  resolvePlayableImageUrl,
} from './imageUrl';
import { extractYouTubeVideoId } from './youtube';

export interface SceneAssetBundle {
  images: string[];
  audioUrls: string[];
}

export interface ScenePreloadProgress {
  loaded: number;
  total: number;
  percent: number;
  hasAudio: boolean;
  label: string;
}

const MAX_HELD_IMAGES = 120;
const loadedImagesCache = new Set<string>();
const loadedAudioCache = new Set<string>();
const preloadedImageHolders = new Map<string, HTMLImageElement>();
const inflightImages = new Map<string, Promise<void>>();
const inflightAudios = new Map<string, Promise<void>>();

function holdPreloadedImage(url: string, img: HTMLImageElement) {
  if (preloadedImageHolders.size >= MAX_HELD_IMAGES && !preloadedImageHolders.has(url)) {
    const oldestKey = preloadedImageHolders.keys().next().value;
    if (oldestKey) {
      preloadedImageHolders.delete(oldestKey);
    }
  }
  preloadedImageHolders.set(url, img);
}

export function collectSceneAssets(project: VNProject, scene: VNScene): SceneAssetBundle {
  const imageSet = new Set<string>();
  const audioSet = new Set<string>();

  const addImage = (rawUrl: string | undefined | null) => {
    const resolved = resolvePlayableImageUrl(rawUrl ?? '');
    if (resolved) {
      imageSet.add(resolved);
    }
  };

  // 1. Scene background (with project default fallback)
  const bg =
    project.backgrounds.find((b) => b.id === scene.backgroundId) ??
    project.backgrounds[0] ??
    null;
  addImage(bg?.imageUrl);

  // 2. Per-dialogue custom backgrounds, featured photos (non-YouTube), and character sprites/expressions
  for (const line of scene.lines) {
    if (line.customBackgroundUrl?.trim()) {
      addImage(line.customBackgroundUrl);
    }
    if (line.featuredImageUrl?.trim() && !extractYouTubeVideoId(line.featuredImageUrl)) {
      addImage(line.featuredImageUrl);
    }
    for (const sc of line.stageCharacters) {
      const charObj = project.characters.find((c) => c.id === sc.characterId);
      if (!charObj) continue;
      const { url } = resolveCharacterImage(charObj, sc.expression);
      addImage(url);
    }
    const rawVoice = line.voiceUrl?.trim() ?? '';
    if (rawVoice && getAudioPlaybackCandidates(rawVoice).length > 0) {
      audioSet.add(rawVoice);
    }
  }

  // 3. Scene BGM audio track
  const rawMusic = scene.musicUrl?.trim() ?? '';
  if (rawMusic && getAudioPlaybackCandidates(rawMusic).length > 0) {
    audioSet.add(rawMusic);
  }

  return {
    images: Array.from(imageSet),
    audioUrls: Array.from(audioSet),
  };
}

export function isScenePreloaded(project: VNProject, scene: VNScene): boolean {
  const { images, audioUrls } = collectSceneAssets(project, scene);
  return (
    images.every((url) => loadedImagesCache.has(url)) &&
    audioUrls.every((url) => loadedAudioCache.has(url))
  );
}

export function preloadImageUrl(url: string, timeoutMs = 7000): Promise<void> {
  if (!url || typeof window === 'undefined') return Promise.resolve();
  if (loadedImagesCache.has(url)) return Promise.resolve();

  const existing = inflightImages.get(url);
  if (existing) return existing;

  const promise = new Promise<void>((resolve) => {
    let settled = false;
    let triedFallback = false;
    const img = new Image();
    img.referrerPolicy = 'no-referrer';

    const finish = (markLoaded: boolean) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      img.onload = null;
      img.onerror = null;
      if (markLoaded) {
        loadedImagesCache.add(url);
        holdPreloadedImage(url, img);
      }
      inflightImages.delete(url);
      resolve();
    };

    const timer = window.setTimeout(() => {
      finish(false);
    }, timeoutMs);

    img.onload = () => {
      if (typeof img.decode === 'function') {
        void img.decode().catch(() => {
          // Decode hint failed; image is still loaded
        }).finally(() => finish(true));
      } else {
        finish(true);
      }
    };

    img.onerror = () => {
      if (!triedFallback) {
        const fallback = getGoogleDriveFallbackUrl(img.src || url);
        if (fallback && fallback !== img.src) {
          triedFallback = true;
          img.src = fallback;
          return;
        }
      }
      finish(false);
    };

    img.src = url;
    if (img.complete && img.naturalWidth > 0) {
      finish(true);
    }
  });

  inflightImages.set(url, promise);
  return promise;
}

export function preloadAudioUrl(rawUrl: string, timeoutMs = 7000): Promise<void> {
  const trimmed = rawUrl.trim();
  if (!trimmed || typeof window === 'undefined') return Promise.resolve();
  if (loadedAudioCache.has(trimmed)) return Promise.resolve();

  const existing = inflightAudios.get(trimmed);
  if (existing) return existing;

  const candidates = getAudioPlaybackCandidates(trimmed);
  if (candidates.length === 0) return Promise.resolve();

  const promise = new Promise<void>((resolve) => {
    let settled = false;
    let candidateIdx = 0;
    const audio = new Audio();
    audio.preload = 'auto';

    const cleanup = () => {
      audio.removeEventListener('canplaythrough', onReady);
      audio.removeEventListener('canplay', onReady);
      audio.removeEventListener('loadeddata', onLoadedData);
      audio.removeEventListener('error', onError);
      try {
        audio.pause();
        audio.removeAttribute('src');
        audio.load();
      } catch {
        // Ignore cleanup errors
      }
    };

    const finish = (markLoaded: boolean) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      cleanup();
      if (markLoaded) {
        loadedAudioCache.add(trimmed);
      }
      inflightAudios.delete(trimmed);
      resolve();
    };

    const onReady = () => finish(true);
    const onLoadedData = () => {
      // On mobile browsers where canplaythrough may be deferred until interaction,
      // loadeddata confirms the track header & initial frames are buffered.
      if (audio.readyState >= 2) {
        finish(true);
      }
    };
    const onError = () => {
      if (candidateIdx + 1 < candidates.length) {
        candidateIdx += 1;
        audio.src = candidates[candidateIdx];
        audio.load();
      } else {
        finish(false);
      }
    };

    const timer = window.setTimeout(() => {
      finish(false);
    }, timeoutMs);

    audio.addEventListener('canplaythrough', onReady);
    audio.addEventListener('canplay', onReady);
    audio.addEventListener('loadeddata', onLoadedData);
    audio.addEventListener('error', onError);

    audio.src = candidates[0];
    audio.load();
  });

  inflightAudios.set(trimmed, promise);
  return promise;
}

export async function preloadSceneAssets(
  project: VNProject,
  scene: VNScene,
  options?: {
    onProgress?: (progress: ScenePreloadProgress) => void;
    signal?: AbortSignal;
    timeoutMs?: number;
  },
): Promise<void> {
  const { images, audioUrls } = collectSceneAssets(project, scene);
  const timeoutMs = options?.timeoutMs ?? 7000;
  const hasAudio = audioUrls.length > 0;
  const total = images.length + audioUrls.length;

  if (total === 0) {
    options?.onProgress?.({
      loaded: 0,
      total: 0,
      percent: 100,
      hasAudio: false,
      label: 'Siap dimainkan',
    });
    return;
  }

  let loaded =
    images.filter((u) => loadedImagesCache.has(u)).length +
    audioUrls.filter((u) => loadedAudioCache.has(u)).length;

  const emitProgress = (label: string) => {
    if (options?.signal?.aborted) return;
    const percent = Math.min(100, Math.round((loaded / total) * 100));
    options?.onProgress?.({
      loaded,
      total,
      percent,
      hasAudio,
      label,
    });
  };

  if (loaded >= total) {
    emitProgress('Aset siap');
    return;
  }

  const pendingImages = images.filter((u) => !loadedImagesCache.has(u));
  const pendingAudios = audioUrls.filter((u) => !loadedAudioCache.has(u));

  emitProgress(
    pendingImages.length > 0 && pendingAudios.length > 0
      ? 'Menyiapkan gambar & audio babak...'
      : pendingAudios.length > 0
        ? 'Menyiapkan audio & suara babak...'
        : 'Menyiapkan gambar latar & karakter...',
  );

  const tasks: Promise<void>[] = [
    ...pendingImages.map((imgUrl) =>
      preloadImageUrl(imgUrl, timeoutMs).finally(() => {
        loaded += 1;
        emitProgress(
          loaded < total
            ? pendingAudios.length > 0
              ? 'Menyiapkan gambar & audio babak...'
              : 'Menyiapkan gambar babak...'
            : 'Hampir siap...',
        );
      }),
    ),
    ...pendingAudios.map((audioUrl) =>
      preloadAudioUrl(audioUrl, timeoutMs).finally(() => {
        loaded += 1;
        emitProgress(loaded < total ? 'Menyiapkan audio & suara babak...' : 'Hampir siap...');
      }),
    ),
  ];

  await Promise.all(tasks);
}

export function preloadUpcomingScenes(project: VNProject, currentScene: VNScene): void {
  const nextIds = new Set<string>();
  if (currentScene.nextSceneId) {
    nextIds.add(currentScene.nextSceneId);
  }
  for (const choice of currentScene.choices.slice(0, 2)) {
    if (choice.targetSceneId) {
      nextIds.add(choice.targetSceneId);
    }
  }
  nextIds.delete(currentScene.id);

  for (const id of nextIds) {
    const target = project.scenes.find((s) => s.id === id);
    if (!target || isScenePreloaded(project, target)) continue;
    void preloadSceneAssets(project, target, { timeoutMs: 8000 });
  }
}
