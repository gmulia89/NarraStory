import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  ArrowLeft,
  BookOpen,
  Check,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  FolderOpen,
  Heart,
  ListOrdered,
  Loader2,
  Music,
  Pause,
  Play,
  RotateCcw,
  Save,
  SkipBack,
  Video,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  BGM_VOICE_DUCK_FACTOR,
  countCoverCharacters,
  groupScenesByChapter,
  resolveSceneBgmVolume,
  type VNBacklogEntry,
  type VNChoice,
  type VNProject,
  type VNSaveSlot,
} from '../types/vn';
import { VNStage, type TextSpeed, type VNStageHandle } from './VNStage';
import { vnSound } from '../utils/soundFx';
import {
  isScenePreloaded,
  preloadSceneAssets,
  preloadUpcomingScenes,
} from '../utils/assetPreloader';
import { signInWithGoogle } from '../firebase';
import {
  buildShareUrl,
  hasIpReadNovel,
  hasUserLikedNovel,
  MIN_READ_DIALOGS,
  MIN_READ_SECONDS,
  recordNovelRead,
  recordNovelVisit,
  toggleNovelLike,
  type PublishedNovelSummary,
} from '../services/novelCloudService';
import {
  diagnoseAudioFailure,
  getAudioPlaybackCandidates,
  getGoogleDriveFallbackUrl,
  resolvePlayableImageUrl,
} from '../utils/imageUrl';
import {
  extractYouTubeVideoId,
  getYouTubeEmbedUrl,
  getYouTubeThumbnailUrl,
} from '../utils/youtube';
import { getSafeWattpadUrl } from '../utils/wattpad';

type PlayerState = 'TITLE_MENU' | 'PLAYING' | 'ENDING';

interface VNPlayerProps {
  project: VNProject;
  initialSceneId?: string;
  startImmediately?: boolean;
  saveSlots: (VNSaveSlot | null)[];
  onSaveSlot: (slotIndex: number, slot: VNSaveSlot) => void;
  onOpenEditor?: (sceneId?: string) => void;
  publishedSummary?: PublishedNovelSummary | null;
  currentUser?: User | null;
  isOwner?: boolean;
  onBackToGallery?: () => void;
}

const SPEED_LABELS: Record<TextSpeed, string> = {
  slow: 'Lambat',
  normal: 'Normal',
  fast: 'Cepat',
  instant: 'Instan',
};

const SPEED_ORDER: TextSpeed[] = ['normal', 'fast', 'instant', 'slow'];

export function VNPlayer({
  project,
  initialSceneId,
  startImmediately = false,
  saveSlots,
  onSaveSlot,
  onOpenEditor,
  publishedSummary = null,
  currentUser = null,
  isOwner = false,
  onBackToGallery,
}: VNPlayerProps) {
  const startId = initialSceneId || project.startSceneId || project.scenes[0]?.id || '';

  const [gameState, setGameState] = useState<PlayerState>(
    startImmediately ? 'PLAYING' : 'TITLE_MENU',
  );
  const stageRef = useRef<VNStageHandle>(null);
  const [currentSceneId, setCurrentSceneId] = useState<string>(startId);
  const [lineIndex, setLineIndex] = useState<number>(0);
  const [showChoices, setShowChoices] = useState<boolean>(false);
  const [backlog, setBacklog] = useState<VNBacklogEntry[]>([]);
  const [choicesMade, setChoicesMade] = useState<number>(0);

  // Published reader interaction & IP-based counter states
  const [liked, setLiked] = useState(false);
  const [likesCount, setLikesCount] = useState<number>(publishedSummary?.likesCount ?? 0);
  const [visitCount, setVisitCount] = useState<number>(publishedSummary?.visitCount ?? 0);
  const [readCount, setReadCount] = useState<number>(publishedSummary?.readCount ?? 0);
  const [readQualified, setReadQualified] = useState(false);
  const [activeReadSeconds, setActiveReadSeconds] = useState(0);
  const viewedBeatsRef = useRef<Set<string>>(new Set());
  const visitedScenesRef = useRef<Set<string>>(new Set());
  const readSubmittedRef = useRef(false);
  const readSubmitInFlightRef = useRef(false);
  const activeNovelIdRef = useRef<string | null>(publishedSummary?.id ?? null);
  const toastTimerRef = useRef<number | null>(null);
  const copyTimerRef = useRef<number | null>(null);
  const [likeBusy, setLikeBusy] = useState(false);
  const [linkCopied, setLinkCopied] = useState(false);

  // Player utility states
  const [hideUi, setHideUi] = useState(false);
  const [autoPlay, setAutoPlay] = useState(false);
  const [textSpeed, setTextSpeed] = useState<TextSpeed>('normal');
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [voiceOverActive, setVoiceOverActive] = useState(false);
  const [musicPausedByUser, setMusicPausedByUser] = useState(false);
  const [musicPlaying, setMusicPlaying] = useState(false);
  const [musicError, setMusicError] = useState<string | null>(null);
  const [showBacklog, setShowBacklog] = useState(false);
  const [showChaptersModal, setShowChaptersModal] = useState(false);
  const [chapterFilter, setChapterFilter] = useState<string>('all');
  const [showCoverVideo, setShowCoverVideo] = useState(false);
  const [saveModalMode, setSaveModalMode] = useState<'save' | 'load' | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  // Smart per-scene asset preloading state
  const [readySceneId, setReadySceneId] = useState<string | null>(null);
  const [scenePreload, setScenePreload] = useState<{
    sceneId: string;
    sceneTitle: string;
    loaded: number;
    total: number;
    percent: number;
    label: string;
    allowSkip: boolean;
  } | null>(null);
  const preloadAbortRef = useRef<AbortController | null>(null);

  const bgmAudioRef = useRef<HTMLAudioElement | null>(null);
  const bgmSessionRef = useRef<number>(0);
  const bgmTrackKeyRef = useRef<string>('');
  const bgmCandidatesRef = useRef<string[]>([]);
  const bgmCandidateIdxRef = useRef<number>(0);
  const musicPausedByUserRef = useRef<boolean>(false);
  const gameStateRef = useRef<PlayerState>(gameState);

  useEffect(() => {
    musicPausedByUserRef.current = musicPausedByUser;
  }, [musicPausedByUser]);

  useEffect(() => {
    gameStateRef.current = gameState;
  }, [gameState]);

  const currentScene = useMemo(
    () => project.scenes.find((s) => s.id === currentSceneId) ?? project.scenes[0] ?? null,
    [project.scenes, currentSceneId],
  );

  const projectChapters = useMemo(() => project.chapters ?? [], [project.chapters]);

  const chapterGroups = useMemo(
    () => groupScenesByChapter(project.scenes, projectChapters),
    [project.scenes, projectChapters],
  );

  const currentChapter = useMemo(
    () =>
      currentScene?.chapterId
        ? projectChapters.find((ch) => ch.id === currentScene.chapterId) ?? null
        : null,
    [currentScene?.chapterId, projectChapters],
  );

  const currentLine = currentScene?.lines[lineIndex] ?? null;

  const coverBg = useMemo(
    () =>
      project.backgrounds.find((b) => b.id === project.coverBackgroundId) ??
      project.backgrounds[0] ??
      null,
    [project.backgrounds, project.coverBackgroundId],
  );

  const coverYoutubeId = useMemo(
    () => extractYouTubeVideoId(project.coverVideoUrl),
    [project.coverVideoUrl],
  );

  const wattpadUrl = useMemo(
    () => getSafeWattpadUrl(project.wattpadUrl || publishedSummary?.wattpadUrl),
    [project.wattpadUrl, publishedSummary?.wattpadUrl],
  );

  useEffect(() => {
    if (gameState !== 'TITLE_MENU') {
      setShowCoverVideo(false);
    }
  }, [gameState, project.id]);

  const notify = useCallback((msg: string) => {
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    setToastMsg(msg);
    toastTimerRef.current = window.setTimeout(() => {
      toastTimerRef.current = null;
      setToastMsg((prev) => (prev === msg ? null : prev));
    }, 2200);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    vnSound.setEnabled(soundEnabled);
  }, [soundEnabled]);

  useEffect(() => {
    return vnSound.subscribeVoiceActive((active) => {
      setVoiceOverActive(active);
    });
  }, []);

  const activeSceneMusicUrl = (currentScene?.musicUrl ?? '').trim();
  const hasSceneMusic = activeSceneMusicUrl.length > 0;
  const baseBgmVolume = useMemo(
    () => resolveSceneBgmVolume(project, currentScene) / 100,
    [project, currentScene],
  );
  const effectiveBgmVolume = useMemo(
    () =>
      voiceOverActive
        ? Math.max(0, Math.min(1, baseBgmVolume * BGM_VOICE_DUCK_FACTOR))
        : baseBgmVolume,
    [baseBgmVolume, voiceOverActive],
  );

  const currentSceneKey = currentScene ? `${project.id}::${currentScene.id}` : null;

  // Determine synchronously if current scene assets need preloading before showing stage
  const isWaitingForAssets = Boolean(
    gameState === 'PLAYING' &&
      currentScene &&
      currentSceneKey &&
      readySceneId !== currentSceneKey &&
      !isScenePreloaded(project, currentScene),
  );

  const handleSkipPreload = useCallback(() => {
    preloadAbortRef.current?.abort();
    preloadAbortRef.current = null;
    if (currentSceneKey) {
      setReadySceneId(currentSceneKey);
    }
    setScenePreload(null);
  }, [currentSceneKey]);

  // Preload active scene images + BGM before revealing stage, then silently warm up upcoming scenes
  useEffect(() => {
    preloadAbortRef.current?.abort();
    preloadAbortRef.current = null;

    if (gameState !== 'PLAYING' || !currentScene || !currentSceneKey) {
      setScenePreload(null);
      return;
    }

    if (readySceneId === currentSceneKey || isScenePreloaded(project, currentScene)) {
      setReadySceneId(currentSceneKey);
      setScenePreload(null);
      preloadUpcomingScenes(project, currentScene);
      return;
    }

    const controller = new AbortController();
    preloadAbortRef.current = controller;

    setScenePreload({
      sceneId: currentScene.id,
      sceneTitle: currentScene.title,
      loaded: 0,
      total: 1,
      percent: 8,
      label: 'Menyiapkan gambar & musik latar...',
      allowSkip: false,
    });

    const skipTimer = window.setTimeout(() => {
      if (!controller.signal.aborted) {
        setScenePreload((prev) =>
          prev && prev.sceneId === currentScene.id ? { ...prev, allowSkip: true } : prev,
        );
      }
    }, 3800);

    void preloadSceneAssets(project, currentScene, {
      signal: controller.signal,
      timeoutMs: 7000,
      onProgress: (progress) => {
        if (controller.signal.aborted) return;
        setScenePreload((prev) => ({
          sceneId: currentScene.id,
          sceneTitle: currentScene.title,
          loaded: progress.loaded,
          total: progress.total,
          percent: Math.max(8, progress.percent),
          label: progress.label,
          allowSkip: prev?.allowSkip ?? false,
        }));
      },
    }).finally(() => {
      window.clearTimeout(skipTimer);
      if (controller.signal.aborted) return;
      setReadySceneId(currentSceneKey);
      setScenePreload(null);
      preloadUpcomingScenes(project, currentScene);
    });

    return () => {
      window.clearTimeout(skipTimer);
      controller.abort();
    };
  }, [gameState, currentScene, currentSceneKey, project, readySceneId]);

  const disposeBgmAudio = useCallback(() => {
    bgmSessionRef.current += 1;
    const prev = bgmAudioRef.current;
    bgmAudioRef.current = null;
    if (prev) {
      prev.pause();
      prev.removeAttribute('src');
      prev.load();
    }
  }, []);

  // Cleanup BGM audio on unmount
  useEffect(() => {
    return () => {
      disposeBgmAudio();
    };
  }, [disposeBgmAudio]);

  // Keep live BGM audio volume synchronized with creator's per-scene / default novel volume
  useEffect(() => {
    if (bgmAudioRef.current) {
      bgmAudioRef.current.volume = effectiveBgmVolume;
    }
  }, [effectiveBgmVolume]);

  // Synchronize per-scene background music with gameState, active scene, and user Pause/Play preference
  useEffect(() => {
    if (gameState !== 'PLAYING' || !activeSceneMusicUrl) {
      if (bgmAudioRef.current) {
        bgmAudioRef.current.pause();
      }
      if (!activeSceneMusicUrl) {
        disposeBgmAudio();
        bgmTrackKeyRef.current = '';
        setMusicError(null);
      }
      setMusicPlaying(false);
      return;
    }

    const candidates = getAudioPlaybackCandidates(activeSceneMusicUrl);
    if (candidates.length === 0) {
      setMusicPlaying(false);
      return;
    }

    const isSameTrackAlreadyLoaded =
      bgmTrackKeyRef.current === activeSceneMusicUrl && Boolean(bgmAudioRef.current);

    // Wait until scene preloading finishes before starting a brand-new BGM track
    if (isWaitingForAssets && !isSameTrackAlreadyLoaded) {
      if (bgmAudioRef.current) {
        bgmAudioRef.current.pause();
      }
      setMusicPlaying(false);
      return;
    }

    if (!isSameTrackAlreadyLoaded) {
      disposeBgmAudio();
      const sessionId = ++bgmSessionRef.current;
      bgmTrackKeyRef.current = activeSceneMusicUrl;
      bgmCandidatesRef.current = candidates;
      bgmCandidateIdxRef.current = 0;
      setMusicError(null);

      const audio = new Audio();
      audio.loop = true;
      audio.volume = effectiveBgmVolume;
      audio.preload = 'auto';

      audio.addEventListener('playing', () => {
        if (bgmSessionRef.current !== sessionId) return;
        setMusicPlaying(true);
        setMusicError(null);
      });
      audio.addEventListener('pause', () => {
        if (bgmSessionRef.current !== sessionId) return;
        setMusicPlaying(false);
      });
      audio.addEventListener('error', () => {
        if (bgmSessionRef.current !== sessionId) return;
        const nextIdx = bgmCandidateIdxRef.current + 1;
        if (nextIdx < bgmCandidatesRef.current.length) {
          bgmCandidateIdxRef.current = nextIdx;
          audio.src = bgmCandidatesRef.current[nextIdx];
          audio.load();
          if (!musicPausedByUserRef.current && gameStateRef.current === 'PLAYING') {
            void audio.play().catch(() => {
              // Wait for candidate resolution or next interaction
            });
          }
        } else {
          setMusicPlaying(false);
          void diagnoseAudioFailure(activeSceneMusicUrl).then((msg) => {
            if (bgmSessionRef.current === sessionId) {
              setMusicError(msg);
            }
          });
        }
      });

      audio.src = candidates[0];
      audio.load();
      bgmAudioRef.current = audio;
    }

    const audio = bgmAudioRef.current;
    if (!audio) return;
    audio.volume = effectiveBgmVolume;

    if (musicPausedByUser) {
      audio.pause();
      setMusicPlaying(false);
    } else {
      void audio.play().catch(() => {
        // Autoplay blocked prior to first gesture — will resume on next interaction or Play click
        setMusicPlaying(false);
      });
    }
  }, [
    gameState,
    activeSceneMusicUrl,
    musicPausedByUser,
    isWaitingForAssets,
    effectiveBgmVolume,
    disposeBgmAudio,
  ]);

  // If autoplay was initially blocked before first click, start BGM smoothly on user interaction
  const ensureMusicStartedIfAllowed = useCallback(() => {
    if (
      gameStateRef.current === 'PLAYING' &&
      !musicPausedByUserRef.current &&
      bgmAudioRef.current &&
      bgmTrackKeyRef.current &&
      bgmAudioRef.current.paused
    ) {
      void bgmAudioRef.current.play().catch(() => {
        // Ignore if still blocked or errored
      });
    }
  }, []);

  const handleToggleMusic = useCallback(() => {
    if (!activeSceneMusicUrl) return;
    if (musicPlaying) {
      setMusicPausedByUser(true);
      bgmAudioRef.current?.pause();
      setMusicPlaying(false);
    } else {
      setMusicPausedByUser(false);
      setMusicError(null);
      const audio = bgmAudioRef.current;
      if (audio) {
        if ((!audio.src || audio.error) && bgmCandidatesRef.current.length > 0) {
          bgmCandidateIdxRef.current = 0;
          audio.src = bgmCandidatesRef.current[0];
          audio.load();
        }
        void audio.play().catch(() => {
          void diagnoseAudioFailure(activeSceneMusicUrl).then((msg) => {
            notify(msg);
          });
        });
      }
    }
  }, [activeSceneMusicUrl, musicPlaying, notify]);

  const recordLineToBacklog = useCallback(
    (sceneId: string, idx: number) => {
      const sc = project.scenes.find((s) => s.id === sceneId);
      const ln = sc?.lines[idx];
      if (!sc || !ln) return;
      const char = ln.speakerId
        ? project.characters.find((c) => c.id === ln.speakerId)
        : null;
      const speakerName = ln.speakerAlias?.trim() || char?.name || null;
      setBacklog((prev) => {
        const last = prev[prev.length - 1];
        if (last && last.id === `${sc.id}-${ln.id}-${idx}`) return prev;
        return [
          ...prev.slice(-79),
          {
            id: `${sc.id}-${ln.id}-${idx}`,
            sceneTitle: sc.title,
            speakerName,
            speakerColor: char?.color,
            text: ln.text,
          },
        ];
      });
    },
    [project.scenes, project.characters],
  );

  useEffect(() => {
    if (gameState === 'PLAYING' && currentScene && currentLine) {
      recordLineToBacklog(currentScene.id, lineIndex);
    }
  }, [gameState, currentScene, currentLine, lineIndex, recordLineToBacklog]);

  const startNewGame = useCallback(
    (targetSceneId?: string) => {
      const id = targetSceneId || project.startSceneId || project.scenes[0]?.id || '';
      setCurrentSceneId(id);
      setLineIndex(0);
      setShowChoices(false);
      setBacklog([]);
      setChoicesMade(0);
      setHideUi(false);
      setAutoPlay(false);
      setGameState('PLAYING');
      if (soundEnabled) vnSound.playChoice();
    },
    [project.startSceneId, project.scenes, soundEnabled],
  );

  const handleAdvance = useCallback(() => {
    ensureMusicStartedIfAllowed();
    if (!currentScene) return;

    // Next dialogue line within current scene
    if (lineIndex + 1 < currentScene.lines.length) {
      setLineIndex((prev) => prev + 1);
      return;
    }

    // Reached last line of scene -> show choices if available
    if (currentScene.choices.length > 0) {
      setShowChoices(true);
      setAutoPlay(false);
      return;
    }

    // Or jump to linked next scene
    if (currentScene.nextSceneId) {
      const targetExists = project.scenes.some((s) => s.id === currentScene.nextSceneId);
      if (targetExists) {
        setCurrentSceneId(currentScene.nextSceneId);
        setLineIndex(0);
        setShowChoices(false);
        return;
      }
    }

    // Otherwise story reaches ending
    setAutoPlay(false);
    setGameState('ENDING');
    if (soundEnabled) vnSound.playEnding();
  }, [currentScene, lineIndex, project.scenes, soundEnabled, ensureMusicStartedIfAllowed]);

  const handleStepBack = useCallback(() => {
    if (showChoices) {
      setShowChoices(false);
      return;
    }
    if (lineIndex > 0) {
      setLineIndex((prev) => prev - 1);
    }
  }, [showChoices, lineIndex]);

  const handleSelectChoice = useCallback(
    (choice: VNChoice) => {
      const target = project.scenes.find((s) => s.id === choice.targetSceneId);
      setChoicesMade((c) => c + 1);
      setBacklog((prev) => [
        ...prev,
        {
          id: `choice-${Date.now()}`,
          sceneTitle: currentScene?.title ?? '',
          speakerName: 'Pilihan Kamu',
          speakerColor: '#DC4C3E',
          text: choice.label,
        },
      ]);
      setShowChoices(false);
      if (target) {
        setCurrentSceneId(target.id);
        setLineIndex(0);
      } else {
        setGameState('ENDING');
      }
    },
    [project.scenes, currentScene?.title],
  );

  const handleSaveToSlot = (slotIdx: number) => {
    if (!currentScene) return;
    const bg = project.backgrounds.find((b) => b.id === currentScene.backgroundId);
    const slot: VNSaveSlot = {
      slotId: slotIdx,
      savedAt: new Date().toLocaleString('id-ID', {
        day: '2-digit',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit',
      }),
      sceneId: currentScene.id,
      sceneTitle: currentScene.title,
      lineIndex,
      previewText: currentLine?.text.slice(0, 90) || currentScene.title,
      backgroundUrl: bg?.imageUrl || '',
      backlog,
    };
    onSaveSlot(slotIdx, slot);
    setSaveModalMode(null);
    notify(`Progres tersimpan di Slot ${slotIdx + 1}`);
  };

  const handleLoadFromSlot = (slot: VNSaveSlot) => {
    const exists = project.scenes.some((s) => s.id === slot.sceneId);
    if (!exists) {
      notify('Adegan pada simpanan ini sudah dihapus.');
      return;
    }
    setCurrentSceneId(slot.sceneId);
    setLineIndex(slot.lineIndex);
    setBacklog(slot.backlog ?? []);
    setShowChoices(false);
    setHideUi(false);
    setAutoPlay(false);
    setGameState('PLAYING');
    setSaveModalMode(null);
    if (soundEnabled) vnSound.playChoice();
    notify(`Memuat Slot ${slot.slotId + 1}`);
  };

  // Keyboard shortcuts during Playing mode
  useEffect(() => {
    if (
      gameState !== 'PLAYING' ||
      isWaitingForAssets ||
      showBacklog ||
      saveModalMode ||
      showChaptersModal
    )
      return;

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;

      if (e.key === 'h' || e.key === 'H') {
        e.preventDefault();
        setHideUi((v) => !v);
        return;
      }
      if (e.key === 'l' || e.key === 'L') {
        e.preventDefault();
        setShowBacklog(true);
        return;
      }
      if (hideUi) {
        if (e.key === 'Escape' || e.key === ' ') {
          e.preventDefault();
          setHideUi(false);
        }
        return;
      }
      if (showChoices && currentScene) {
        const num = Number(e.key);
        if (num >= 1 && num <= currentScene.choices.length) {
          e.preventDefault();
          if (soundEnabled) vnSound.playChoice();
          handleSelectChoice(currentScene.choices[num - 1]);
        }
        return;
      }
      if (e.key === ' ' || e.key === 'Enter' || e.key === 'ArrowRight') {
        e.preventDefault();
        stageRef.current?.triggerNext();
      } else if (e.key === 'ArrowLeft' || e.key === 'Backspace') {
        e.preventDefault();
        handleStepBack();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    gameState,
    isWaitingForAssets,
    showBacklog,
    saveModalMode,
    showChaptersModal,
    hideUi,
    showChoices,
    currentScene,
    soundEnabled,
    handleAdvance,
    handleStepBack,
    handleSelectChoice,
  ]);

  const hasAnySave = saveSlots.some(Boolean);
  const latestSave = useMemo(() => saveSlots.find(Boolean) ?? null, [saveSlots]);

  const isLastLineNoNext =
    currentScene &&
    lineIndex + 1 >= currentScene.lines.length &&
    currentScene.choices.length === 0 &&
    !currentScene.nextSceneId;

  const nextLabel =
    currentScene && lineIndex + 1 >= currentScene.lines.length && currentScene.choices.length > 0
      ? 'Lihat Pilihan'
      : isLastLineNoNext
        ? 'Selesai'
        : 'Lanjut';

  useEffect(() => {
    setLikesCount(publishedSummary?.likesCount ?? 0);
    setVisitCount(publishedSummary?.visitCount ?? 0);
    setReadCount(publishedSummary?.readCount ?? 0);
    setActiveReadSeconds(0);
    setReadQualified(false);
    viewedBeatsRef.current = new Set();
    visitedScenesRef.current = new Set();
    readSubmittedRef.current = false;
    readSubmitInFlightRef.current = false;
    activeNovelIdRef.current = publishedSummary?.id ?? null;

    if (!publishedSummary) return;

    let active = true;

    // 1. Record per-IP daily visit when opening a published novel
    recordNovelVisit(publishedSummary.id).then((res) => {
      if (active && res.counted) {
        setVisitCount((c) => c + 1);
      }
    });

    // 2. Check if this IP already counted as a qualified read for this novel
    hasIpReadNovel(publishedSummary.id).then((already) => {
      if (active && already) {
        readSubmittedRef.current = true;
        setReadQualified(true);
      }
    });

    return () => {
      active = false;
    };
  }, [publishedSummary]);

  // Track active reading seconds while playing and tab is visible
  useEffect(() => {
    if (!publishedSummary || gameState !== 'PLAYING' || readSubmittedRef.current) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        setActiveReadSeconds((sec) => sec + 1);
      }
    }, 1000);
    return () => window.clearInterval(timer);
  }, [publishedSummary, gameState, readQualified]);

  // Track viewed dialogue lines & scene progression
  useEffect(() => {
    if (!publishedSummary || (gameState !== 'PLAYING' && gameState !== 'ENDING')) return;
    if (currentScene) {
      visitedScenesRef.current.add(currentScene.id);
      viewedBeatsRef.current.add(`${currentScene.id}:${lineIndex}`);
    }
  }, [publishedSummary, gameState, currentScene, lineIndex]);

  // Trigger qualified read counter once min reading time (15s) & progress (3+ dialogs or 2+ scenes/ending) are met
  useEffect(() => {
    if (!publishedSummary || readSubmittedRef.current || readSubmitInFlightRef.current) return;
    const beats = viewedBeatsRef.current.size;
    const scenesCount = visitedScenesRef.current.size;
    const reachedProgress =
      beats >= MIN_READ_DIALOGS || scenesCount >= 2 || gameState === 'ENDING';
    const reachedTime = activeReadSeconds >= MIN_READ_SECONDS;

    if (reachedTime && reachedProgress) {
      const targetNovelId = publishedSummary.id;
      readSubmitInFlightRef.current = true;
      const reportedDialogs = Math.max(MIN_READ_DIALOGS, beats);
      void recordNovelRead(targetNovelId, activeReadSeconds, reportedDialogs)
        .then((res) => {
          if (activeNovelIdRef.current !== targetNovelId) return;
          if (res.counted || res.alreadyRead) {
            readSubmittedRef.current = true;
            setReadQualified(true);
            if (res.counted) {
              setReadCount((c) => c + 1);
            }
          }
        })
        .catch(() => {
          // Allow retry on subsequent reading progress if request fails
        })
        .finally(() => {
          if (activeNovelIdRef.current === targetNovelId) {
            readSubmitInFlightRef.current = false;
          }
        });
    }
  }, [publishedSummary, activeReadSeconds, gameState, lineIndex, currentSceneId]);

  useEffect(() => {
    if (!publishedSummary || !currentUser) {
      setLiked(false);
      return;
    }
    let active = true;
    hasUserLikedNovel(publishedSummary.id, currentUser.uid)
      .then((res) => {
        if (active) setLiked(res);
      })
      .catch(() => {
        // Ignore like lookup error
      });
    return () => {
      active = false;
    };
  }, [publishedSummary, currentUser]);

  const handleToggleLike = async () => {
    if (!publishedSummary || likeBusy) return;
    setLikeBusy(true);
    try {
      if (!currentUser) {
        await signInWithGoogle();
      }
      const res = await toggleNovelLike(publishedSummary.id, liked);
      setLiked(res.liked);
      if (res.delta !== 0) {
        setLikesCount((c) => Math.max(0, c + res.delta));
      }
      if (res.liked && res.delta > 0) {
        notify('Terima kasih telah menyukai cerita ini');
      }
    } catch {
      notify('Masuk dengan Google (sebagai Pembaca) untuk memberi suka.');
    } finally {
      setLikeBusy(false);
    }
  };

  const handleCopyPublishedUrl = async () => {
    if (!publishedSummary) return;
    try {
      await navigator.clipboard.writeText(buildShareUrl(publishedSummary.id));
      setLinkCopied(true);
      notify('Tautan novel disalin ke papan klip');
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => {
        copyTimerRef.current = null;
        setLinkCopied(false);
      }, 2000);
    } catch {
      // Ignore
    }
  };

  return (
    <div className="max-w-[1280px] mx-auto px-2.5 sm:px-6 py-3 sm:py-7">
      {/* Published Reader Header Bar */}
      {publishedSummary && (
        <div className="mb-3.5 flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 rounded-lg bg-[#151A23] border border-white/8">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 min-w-0 text-xs">
            {onBackToGallery && (
              <button
                type="button"
                onClick={onBackToGallery}
                className="inline-flex items-center gap-1.5 font-medium text-slate-300 hover:text-white transition-colors whitespace-nowrap shrink-0"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Galeri</span>
              </button>
            )}
            <span className="text-slate-600">·</span>
            <span className="text-slate-300 truncate">
              Oleh <strong className="text-white">{publishedSummary.authorName}</strong>
            </span>
            <span className="text-slate-600">·</span>
            <span className="text-slate-400 font-mono tabular-nums whitespace-nowrap">
              {visitCount} kunjungan · {readCount} dibaca
            </span>
            {readQualified && (
              <>
                <span className="text-slate-600">·</span>
                <span className="text-[#73C29B] whitespace-nowrap">Terhitung dibaca</span>
              </>
            )}
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {gameState === 'PLAYING' && hasSceneMusic && (
              <button
                type="button"
                onClick={handleToggleMusic}
                aria-pressed={musicPlaying}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border text-xs font-medium transition-colors whitespace-nowrap ${
                  musicPlaying
                    ? 'bg-[#DC4C3E]/18 border-[#DC4C3E]/40 text-[#F8B4AC] hover:bg-[#DC4C3E]/26'
                    : 'bg-white/8 border-transparent text-slate-200 hover:bg-white/14'
                }`}
                title={
                  musicError ||
                  (musicPlaying ? 'Jeda musik latar babak ini' : 'Putar musik latar babak ini')
                }
              >
                {musicPlaying ? (
                  <Pause className="w-3.5 h-3.5" />
                ) : (
                  <Music className="w-3.5 h-3.5 text-[#E8B86D]" />
                )}
                <span>{musicPlaying ? 'Jeda Musik' : 'Putar Musik'}</span>
              </button>
            )}

            <button
              type="button"
              disabled={likeBusy}
              aria-pressed={liked}
              onClick={() => void handleToggleLike()}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border text-xs font-medium transition-all duration-150 whitespace-nowrap disabled:opacity-60 active:scale-95 ${
                liked
                  ? 'bg-rose-500/18 border-rose-500/40 text-rose-300 hover:bg-rose-500/25'
                  : 'bg-white/8 border-transparent text-slate-200 hover:bg-white/14 hover:text-rose-300'
              }`}
              title={liked ? 'Batalkan suka' : 'Sukai cerita ini'}
            >
              <Heart
                className={`w-3.5 h-3.5 transition-transform duration-150 ${
                  liked ? 'fill-rose-500 text-rose-500 scale-110' : ''
                }`}
              />
              <span className="font-mono tabular-nums">{likesCount}</span>
              <span>{liked ? 'Disukai' : 'Suka'}</span>
            </button>

            <button
              type="button"
              onClick={() => void handleCopyPublishedUrl()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-white/8 hover:bg-white/14 text-xs font-medium text-slate-200 transition-colors whitespace-nowrap"
            >
              {linkCopied ? (
                <Check className="w-3.5 h-3.5 text-[#73C29B]" />
              ) : (
                <Copy className="w-3.5 h-3.5" />
              )}
              <span>{linkCopied ? 'Tautan Tersalin' : 'Bagikan Tautan'}</span>
            </button>

            {wattpadUrl && (
              <a
                href={wattpadUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#FF6122]/18 hover:bg-[#FF6122]/28 border border-[#FF6122]/40 text-xs font-semibold text-[#FF9B73] hover:text-white transition-colors whitespace-nowrap"
                title="Buka versi novel asli di Wattpad"
              >
                <BookOpen className="w-3.5 h-3.5" />
                <span>Wattpad</span>
                <ExternalLink className="w-3 h-3 opacity-80" />
              </a>
            )}
          </div>
        </div>
      )}

      {/* Main Cinematic 16:9 Game Frame */}
      <div className="relative rounded-xl overflow-hidden border border-white/10 bg-[#0A0D12] shadow-2xl">
        {/* TITLE MENU STATE: Clean unobstructed artwork on top on mobile (< md), cinematic 16:9 overlay on desktop (md+), with optional viewer-controlled YouTube cover embed */}
        {gameState === 'TITLE_MENU' && (
          showCoverVideo && coverYoutubeId ? (
            <div className="w-full bg-[#0A0D12]">
              <div className="relative w-full aspect-video bg-black">
                <iframe
                  src={getYouTubeEmbedUrl(coverYoutubeId, { autoplay: true })}
                  title={`Video sampul ${project.title}`}
                  className="w-full h-full border-0"
                  allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                  referrerPolicy="strict-origin-when-cross-origin"
                  allowFullScreen
                />
              </div>
              <div className="px-4 sm:px-6 py-3 bg-[#121720] border-t border-white/10 flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-white truncate">{project.title}</p>
                  <p className="text-[11px] text-slate-400">
                    Video sampul YouTube · Klik Mulai Cerita kapan saja untuk membaca novel
                  </p>
                </div>
                <div className="flex items-center gap-2 flex-wrap">
                  <button
                    type="button"
                    onClick={() => setShowCoverVideo(false)}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-white/8 hover:bg-white/15 border border-white/12 text-xs font-medium text-slate-200 transition-colors whitespace-nowrap"
                  >
                    <X className="w-3.5 h-3.5" />
                    <span>Kembali ke Sampul</span>
                  </button>
                  {project.scenes.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setShowCoverVideo(false);
                        setChapterFilter('all');
                        setShowChaptersModal(true);
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-white/8 hover:bg-white/15 border border-white/12 text-xs font-medium text-white transition-colors whitespace-nowrap"
                    >
                      <ListOrdered className="w-3.5 h-3.5 text-[#E8B86D]" />
                      <span>Pilih Babak</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setShowCoverVideo(false);
                      startNewGame();
                    }}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#DC4C3E] hover:bg-[#C93E31] text-white text-xs font-semibold transition-colors whitespace-nowrap"
                  >
                    <Play className="w-3.5 h-3.5 fill-current" />
                    <span>Mulai Cerita</span>
                  </button>
                  {wattpadUrl && (
                    <a
                      href={wattpadUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#FF6122] hover:bg-[#E8551B] text-white text-xs font-semibold transition-colors whitespace-nowrap"
                    >
                      <BookOpen className="w-3.5 h-3.5" />
                      <span>Baca di Wattpad</span>
                      <ExternalLink className="w-3 h-3 opacity-90" />
                    </a>
                  )}
                </div>
              </div>
            </div>
          ) : (
            <div className="relative w-full flex flex-col md:block md:aspect-video md:overflow-hidden">
              <div className="relative w-full aspect-[4/3] sm:aspect-[16/10] md:aspect-auto md:absolute md:inset-0 overflow-hidden bg-[#0A0D12]">
                {coverBg?.imageUrl || coverYoutubeId ? (
                  <img
                    src={
                      coverBg?.imageUrl
                        ? resolvePlayableImageUrl(coverBg.imageUrl)
                        : getYouTubeThumbnailUrl(coverYoutubeId!)
                    }
                    alt={project.title}
                    referrerPolicy="no-referrer"
                    onError={(e) => {
                      const fallback = getGoogleDriveFallbackUrl(e.currentTarget.src);
                      if (fallback && e.currentTarget.src !== fallback) {
                        e.currentTarget.src = fallback;
                      }
                    }}
                    className="w-full h-full object-cover scale-[1.01]"
                  />
                ) : (
                  <div className="w-full h-full bg-gradient-to-br from-[#1C2434] via-[#121722] to-[#0A0D12]" />
                )}
                <div className="absolute inset-0 bg-gradient-to-t from-[#0A0D12]/80 via-transparent to-transparent md:from-[#0A0D12] md:via-[#0A0D12]/55 md:to-[#0A0D12]/20" />
                <div className="hidden md:block absolute inset-0 bg-gradient-to-r from-[#0A0D12]/85 via-[#0A0D12]/35 to-transparent" />

                {coverYoutubeId && (
                  <button
                    type="button"
                    onClick={() => setShowCoverVideo(true)}
                    className="md:hidden absolute inset-0 z-10 flex items-center justify-center bg-black/20 active:bg-black/35 transition-colors"
                    aria-label={`Putar video sampul ${project.title}`}
                  >
                    <span className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#0E1117]/85 border border-white/20 text-white text-xs font-semibold shadow-lg">
                      <Video className="w-4 h-4 text-[#E8B86D]" />
                      <span>Putar Video Sampul</span>
                    </span>
                  </button>
                )}
              </div>

              <div className="relative z-10 w-full bg-[#0D1017] md:bg-transparent md:h-full p-5 sm:p-8 md:p-14 flex flex-col md:flex-row md:items-end justify-between gap-6 md:gap-8">
                <div className="max-w-xl">
                  <p className="text-xs sm:text-sm text-[#E8B86D] font-medium mb-2">
                    Visual Novel Interaktif ·{' '}
                    {projectChapters.length > 0 ? `${projectChapters.length} bab · ` : ''}
                    {project.scenes.length} babak · {countCoverCharacters(project.characters)} karakter
                  </p>
                  <h1
                    className="text-2xl sm:text-4xl md:text-5xl font-semibold text-white tracking-tight leading-[1.14] [text-wrap:balance]"
                    style={{ fontFamily: 'var(--font-display)' }}
                  >
                    {project.title}
                  </h1>
                  <p className="mt-2.5 text-sm sm:text-base text-slate-300 leading-relaxed max-w-lg">
                    {project.subtitle}
                  </p>
                  <p className="mt-2.5 text-xs text-slate-400">
                    Karya {project.author || 'Narra Story'} · Ketuk Lanjut atau tekan Spasi untuk membaca
                  </p>
                </div>

                <div className="flex flex-col items-stretch gap-2.5 md:min-w-[210px]">
                  <button
                    type="button"
                    onClick={() => startNewGame()}
                    className="inline-flex items-center justify-center gap-2 min-h-[48px] px-6 py-3 rounded-lg bg-[#DC4C3E] hover:bg-[#C93E31] text-white text-sm font-semibold transition-colors whitespace-nowrap shadow-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#DC4C3E]"
                  >
                    <Play className="w-4 h-4 fill-current" />
                    <span>Mulai Cerita</span>
                  </button>

                  {coverYoutubeId && (
                    <button
                      type="button"
                      onClick={() => setShowCoverVideo(true)}
                      className="inline-flex items-center justify-center gap-2 min-h-[44px] px-5 py-2.5 rounded-lg bg-white/10 hover:bg-white/15 border border-white/15 text-white text-sm font-medium transition-colors whitespace-nowrap"
                    >
                      <Video className="w-4 h-4 text-[#E8B86D]" />
                      <span>Putar Video Sampul</span>
                    </button>
                  )}

                  {project.scenes.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setChapterFilter('all');
                        setShowChaptersModal(true);
                      }}
                      className="inline-flex items-center justify-center gap-2 min-h-[44px] px-5 py-2.5 rounded-lg bg-white/10 hover:bg-white/15 border border-white/15 text-white text-sm font-medium transition-colors whitespace-nowrap"
                    >
                      <ListOrdered className="w-4 h-4 text-[#E8B86D]" />
                      <span>Pilih Babak</span>
                    </button>
                  )}

                  {latestSave && (
                    <button
                      type="button"
                      onClick={() => handleLoadFromSlot(latestSave)}
                      className="inline-flex items-center justify-center gap-2 min-h-[44px] px-5 py-2.5 rounded-lg bg-white/10 hover:bg-white/15 border border-white/15 text-white text-sm font-medium transition-colors whitespace-nowrap"
                    >
                      <FolderOpen className="w-4 h-4" />
                      <span>Lanjutkan Slot {latestSave.slotId + 1}</span>
                    </button>
                  )}

                  {hasAnySave && (
                    <button
                      type="button"
                      onClick={() => setSaveModalMode('load')}
                      className="inline-flex items-center justify-center gap-2 min-h-[44px] px-5 py-2.5 rounded-lg bg-[#141923]/80 hover:bg-[#1C2331] border border-white/10 text-slate-200 text-sm font-medium transition-colors whitespace-nowrap"
                    >
                      <span>Daftar Simpanan</span>
                    </button>
                  )}

                  {wattpadUrl && (
                    <a
                      href={wattpadUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center justify-center gap-2 min-h-[44px] px-5 py-2.5 rounded-lg bg-[#FF6122]/90 hover:bg-[#FF6122] border border-[#FF8552]/40 text-white text-sm font-semibold transition-colors whitespace-nowrap shadow-md"
                    >
                      <BookOpen className="w-4 h-4" />
                      <span>Baca di Wattpad</span>
                      <ExternalLink className="w-3.5 h-3.5 opacity-90" />
                    </a>
                  )}
                </div>
              </div>
            </div>
          )
        )}

        {/* PLAYING STATE */}
        {gameState === 'PLAYING' && currentScene && (
          <div className="relative">
            {isWaitingForAssets ? (
              <div
                className="relative w-full min-h-[340px] sm:min-h-[420px] md:aspect-video bg-[#0B0E14] flex flex-col items-center justify-center p-6 sm:p-10 text-center"
                role="status"
                aria-live="polite"
                aria-label="Memuat aset cerita"
              >
                <div className="w-full max-w-sm space-y-5 animate-vn-fade">
                  <div className="inline-flex items-center justify-center w-11 h-11 rounded-full bg-white/6 border border-white/10 mx-auto">
                    <Loader2 className="w-5 h-5 text-[#E8B86D] animate-spin" />
                  </div>

                  <div className="space-y-1.5">
                    {currentChapter && (
                      <p className="text-[11px] font-medium uppercase tracking-wider text-[#E8B86D]">
                        {currentChapter.title}
                      </p>
                    )}
                    <h2
                      className="text-lg sm:text-xl font-semibold text-white truncate"
                      style={{ fontFamily: 'var(--font-display)' }}
                    >
                      {scenePreload?.sceneTitle ?? currentScene.title}
                    </h2>
                    <p className="text-xs text-slate-400">
                      {scenePreload?.label ?? 'Menyiapkan gambar & musik latar...'}
                    </p>
                  </div>

                  <div className="space-y-2">
                    <div className="h-1.5 w-full rounded-full bg-white/10 overflow-hidden">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-[#E8B86D] to-[#DC4C3E] transition-all duration-300 ease-out"
                        style={{ width: `${scenePreload?.percent ?? 12}%` }}
                      />
                    </div>
                    <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-slate-400">
                      <span>
                        {scenePreload && scenePreload.total > 0
                          ? `${scenePreload.loaded}/${scenePreload.total} aset`
                          : 'Memuat...'}
                      </span>
                      <span className="text-slate-200">{scenePreload?.percent ?? 12}%</span>
                    </div>
                  </div>

                  {scenePreload?.allowSkip && (
                    <div className="pt-1">
                      <button
                        type="button"
                        onClick={handleSkipPreload}
                        className="inline-flex items-center justify-center px-4 py-2 rounded-lg bg-white/8 hover:bg-white/14 border border-white/12 text-xs font-medium text-slate-200 transition-colors"
                      >
                        Lanjut Tanpa Menunggu
                      </button>
                    </div>
                  )}
                </div>
              </div>
            ) : (
              <>
                <VNStage
                  ref={stageRef}
                  scene={currentScene}
                  line={currentLine}
                  lineIndex={lineIndex}
                  totalLines={currentScene.lines.length}
                  characters={project.characters}
                  backgrounds={project.backgrounds}
                  showChoices={showChoices}
                  hideUi={hideUi}
                  textSpeed={textSpeed}
                  autoPlay={autoPlay}
                  soundEnabled={soundEnabled}
                  defaultSfxVolume={project.defaultSfxVolume}
                  defaultVoiceVolume={project.defaultVoiceVolume}
                  defaultVoiceAdvanceMode={project.defaultVoiceAdvanceMode}
                  canGoNext={true}
                  nextButtonLabel={nextLabel}
                  onAdvance={handleAdvance}
                  onSelectChoice={handleSelectChoice}
                />

                {/* Floating unhide button when UI is hidden */}
                {hideUi && (
                  <button
                    type="button"
                    onClick={() => setHideUi(false)}
                    className="absolute top-4 right-4 z-30 inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#0E1117]/85 hover:bg-[#171D28] border border-white/15 text-xs font-medium text-white transition-colors"
                  >
                    <Eye className="w-3.5 h-3.5" />
                    <span>Tampilkan Dialog</span>
                  </button>
                )}
              </>
            )}
          </div>
        )}

        {/* ENDING STATE: Unobstructed scene artwork on top on mobile, centered overlay on desktop */}
        {gameState === 'ENDING' && currentScene && (
          <div className="relative w-full flex flex-col md:aspect-video md:overflow-hidden md:items-center md:justify-center">
            <div className="relative w-full aspect-[4/3] sm:aspect-[16/10] md:aspect-auto md:absolute md:inset-0 overflow-hidden bg-[#0A0D12]">
              {coverBg?.imageUrl && (
                <img
                  src={resolvePlayableImageUrl(
                    project.backgrounds.find((b) => b.id === currentScene.backgroundId)?.imageUrl ||
                      coverBg.imageUrl,
                  )}
                  alt={currentScene.title}
                  referrerPolicy="no-referrer"
                  onError={(e) => {
                    const fallback = getGoogleDriveFallbackUrl(e.currentTarget.src);
                    if (fallback && e.currentTarget.src !== fallback) {
                      e.currentTarget.src = fallback;
                    }
                  }}
                  className="w-full h-full object-cover md:brightness-[0.45]"
                />
              )}
              <div className="hidden md:block absolute inset-0 bg-[#0A0D12]/65 backdrop-blur-[2px]" />
            </div>

            <div className="relative z-10 w-full md:max-w-xl bg-[#0D1017] md:bg-transparent p-6 sm:p-8 md:p-10 text-center space-y-4 sm:space-y-5 animate-vn-fade">
              <p className="text-xs font-medium text-[#E8B86D] tracking-wide">
                {currentChapter ? `${currentChapter.title} · ` : ''}
                {currentScene.isEnding ? 'Cerita Selesai' : 'Akhir Babak Tersedia'} · {backlog.length}{' '}
                dialog dibaca · {choicesMade} pilihan diambil
              </p>
              <h2
                className="text-2xl sm:text-4xl font-semibold text-white [text-wrap:balance]"
                style={{ fontFamily: 'var(--font-display)' }}
              >
                {currentScene.endingTitle || currentScene.title}
              </h2>
              <p className="text-sm text-slate-300 leading-relaxed">
                Terima kasih telah membaca <span className="text-white font-medium">{project.title}</span>.
                {!currentScene.isEnding && wattpadUrl
                  ? ' Babak visual novel berikutnya sedang disiapkan — kamu bisa langsung melanjutkan membaca versi lengkapnya di Wattpad.'
                  : !currentScene.isEnding
                    ? ' Ini adalah babak terakhir yang tersedia saat ini. Nantikan kelanjutan babak berikutnya!'
                    : isOwner
                      ? ' Kamu dapat mencoba cabang pilihan lain atau menyunting naskah ini di studio.'
                      : ' Kamu dapat mengulangi cerita untuk menjelajahi cabang pilihan lainnya.'}
              </p>

              {wattpadUrl && (
                <div className="pt-1">
                  <a
                    href={wattpadUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center justify-center gap-2 min-h-[46px] px-6 py-2.5 rounded-lg bg-[#FF6122] hover:bg-[#E8551B] text-white text-sm font-semibold transition-colors whitespace-nowrap shadow-[0_10px_28px_rgba(255,97,34,0.35)]"
                  >
                    <BookOpen className="w-4 h-4" />
                    <span>
                      {currentScene.isEnding ? 'Baca Versi Wattpad' : 'Lanjut Baca di Wattpad'}
                    </span>
                    <ExternalLink className="w-4 h-4 opacity-90" />
                  </a>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
                {publishedSummary && (
                  <button
                    type="button"
                    disabled={likeBusy}
                    aria-pressed={liked}
                    onClick={() => void handleToggleLike()}
                    className={`inline-flex items-center justify-center gap-2 min-h-[44px] px-4 py-2.5 rounded-lg border text-sm font-medium transition-all duration-150 whitespace-nowrap disabled:opacity-60 active:scale-95 ${
                      liked
                        ? 'bg-rose-500/18 border-rose-500/45 text-rose-300 hover:bg-rose-500/25'
                        : 'bg-white/10 border-white/15 hover:bg-white/15 text-white hover:text-rose-300'
                    }`}
                  >
                    <Heart
                      className={`w-4 h-4 ${liked ? 'fill-rose-500 text-rose-500' : ''}`}
                    />
                    <span>{liked ? 'Disukai' : 'Sukai Cerita'}</span>
                    <span className="font-mono tabular-nums text-xs opacity-90">
                      {likesCount}
                    </span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => startNewGame()}
                  className="inline-flex items-center justify-center gap-2 min-h-[44px] px-5 py-2.5 rounded-lg bg-[#DC4C3E] hover:bg-[#C93E31] text-white text-sm font-semibold transition-colors whitespace-nowrap"
                >
                  <RotateCcw className="w-4 h-4" />
                  <span>Main Lagi</span>
                </button>
                <button
                  type="button"
                  onClick={() => setGameState('TITLE_MENU')}
                  className="inline-flex items-center justify-center gap-2 min-h-[44px] px-4 py-2.5 rounded-lg bg-white/10 hover:bg-white/15 border border-white/15 text-white text-sm font-medium transition-colors whitespace-nowrap"
                >
                  <span>Ke Layar Judul</span>
                </button>
                {isOwner && onOpenEditor ? (
                  <button
                    type="button"
                    onClick={() => onOpenEditor(currentScene.id)}
                    className="inline-flex items-center justify-center gap-2 min-h-[44px] px-4 py-2.5 rounded-lg bg-[#151A23] hover:bg-[#1E2532] border border-white/12 text-slate-200 text-sm font-medium transition-colors whitespace-nowrap"
                  >
                    <span>Edit Cerita</span>
                  </button>
                ) : onBackToGallery ? (
                  <button
                    type="button"
                    onClick={onBackToGallery}
                    className="inline-flex items-center justify-center gap-2 min-h-[44px] px-4 py-2.5 rounded-lg bg-[#151A23] hover:bg-[#1E2532] border border-white/12 text-slate-200 text-sm font-medium transition-colors whitespace-nowrap"
                  >
                    <span>Kembali ke Galeri</span>
                  </button>
                ) : null}
              </div>
            </div>
          </div>
        )}

        {/* Toast Notification */}
        {toastMsg && (
          <div className="absolute top-4 left-1/2 -translate-x-1/2 z-40 px-4 py-2 rounded-lg bg-[#0E1117]/95 border border-white/15 text-xs font-medium text-white shadow-xl animate-vn-fade">
            {toastMsg}
          </div>
        )}
      </div>

      {/* Unobtrusive Game Controls Toolbar (below stage, never obscuring artwork) */}
      {gameState === 'PLAYING' && currentScene && (
        <div className="mt-3 sm:mt-4 flex flex-wrap items-center justify-between gap-2.5 sm:gap-3 px-3 sm:px-4 py-2.5 sm:py-3 rounded-lg bg-[#151A23] border border-white/8">
          <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap">
            <button
              type="button"
              onClick={handleStepBack}
              disabled={lineIndex === 0 && !showChoices}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium text-slate-200 bg-white/5 hover:bg-white/10 disabled:opacity-35 disabled:cursor-not-allowed transition-colors whitespace-nowrap"
            >
              <SkipBack className="w-3.5 h-3.5" />
              <span>Mundur</span>
            </button>

            <button
              type="button"
              onClick={() => setAutoPlay((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                autoPlay
                  ? 'bg-[#DC4C3E] text-white'
                  : 'bg-white/5 text-slate-200 hover:bg-white/10'
              }`}
            >
              <Play className="w-3.5 h-3.5" />
              <span>{autoPlay ? 'Otomatis Aktif' : 'Otomatis'}</span>
            </button>

            <button
              type="button"
              onClick={() => setShowBacklog(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium text-slate-200 bg-white/5 hover:bg-white/10 transition-colors whitespace-nowrap"
            >
              <BookOpen className="w-3.5 h-3.5" />
              <span>Riwayat</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setChapterFilter('all');
                setShowChaptersModal(true);
              }}
              title={
                currentChapter
                  ? `${currentChapter.title} · ${currentScene.title}`
                  : currentScene.title
              }
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium text-slate-200 bg-white/5 hover:bg-white/10 transition-colors whitespace-nowrap"
            >
              <ListOrdered className="w-3.5 h-3.5 text-[#E8B86D]" />
              <span>Babak</span>
            </button>

            <button
              type="button"
              onClick={() => setSaveModalMode('save')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium text-slate-200 bg-white/5 hover:bg-white/10 transition-colors whitespace-nowrap"
            >
              <Save className="w-3.5 h-3.5" />
              <span>Simpan</span>
            </button>

            <button
              type="button"
              onClick={() => setSaveModalMode('load')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium text-slate-200 bg-white/5 hover:bg-white/10 transition-colors whitespace-nowrap"
            >
              <FolderOpen className="w-3.5 h-3.5" />
              <span>Muat</span>
            </button>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={() => {
                const idx = SPEED_ORDER.indexOf(textSpeed);
                setTextSpeed(SPEED_ORDER[(idx + 1) % SPEED_ORDER.length]);
              }}
              className="px-3 py-1.5 rounded-md text-xs font-medium text-slate-300 bg-white/5 hover:bg-white/10 transition-colors whitespace-nowrap"
            >
              Teks: {SPEED_LABELS[textSpeed]}
            </button>

            {hasSceneMusic && (
              <button
                type="button"
                onClick={handleToggleMusic}
                aria-pressed={musicPlaying}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                  musicPlaying
                    ? 'bg-[#DC4C3E]/20 text-[#F8B4AC] border border-[#DC4C3E]/40 hover:bg-[#DC4C3E]/28'
                    : 'bg-white/5 text-slate-300 hover:bg-white/10'
                }`}
                title={
                  musicError ||
                  (musicPlaying ? 'Jeda musik latar' : 'Putar musik latar')
                }
                aria-label={musicPlaying ? 'Jeda musik latar' : 'Putar musik latar'}
              >
                {musicPlaying ? (
                  <Pause className="w-3.5 h-3.5" />
                ) : (
                  <Music className="w-3.5 h-3.5 text-[#E8B86D]" />
                )}
                <span>{musicPlaying ? 'Jeda Musik' : 'Putar Musik'}</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setSoundEnabled((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium text-slate-300 bg-white/5 hover:bg-white/10 transition-colors whitespace-nowrap"
              aria-label={soundEnabled ? 'Matikan suara' : 'Aktifkan suara'}
            >
              {soundEnabled ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
              <span>{soundEnabled ? 'Suara' : 'Senyap'}</span>
            </button>

            <button
              type="button"
              onClick={() => setHideUi((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium text-slate-300 bg-white/5 hover:bg-white/10 transition-colors whitespace-nowrap"
            >
              <EyeOff className="w-3.5 h-3.5" />
              <span>Sembunyikan</span>
            </button>

            <button
              type="button"
              onClick={() => setGameState('TITLE_MENU')}
              className="px-3 py-1.5 rounded-md text-xs font-medium text-slate-400 hover:text-white transition-colors whitespace-nowrap"
            >
              Judul
            </button>
          </div>
        </div>
      )}

      {/* Keyboard guide footer note */}
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 px-1">
        <span className="hidden md:inline">
          Pintasan: Spasi / Enter / Klik panggung untuk Lanjut · Panah Kiri untuk Mundur · L untuk Riwayat · H untuk Sembunyikan dialog
        </span>
        <span className="md:hidden">
          Ketuk gambar atau tombol Lanjut · Geser kotak teks jika narasi panjang
        </span>
        {isOwner && onOpenEditor ? (
          <button
            type="button"
            onClick={() => onOpenEditor(currentScene?.id)}
            className="text-slate-300 hover:text-white underline underline-offset-4 transition-colors"
          >
            Sunting babak ini di Studio
          </button>
        ) : onBackToGallery ? (
          <button
            type="button"
            onClick={onBackToGallery}
            className="text-slate-300 hover:text-white underline underline-offset-4 transition-colors"
          >
            Kembali ke Galeri Narra Story
          </button>
        ) : null}
      </div>

      {/* BACKLOG MODAL */}
      {showBacklog && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setShowBacklog(false)}
        >
          <div
            className="w-full max-w-2xl max-h-[80vh] rounded-xl bg-[#151A23] border border-white/12 shadow-2xl flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-6 py-4 border-b border-white/8">
              <div>
                <h3 className="text-base font-semibold text-white">Riwayat Dialog</h3>
                <p className="text-xs text-slate-400 mt-0.5">{backlog.length} baris tercatat</p>
              </div>
              <button
                type="button"
                onClick={() => setShowBacklog(false)}
                className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-white/8 transition-colors"
                aria-label="Tutup riwayat"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto px-6 py-4 space-y-4">
              {backlog.length === 0 ? (
                <p className="text-sm text-slate-400 text-center py-8">Belum ada riwayat dialog.</p>
              ) : (
                backlog.map((entry) => (
                  <div key={entry.id} className="pb-3 border-b border-white/6 last:border-b-0">
                    <div className="flex items-center gap-2 text-xs mb-1">
                      <span
                        className="font-semibold"
                        style={{ color: entry.speakerColor || '#94A3B8' }}
                      >
                        {entry.speakerName || 'Narasi'}
                      </span>
                      <span className="text-slate-600">·</span>
                      <span className="text-slate-500">{entry.sceneTitle}</span>
                    </div>
                    <p
                      className={`text-sm leading-relaxed ${
                        entry.speakerName ? 'text-slate-200' : 'text-slate-300 italic'
                      }`}
                    >
                      {entry.text}
                    </p>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* SAVE / LOAD MODAL */}
      {saveModalMode && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setSaveModalMode(null)}
        >
          <div
            className="w-full max-w-xl rounded-xl bg-[#151A23] border border-white/12 shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-6 py-4 border-b border-white/8">
              <div>
                <h3 className="text-base font-semibold text-white">
                  {saveModalMode === 'save' ? 'Simpan Progres Cerita' : 'Muat Simpanan Cerita'}
                </h3>
                <p className="text-xs text-slate-400 mt-0.5">
                  Pilih salah satu dari 3 slot penyimpanan lokal peramban
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSaveModalMode(null)}
                className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-white/8 transition-colors"
                aria-label="Tutup jendela simpanan"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 space-y-3">
              {saveSlots.map((slot, idx) => (
                <button
                  key={idx}
                  type="button"
                  disabled={saveModalMode === 'load' && !slot}
                  onClick={() => {
                    if (saveModalMode === 'save') {
                      handleSaveToSlot(idx);
                    } else if (slot) {
                      handleLoadFromSlot(slot);
                    }
                  }}
                  className="w-full text-left p-3.5 rounded-lg bg-[#0E1117] hover:bg-[#1A202C] disabled:opacity-45 disabled:cursor-not-allowed border border-white/10 hover:border-white/25 transition-colors flex items-center gap-4"
                >
                  <div className="w-24 aspect-video rounded overflow-hidden bg-[#181E29] shrink-0 border border-white/8">
                    {slot?.backgroundUrl ? (
                      <img
                        src={resolvePlayableImageUrl(slot.backgroundUrl)}
                        alt={slot.sceneTitle}
                        referrerPolicy="no-referrer"
                        onError={(e) => {
                          const fallback = getGoogleDriveFallbackUrl(e.currentTarget.src);
                          if (fallback && e.currentTarget.src !== fallback) {
                            e.currentTarget.src = fallback;
                          }
                        }}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center text-[11px] text-slate-500 font-mono">
                        Kosong
                      </div>
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-semibold text-white">Slot {idx + 1}</span>
                      <span className="text-slate-400 font-mono tabular-nums">
                        {slot ? slot.savedAt : 'Belum terisi'}
                      </span>
                    </div>
                    {slot ? (
                      <>
                        <p className="text-xs text-[#E8B86D] mt-0.5 truncate">{slot.sceneTitle}</p>
                        <p className="text-xs text-slate-400 mt-1 line-clamp-1">{slot.previewText}</p>
                      </>
                    ) : (
                      <p className="text-xs text-slate-500 mt-1">
                        {saveModalMode === 'save'
                          ? 'Klik untuk menyimpan posisi cerita saat ini'
                          : 'Belum ada data tersimpan'}
                      </p>
                    )}
                  </div>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* CHAPTER / BABAK PICKER MODAL */}
      {showChaptersModal && (() => {
        const hasChapters = projectChapters.length > 0;
        const visibleGroups =
          chapterFilter === 'all'
            ? chapterGroups.filter((g) => g.scenes.length > 0)
            : chapterGroups.filter((g) =>
                chapterFilter === '__unassigned__'
                  ? g.chapter === null
                  : g.chapter?.id === chapterFilter,
              );

        return (
          <div
            className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
            onClick={() => setShowChaptersModal(false)}
          >
            <div
              className="w-full max-w-xl max-h-[80vh] rounded-xl bg-[#151A23] border border-white/12 shadow-2xl flex flex-col overflow-hidden"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between px-5 py-4 border-b border-white/8">
                <div>
                  <h3 className="text-base font-semibold text-white">
                    {hasChapters ? 'Pilih Bab & Babak' : 'Pilih Babak'}
                  </h3>
                  <p className="text-xs text-slate-400 mt-0.5 font-mono tabular-nums">
                    {hasChapters ? `${projectChapters.length} bab · ` : ''}
                    {project.scenes.length} babak tersedia · pilih untuk langsung melompat
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowChaptersModal(false)}
                  className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-white/8 transition-colors"
                  aria-label="Tutup daftar babak"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {hasChapters && project.scenes.length > 0 && (
                <div className="px-5 py-2.5 border-b border-white/8 bg-[#11161F] flex items-center gap-1.5 overflow-x-auto">
                  <button
                    type="button"
                    onClick={() => setChapterFilter('all')}
                    className={`px-2.5 py-1.5 rounded-md text-xs font-medium border transition-colors whitespace-nowrap shrink-0 ${
                      chapterFilter === 'all'
                        ? 'bg-white/14 border-white/15 text-white'
                        : 'border-transparent text-slate-400 hover:text-slate-200 hover:bg-white/5'
                    }`}
                  >
                    Semua Bab
                  </button>
                  {chapterGroups.map((group) => {
                    const key = group.chapter ? group.chapter.id : '__unassigned__';
                    const label = group.chapter ? group.chapter.title : 'Babak Lainnya';
                    return (
                      <button
                        key={key}
                        type="button"
                        onClick={() => setChapterFilter(key)}
                        className={`px-2.5 py-1.5 rounded-md text-xs font-medium border transition-colors whitespace-nowrap shrink-0 ${
                          chapterFilter === key
                            ? 'bg-white/14 border-white/15 text-white'
                            : 'border-transparent text-slate-400 hover:text-slate-200 hover:bg-white/5'
                        }`}
                      >
                        {label}{' '}
                        <span className="font-mono tabular-nums text-[10px] opacity-70">
                          ({group.scenes.length})
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}

              <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
                {visibleGroups.length === 0 ? (
                  <p className="text-sm text-slate-400 text-center py-8">
                    Belum ada babak di dalam bab ini.
                  </p>
                ) : (
                  visibleGroups.map((group) => (
                    <div
                      key={group.chapter ? group.chapter.id : '__unassigned__'}
                      className="space-y-2.5"
                    >
                      {hasChapters && (
                        <div className="flex items-baseline justify-between gap-2 pb-1.5 border-b border-white/8">
                          <h4 className="text-xs font-semibold text-white tracking-wide truncate">
                            {group.chapter ? (
                              <>
                                <span className="text-[#E8B86D] font-mono tabular-nums mr-1.5">
                                  {String(group.chapterIndex + 1).padStart(2, '0')}
                                </span>
                                {group.chapter.title}
                              </>
                            ) : (
                              <span className="text-slate-300">Babak Lainnya</span>
                            )}
                          </h4>
                          <span className="text-[11px] font-mono tabular-nums text-slate-500 shrink-0">
                            {group.scenes.length} babak
                          </span>
                        </div>
                      )}

                      {group.scenes.length === 0 ? (
                        <p className="text-xs text-slate-500 py-2">
                          Belum ada babak di dalam bab ini.
                        </p>
                      ) : (
                        group.scenes.map(({ scene, globalIndex }) => {
                          const bg =
                            project.backgrounds.find((b) => b.id === scene.backgroundId) ?? coverBg;
                          const thumbUrl = resolvePlayableImageUrl(bg?.imageUrl);
                          const isCurrent = gameState === 'PLAYING' && currentScene?.id === scene.id;
                          const isStart = scene.id === project.startSceneId;
                          return (
                            <button
                              key={scene.id}
                              type="button"
                              onClick={() => {
                                setShowChaptersModal(false);
                                startNewGame(scene.id);
                              }}
                              className={`w-full text-left p-3 rounded-lg border transition-colors flex items-center gap-3.5 ${
                                isCurrent
                                  ? 'bg-[#1A212E] border-[#DC4C3E]/70'
                                  : 'bg-[#0E1117] hover:bg-[#1A212E] border-white/8 hover:border-white/25'
                              }`}
                            >
                              <div className="w-20 aspect-video rounded-md overflow-hidden bg-[#181E29] border border-white/8 shrink-0">
                                {thumbUrl ? (
                                  <img
                                    src={thumbUrl}
                                    alt={scene.title}
                                    referrerPolicy="no-referrer"
                                    onError={(e) => {
                                      const fallback = getGoogleDriveFallbackUrl(
                                        e.currentTarget.src,
                                      );
                                      if (fallback && e.currentTarget.src !== fallback) {
                                        e.currentTarget.src = fallback;
                                      }
                                    }}
                                    className="w-full h-full object-cover"
                                  />
                                ) : (
                                  <div className="w-full h-full flex items-center justify-center text-[11px] font-mono text-slate-500">
                                    {globalIndex + 1}
                                  </div>
                                )}
                              </div>

                              <div className="min-w-0 flex-1">
                                <div className="flex items-center gap-2 text-[11px] font-mono tabular-nums text-slate-400">
                                  <span className="text-[#E8B86D]">Babak {globalIndex + 1}</span>
                                  {isStart && <span>· Pembuka</span>}
                                  {scene.isEnding && <span>· Akhir</span>}
                                  {isCurrent && (
                                    <span className="text-[#73C29B]">· Sedang dibaca</span>
                                  )}
                                </div>
                                <p className="text-sm font-medium text-white truncate mt-0.5">
                                  {scene.title}
                                </p>
                                <p className="text-[11px] text-slate-500 mt-0.5 font-mono tabular-nums">
                                  {scene.lines.length} dialog
                                  {scene.endingTitle ? ` · ${scene.endingTitle}` : ''}
                                </p>
                              </div>

                              <Play className="w-4 h-4 text-slate-400 shrink-0" />
                            </button>
                          );
                        })
                      )}
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
}
