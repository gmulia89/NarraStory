import { useEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  BookOpen,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  ExternalLink,
  FilePlus2,
  FlipHorizontal2,
  FolderOpen,
  FolderPlus,
  FolderSync,
  GitBranch,
  Globe,
  HelpCircle,
  Image,
  ImagePlus,
  Loader2,
  Lock,
  Mic,
  Music,
  Pause,
  Pencil,
  Play,
  Plus,
  RotateCcw,
  Settings2,
  Sparkles,
  Trash2,
  Upload,
  UserPlus,
  Users,
  Video,
  Volume2,
  X,
} from 'lucide-react';
import {
  BGM_VOICE_DUCK_FACTOR,
  CHARACTER_EXPRESSIONS,
  DEFAULT_BGM_VOLUME,
  DEFAULT_SFX_VOLUME,
  DEFAULT_VOICE_ADVANCE_MODE,
  DEFAULT_VOICE_VOLUME,
  DIALOGUE_SFX_OPTIONS,
  STAGE_EFFECTS,
  clampVolumePercent,
  countCoverCharacters,
  getBuiltinExpressionLabel,
  groupScenesByChapter,
  isCharacterCountedInCover,
  resolveCharacterImage,
  resolveLineSfxVolume,
  resolveLineVoiceVolume,
  resolveSceneBgmVolume,
  type BackgroundFilter,
  type CharacterExpression,
  type CharacterPosition,
  type DialogueSfx,
  type StageEffect,
  type VNChapter,
  type VNChoice,
  type VNDialogueLine,
  type VNProject,
  type VNScene,
  type VNStageCharacter,
  type VoiceAdvanceMode,
} from '../types/vn';
import { VNStage } from './VNStage';
import { createId, exportProjectJson } from '../utils/storage';
import {
  diagnoseAudioFailure,
  getAudioPlaybackCandidates,
  getGoogleDriveFallbackUrl,
  resolvePlayableImageUrl,
} from '../utils/imageUrl';
import { vnSound } from '../utils/soundFx';
import {
  extractYouTubeVideoId,
  getYouTubeCanonicalUrl,
  getYouTubeEmbedUrl,
  getYouTubeThumbnailUrl,
} from '../utils/youtube';
import { getSafeWattpadUrl, normalizeWattpadUrl } from '../utils/wattpad';
import {
  DRIVE_ROOT_FOLDER_NAME,
  DriveAuthError,
  sanitizeFolderName,
  uploadAssetToDrive,
  type DriveAssetCategory,
  type DriveAssetItem,
  type DriveAssetKind,
} from '../services/driveAssetService';
import { DriveAssetPickerModal } from './DriveAssetPickerModal';
import { DriveSyncModal } from './DriveSyncModal';
import { GoogleDriveConnectButton, useDriveConnected } from './GoogleDriveConnectButton';
import { formatOptimizationNotice } from '../utils/imageOptimizer';

const READY_AUDIO_TRACKS = [
  {
    label: 'DR.mp3 (Musik Terunggah)',
    url: '/assets/aistudio/DR_017b3e5f.mp3',
  },
];

interface ScriptStudioProps {
  project: VNProject;
  projects: VNProject[];
  selectedSceneId: string;
  onSelectScene: (sceneId: string) => void;
  onSelectProject: (projectId: string) => void;
  onCreateProject: (options: {
    title: string;
    subtitle: string;
    mode: 'blank' | 'starter';
  }) => void;
  onDeleteProject: (projectId: string) => void;
  onUpdateProject: (updater: (prev: VNProject) => VNProject) => void;
  onPlayFromScene: (sceneId: string) => void;
  onResetStarter: () => void;
  onImportProject: (imported: VNProject) => void;
  onNavigateTab: (tab: 'characters' | 'backgrounds') => void;
  onOpenPublishModal: () => void;
}

const POSITIONS: { value: CharacterPosition; label: string }[] = [
  { value: 'left', label: 'Kiri' },
  { value: 'center', label: 'Tengah' },
  { value: 'right', label: 'Kanan' },
];

const FILTERS: { value: BackgroundFilter; label: string }[] = [
  { value: 'none', label: 'Asli' },
  { value: 'warm', label: 'Senja Hangat' },
  { value: 'night', label: 'Malam' },
  { value: 'rain', label: 'Hujan' },
  { value: 'sepia', label: 'Sepia' },
];

function InfoTooltip({
  text,
  align = 'center',
}: {
  text: string;
  align?: 'left' | 'center' | 'right';
}) {
  const alignClass =
    align === 'left'
      ? 'left-0'
      : align === 'right'
        ? 'right-0'
        : 'left-1/2 -translate-x-1/2';

  return (
    <span className="relative inline-flex items-center group align-middle">
      <button
        type="button"
        aria-label={text}
        className="inline-flex items-center justify-center p-0.5 rounded text-slate-500 hover:text-[#E8B86D] focus-visible:text-[#E8B86D] focus-visible:outline-none transition-colors"
      >
        <HelpCircle className="w-3.5 h-3.5" />
      </button>
      <span
        role="tooltip"
        className={`pointer-events-none absolute bottom-full mb-2 ${alignClass} z-50 w-56 sm:w-64 rounded-lg bg-[#0A0D13] border border-white/15 px-3 py-2 text-[11px] font-normal normal-case tracking-normal text-slate-200 leading-relaxed shadow-2xl opacity-0 invisible group-hover:opacity-100 group-hover:visible group-focus-within:opacity-100 group-focus-within:visible transition-all duration-150`}
      >
        {text}
      </span>
    </span>
  );
}

export function ScriptStudio({
  project,
  projects,
  selectedSceneId,
  onSelectScene,
  onSelectProject,
  onCreateProject,
  onDeleteProject,
  onUpdateProject,
  onPlayFromScene,
  onResetStarter,
  onImportProject,
  onNavigateTab,
  onOpenPublishModal,
}: ScriptStudioProps) {
  const activeScene =
    project.scenes.find((s) => s.id === selectedSceneId) ?? project.scenes[0] ?? null;

  const [selectedLineIndex, setSelectedLineIndex] = useState<number>(0);
  const [previewChoices, setPreviewChoices] = useState<boolean>(false);
  const [leftTab, setLeftTab] = useState<'lines' | 'scenes'>('lines');
  const [lineTab, setLineTab] = useState<'characters' | 'background' | 'effects' | 'media'>(
    'characters',
  );
  const [rightTab, setRightTab] = useState<'scene' | 'branches'>('scene');
  const [collapsedChapters, setCollapsedChapters] = useState<Record<string, boolean>>({});
  const [editingChapterId, setEditingChapterId] = useState<string | null>(null);
  const [editingChapterTitle, setEditingChapterTitle] = useState<string>('');
  const [showProjectSettings, setShowProjectSettings] = useState<boolean>(false);
  const [showNewProjectModal, setShowNewProjectModal] = useState<boolean>(false);
  const [newProjectTitle, setNewProjectTitle] = useState<string>('');
  const [newProjectSubtitle, setNewProjectSubtitle] = useState<string>('');
  const [newProjectMode, setNewProjectMode] = useState<'blank' | 'starter'>('blank');
  const [importError, setImportError] = useState<string | null>(null);
  const [previewCoverYoutube, setPreviewCoverYoutube] = useState<boolean>(false);
  const [musicGdriveNotice, setMusicGdriveNotice] = useState<string | null>(null);
  const [customBgNotice, setCustomBgNotice] = useState<string | null>(null);
  const [featuredPhotoGdriveNotice, setFeaturedPhotoGdriveNotice] = useState<string | null>(null);
  const [customSfxNotice, setCustomSfxNotice] = useState<string | null>(null);
  const [customSfxError, setCustomSfxError] = useState<string | null>(null);
  const [customSfxTesting, setCustomSfxTesting] = useState<boolean>(false);
  const [voiceNotice, setVoiceNotice] = useState<string | null>(null);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [voiceTesting, setVoiceTesting] = useState<boolean>(false);
  const [voicePlayingState, setVoicePlayingState] = useState<boolean>(false);
  const [voiceDurationSec, setVoiceDurationSec] = useState<number | null>(null);
  const [githubSfxCatalog, setGithubSfxCatalog] = useState<{ label: string; url: string }[]>([]);
  const [previewMusicPlaying, setPreviewMusicPlaying] = useState<boolean>(false);
  const [previewMusicLoading, setPreviewMusicLoading] = useState<boolean>(false);
  const [previewMusicError, setPreviewMusicError] = useState<string | null>(null);
  const [showDriveSyncModal, setShowDriveSyncModal] = useState<boolean>(false);
  const [driveUploadingTarget, setDriveUploadingTarget] = useState<
    'custom_bg' | 'sfx' | 'voice' | 'media' | 'bgm' | null
  >(null);
  const [drivePickerState, setDrivePickerState] = useState<{
    target: 'custom_bg' | 'sfx' | 'voice' | 'media' | 'bgm';
    category: DriveAssetCategory;
    kind: DriveAssetKind;
    title: string;
    currentUrl?: string;
    projectId: string;
    sceneId: string;
    lineId: string | null;
  } | null>(null);
  const [mediaInputMode, setMediaInputMode] = useState<'photo' | 'youtube'>('photo');
  const [youtubeMediaDraft, setYoutubeMediaDraft] = useState<string>('');
  const driveConnected = useDriveConnected();
  const activeProjectIdRef = useRef<string>(project.id);
  activeProjectIdRef.current = project.id;

  const previewAudioRef = useRef<HTMLAudioElement | null>(null);
  const previewSessionRef = useRef<number>(0);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const customBgFileRef = useRef<HTMLInputElement>(null);
  const customSfxFileRef = useRef<HTMLInputElement>(null);
  const voiceFileRef = useRef<HTMLInputElement>(null);
  const mediaPhotoFileRef = useRef<HTMLInputElement>(null);
  const bgmFileRef = useRef<HTMLInputElement>(null);
  const dialogueTextareaRef = useRef<HTMLTextAreaElement>(null);

  const disposePreviewAudio = () => {
    const prev = previewAudioRef.current;
    previewAudioRef.current = null;
    if (prev) {
      prev.pause();
      prev.removeAttribute('src');
      prev.load();
    }
  };

  const stopPreviewMusic = () => {
    previewSessionRef.current += 1;
    disposePreviewAudio();
    setPreviewMusicPlaying(false);
    setPreviewMusicLoading(false);
    setPreviewMusicError(null);
  };

  useEffect(() => {
    stopPreviewMusic();
    setMusicGdriveNotice(null);
  }, [activeScene?.id]);

  useEffect(() => {
    setCustomBgNotice(null);
    setFeaturedPhotoGdriveNotice(null);
    setCustomSfxNotice(null);
    setCustomSfxError(null);
    setCustomSfxTesting(false);
    vnSound.stopVoiceOver();
    setVoiceNotice(null);
    setVoiceError(null);
    setVoiceTesting(false);
    setVoiceDurationSec(null);
    const currentFeatured =
      activeScene?.lines[Math.min(selectedLineIndex, Math.max(0, (activeScene?.lines.length ?? 1) - 1))]
        ?.featuredImageUrl ?? '';
    const ytId = extractYouTubeVideoId(currentFeatured);
    if (ytId) {
      setMediaInputMode('youtube');
      setYoutubeMediaDraft(currentFeatured);
    } else {
      setMediaInputMode('photo');
      setYoutubeMediaDraft('');
    }
  }, [activeScene?.id, selectedLineIndex]);

  useEffect(() => {
    return vnSound.subscribeVoiceActive((active) => {
      setVoicePlayingState(active);
    });
  }, []);

  useEffect(() => {
    let active = true;
    fetch('/sfx/catalog.json', { cache: 'no-store' })
      .then((resp) => (resp.ok ? resp.json() : []))
      .then((data: unknown) => {
        if (!active || !Array.isArray(data)) return;
        const valid = data
          .filter(
            (item): item is { label: string; url: string } =>
              Boolean(item) &&
              typeof item === 'object' &&
              typeof (item as { label?: unknown }).label === 'string' &&
              typeof (item as { url?: unknown }).url === 'string' &&
              ((item as { url: string }).url.startsWith('/sfx/') ||
                (item as { url: string }).url.startsWith('https://')),
          )
          .slice(0, 40);
        setGithubSfxCatalog(valid);
      })
      .catch(() => {
        // Optional static catalog file
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    setPreviewCoverYoutube(false);
  }, [showProjectSettings, project.id, project.coverVideoUrl]);

  useEffect(() => {
    return () => {
      previewSessionRef.current += 1;
      disposePreviewAudio();
      vnSound.stopDialogueSfx();
      vnSound.stopVoiceOver();
    };
  }, []);

  const deriveAudioLabel = (rawUrl: string): string => {
    const cleaned = rawUrl.trim().split('?')[0].split('#')[0];
    const lastSeg = cleaned.split('/').filter(Boolean).pop() ?? '';
    if (!lastSeg || lastSeg === 'uc') return 'Audio Drive';
    try {
      const decoded = decodeURIComponent(lastSeg).replace(/\.(mp3|wav|ogg|m4a|webm)$/i, '');
      return decoded.slice(0, 28) || 'Audio Drive';
    } catch {
      return lastSeg.slice(0, 28) || 'Audio Drive';
    }
  };

  const deriveImageLabel = (rawUrl: string): string => {
    const cleaned = rawUrl.trim().split('?')[0].split('#')[0];
    const lastSeg = cleaned.split('/').filter(Boolean).pop() ?? '';
    if (!lastSeg || rawUrl.includes('googleusercontent.com/d/')) return 'Latar GDrive';
    try {
      const decoded = decodeURIComponent(lastSeg).replace(/\.(png|jpe?g|webp|gif|avif)$/i, '');
      return decoded.slice(0, 24) || 'Latar Kustom';
    } catch {
      return lastSeg.slice(0, 24) || 'Latar Kustom';
    }
  };

  const handleTestCustomSfx = async (rawUrl: string | undefined, volumeOverride?: number) => {
    const target = (rawUrl ?? '').trim();
    if (!target) return;
    setCustomSfxError(null);
    setCustomSfxTesting(true);
    const effectiveVol =
      volumeOverride ??
      resolveLineSfxVolume(
        project,
        activeScene?.lines[
          Math.min(selectedLineIndex, Math.max(0, (activeScene?.lines.length ?? 1) - 1))
        ],
      );
    const result = await vnSound.playCustomSfx(target, true, effectiveVol);
    setCustomSfxTesting(false);
    if (!result.ok && result.error) {
      setCustomSfxError(result.error);
    }
  };

  const handleTestVoiceOver = async (rawUrl: string | undefined, volumeOverride?: number) => {
    const target = (rawUrl ?? '').trim();
    if (!target) return;
    if (voicePlayingState) {
      vnSound.stopVoiceOver();
      return;
    }
    setVoiceError(null);
    setVoiceTesting(true);
    const effectiveVol =
      volumeOverride ??
      resolveLineVoiceVolume(
        project,
        activeScene?.lines[
          Math.min(selectedLineIndex, Math.max(0, (activeScene?.lines.length ?? 1) - 1))
        ],
      );
    const result = await vnSound.playVoiceOver(target, {
      forcePlay: true,
      volumePercent: effectiveVol,
      onDuration: (dur) => {
        setVoiceDurationSec(dur);
      },
    });
    setVoiceTesting(false);
    if (!result.ok && result.error) {
      setVoiceError(result.error);
    }
  };

  const handleTogglePreviewMusic = () => {
    const rawUrl = activeScene?.musicUrl?.trim() ?? '';
    if (!rawUrl) return;

    if (previewMusicPlaying || previewMusicLoading) {
      stopPreviewMusic();
      return;
    }

    const candidates = getAudioPlaybackCandidates(rawUrl);
    if (candidates.length === 0) {
      setPreviewMusicError(
        'Tautan audio tidak valid. Gunakan link Google Drive publik, URL https://, atau musik terunggah.',
      );
      return;
    }

    const sessionId = ++previewSessionRef.current;
    disposePreviewAudio();
    setPreviewMusicError(null);
    setPreviewMusicLoading(true);
    setPreviewMusicPlaying(false);

    const audio = new Audio();
    audio.loop = true;
    const baseBgmVol = resolveSceneBgmVolume(project, activeScene);
    const effectiveBgmVol = voicePlayingState
      ? Math.round(baseBgmVol * BGM_VOICE_DUCK_FACTOR)
      : baseBgmVol;
    audio.volume = effectiveBgmVol / 100;
    audio.preload = 'auto';
    previewAudioRef.current = audio;

    let candidateIdx = 0;

    const tryCandidate = (idx: number) => {
      if (previewSessionRef.current !== sessionId) return;
      candidateIdx = idx;
      audio.src = candidates[idx];
      audio.load();
      void audio.play().catch((err: unknown) => {
        if (previewSessionRef.current !== sessionId) return;
        if (err instanceof DOMException && err.name === 'NotAllowedError') {
          setPreviewMusicLoading(false);
          setPreviewMusicPlaying(false);
          setPreviewMusicError(
            'Browser memblokir pemutaran otomatis. Klik "Tes Putar Musik" sekali lagi.',
          );
        }
      });
    };

    audio.addEventListener('playing', () => {
      if (previewSessionRef.current !== sessionId) return;
      setPreviewMusicLoading(false);
      setPreviewMusicPlaying(true);
      setPreviewMusicError(null);
    });

    audio.addEventListener('pause', () => {
      if (previewSessionRef.current !== sessionId) return;
      setPreviewMusicPlaying(false);
    });

    audio.addEventListener('error', () => {
      if (previewSessionRef.current !== sessionId) return;
      if (candidateIdx + 1 < candidates.length) {
        tryCandidate(candidateIdx + 1);
      } else {
        setPreviewMusicLoading(false);
        setPreviewMusicPlaying(false);
        void diagnoseAudioFailure(rawUrl).then((msg) => {
          if (previewSessionRef.current === sessionId) {
            setPreviewMusicError(msg);
          }
        });
      }
    });

    tryCandidate(0);
  };

  const handleOpenNewProjectModal = () => {
    setNewProjectTitle('');
    setNewProjectSubtitle('');
    setNewProjectMode('blank');
    setShowNewProjectModal(true);
  };

  const handleSubmitNewProject = (e: React.FormEvent) => {
    e.preventDefault();
    onCreateProject({
      title: newProjectTitle.trim() || 'Novel Baru',
      subtitle: newProjectSubtitle.trim(),
      mode: newProjectMode,
    });
    setShowNewProjectModal(false);
  };

  const safeLineIndex = activeScene
    ? Math.min(selectedLineIndex, Math.max(0, activeScene.lines.length - 1))
    : 0;
  const activeLine = activeScene?.lines[safeLineIndex] ?? null;

  const activeSceneBgmVolume = resolveSceneBgmVolume(project, activeScene);
  const activeLineSfxVolume = resolveLineSfxVolume(project, activeLine);
  const activeLineVoiceVolume = resolveLineVoiceVolume(project, activeLine);

  useEffect(() => {
    if (previewAudioRef.current) {
      const effectiveBgmVol = voicePlayingState
        ? Math.round(activeSceneBgmVolume * BGM_VOICE_DUCK_FACTOR)
        : activeSceneBgmVolume;
      previewAudioRef.current.volume = effectiveBgmVol / 100;
    }
  }, [activeSceneBgmVolume, voicePlayingState]);

  const updateActiveScene = (updater: (scene: VNScene) => VNScene) => {
    if (!activeScene) return;
    onUpdateProject((prev) => ({
      ...prev,
      updatedAt: new Date().toISOString(),
      scenes: prev.scenes.map((s) => (s.id === activeScene.id ? updater(s) : s)),
    }));
  };

  const updateActiveLine = (updater: (line: VNDialogueLine) => VNDialogueLine) => {
    if (!activeScene || !activeLine) return;
    updateActiveScene((scene) => ({
      ...scene,
      lines: scene.lines.map((l, idx) => (idx === safeLineIndex ? updater(l) : l)),
    }));
  };

  const applyDriveAssetToTarget = (
    target: 'custom_bg' | 'sfx' | 'voice' | 'media' | 'bgm',
    asset: DriveAssetItem,
    context: { projectId: string; sceneId: string; lineId: string | null },
  ) => {
    if (activeProjectIdRef.current !== context.projectId) return;

    const updateCapturedScene = (updater: (scene: VNScene) => VNScene) => {
      if (!context.sceneId) return;
      onUpdateProject((prev) => {
        if (prev.id !== context.projectId) return prev;
        return {
          ...prev,
          updatedAt: new Date().toISOString(),
          scenes: prev.scenes.map((s) => (s.id === context.sceneId ? updater(s) : s)),
        };
      });
    };

    const updateCapturedLine = (updater: (line: VNDialogueLine) => VNDialogueLine) => {
      if (!context.sceneId || !context.lineId) return;
      updateCapturedScene((scene) => ({
        ...scene,
        lines: scene.lines.map((l) => (l.id === context.lineId ? updater(l) : l)),
      }));
    };

    const optNote = formatOptimizationNotice(asset.optimization);
    const suffix = optNote ? ` (${optNote})` : '';
    const isStillOnCapturedLine =
      activeScene?.id === context.sceneId && activeLine?.id === context.lineId;

    if (target === 'custom_bg') {
      if (isStillOnCapturedLine) {
        setCustomBgNotice(`Tersimpan dari Drive: ${asset.name}${suffix}`);
      }
      updateCapturedLine((line) => ({
        ...line,
        customBackgroundUrl: asset.canonicalUrl,
      }));
    } else if (target === 'sfx') {
      if (isStillOnCapturedLine) {
        setCustomSfxError(null);
        setCustomSfxNotice(`SFX terpasang dari Drive: ${asset.name}`);
      }
      updateCapturedLine((line) => ({
        ...line,
        customSfxUrl: asset.canonicalUrl,
      }));
    } else if (target === 'voice') {
      if (isStillOnCapturedLine) {
        setVoiceError(null);
        setVoiceNotice(`Voice Over terpasang dari Drive: ${asset.name}`);
      }
      updateCapturedLine((line) => ({
        ...line,
        voiceUrl: asset.canonicalUrl,
      }));
      if (isStillOnCapturedLine) {
        void handleTestVoiceOver(asset.canonicalUrl);
      }
    } else if (target === 'media') {
      if (isStillOnCapturedLine) {
        setMediaInputMode('photo');
        setYoutubeMediaDraft('');
        setFeaturedPhotoGdriveNotice(`Foto terpasang dari Drive: ${asset.name}${suffix}`);
      }
      updateCapturedLine((line) => ({
        ...line,
        featuredImageUrl: asset.canonicalUrl,
        featuredImagePosition: line.featuredImagePosition ?? 'center',
      }));
    } else if (target === 'bgm') {
      if (activeScene?.id === context.sceneId) {
        stopPreviewMusic();
        setMusicGdriveNotice(`BGM terpasang dari Drive: ${asset.name}`);
      }
      updateCapturedScene((scene) => ({
        ...scene,
        musicUrl: asset.canonicalUrl,
      }));
    }
  };

  const openDrivePickerFor = (
    target: 'custom_bg' | 'sfx' | 'voice' | 'media' | 'bgm',
    category: DriveAssetCategory,
    kind: DriveAssetKind,
    title: string,
    currentUrl?: string,
  ) => {
    setDrivePickerState({
      target,
      category,
      kind,
      title,
      currentUrl,
      projectId: project.id,
      sceneId: activeScene?.id ?? '',
      lineId: activeLine?.id ?? null,
    });
  };

  const triggerDirectDriveUpload = (
    target: 'custom_bg' | 'sfx' | 'voice' | 'media' | 'bgm',
    category: DriveAssetCategory,
    kind: DriveAssetKind,
    title: string,
    inputRef: React.RefObject<HTMLInputElement | null>,
    currentUrl?: string,
  ) => {
    if (!driveConnected) {
      openDrivePickerFor(target, category, kind, title, currentUrl);
      return;
    }
    inputRef.current?.click();
  };

  const handleDirectDriveFileChange = async (
    target: 'custom_bg' | 'sfx' | 'voice' | 'media' | 'bgm',
    category: DriveAssetCategory,
    kind: DriveAssetKind,
    title: string,
    e: React.ChangeEvent<HTMLInputElement>,
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    const captureContext = {
      projectId: project.id,
      sceneId: activeScene?.id ?? '',
      lineId: activeLine?.id ?? null,
    };

    setDriveUploadingTarget(target);
    if (target === 'custom_bg') setCustomBgNotice(null);
    if (target === 'sfx') {
      setCustomSfxNotice(null);
      setCustomSfxError(null);
    }
    if (target === 'voice') {
      setVoiceNotice(null);
      setVoiceError(null);
    }
    if (target === 'media') setFeaturedPhotoGdriveNotice(null);
    if (target === 'bgm') {
      setMusicGdriveNotice(null);
      setPreviewMusicError(null);
    }

    try {
      const uploaded = await uploadAssetToDrive({
        project,
        category,
        file,
        fileName: file.name,
      });
      if (activeProjectIdRef.current !== captureContext.projectId) return;
      applyDriveAssetToTarget(target, uploaded, captureContext);
    } catch (err) {
      if (activeProjectIdRef.current !== captureContext.projectId) return;
      const msg = err instanceof Error ? err.message : 'Gagal mengunggah file ke Google Drive.';
      if (err instanceof DriveAuthError) {
        setDrivePickerState({
          target,
          category,
          kind,
          title,
          projectId: captureContext.projectId,
          sceneId: captureContext.sceneId,
          lineId: captureContext.lineId,
        });
      }
      if (target === 'sfx') setCustomSfxError(msg);
      else if (target === 'voice') setVoiceError(msg);
      else if (target === 'bgm') setPreviewMusicError(msg);
      else if (target === 'custom_bg') setCustomBgNotice(msg);
      else if (target === 'media') setFeaturedPhotoGdriveNotice(msg);
    } finally {
      setDriveUploadingTarget(null);
    }
  };

  const handleSelectScene = (sceneId: string) => {
    onSelectScene(sceneId);
    setSelectedLineIndex(0);
    setPreviewChoices(false);
  };

  const chapters = project.chapters ?? [];

  const handleAddChapter = (assignToActiveScene = false) => {
    const newChapterId = createId('bab');
    const nextNumber = chapters.length + 1;
    const newChapter: VNChapter = {
      id: newChapterId,
      title: `Bab ${nextNumber}`,
    };
    onUpdateProject((prev) => ({
      ...prev,
      updatedAt: new Date().toISOString(),
      chapters: [...(prev.chapters ?? []), newChapter],
      scenes:
        assignToActiveScene && activeScene
          ? prev.scenes.map((sc) =>
              sc.id === activeScene.id ? { ...sc, chapterId: newChapterId } : sc,
            )
          : prev.scenes,
    }));
    setCollapsedChapters((prev) => ({ ...prev, [newChapterId]: false }));
    if (!assignToActiveScene) {
      setLeftTab('scenes');
      setEditingChapterId(newChapterId);
      setEditingChapterTitle(newChapter.title);
    }
  };

  const handleCommitChapterRename = (chapterId: string) => {
    const trimmed = editingChapterTitle.trim();
    if (trimmed) {
      onUpdateProject((prev) => ({
        ...prev,
        updatedAt: new Date().toISOString(),
        chapters: (prev.chapters ?? []).map((ch) =>
          ch.id === chapterId ? { ...ch, title: trimmed } : ch,
        ),
      }));
    }
    setEditingChapterId(null);
    setEditingChapterTitle('');
  };

  const handleMoveChapter = (chapterId: string, direction: -1 | 1) => {
    const idx = chapters.findIndex((c) => c.id === chapterId);
    const target = idx + direction;
    if (idx < 0 || target < 0 || target >= chapters.length) return;
    onUpdateProject((prev) => {
      const next = [...(prev.chapters ?? [])];
      const [moved] = next.splice(idx, 1);
      next.splice(target, 0, moved);
      return {
        ...prev,
        updatedAt: new Date().toISOString(),
        chapters: next,
      };
    });
  };

  const handleDeleteChapter = (chapterId: string) => {
    onUpdateProject((prev) => ({
      ...prev,
      updatedAt: new Date().toISOString(),
      chapters: (prev.chapters ?? []).filter((ch) => ch.id !== chapterId),
      scenes: prev.scenes.map((sc) =>
        sc.chapterId === chapterId ? { ...sc, chapterId: undefined } : sc,
      ),
    }));
    if (editingChapterId === chapterId) {
      setEditingChapterId(null);
      setEditingChapterTitle('');
    }
  };

  const handleAddScene = (explicitChapterId?: string) => {
    const newId = createId('scene');
    const defaultBg = project.backgrounds[0]?.id ?? '';
    const resolvedChapterId =
      explicitChapterId !== undefined
        ? explicitChapterId || undefined
        : activeScene?.chapterId || undefined;
    const chapterScenesCount = resolvedChapterId
      ? project.scenes.filter((s) => s.chapterId === resolvedChapterId).length
      : project.scenes.length;
    const newScene: VNScene = {
      id: newId,
      title: `Babak ${chapterScenesCount + 1}: Adegan Baru`,
      chapterId: resolvedChapterId,
      backgroundId: defaultBg,
      backgroundFilter: 'none',
      transition: 'fade',
      nextSceneId: null,
      choices: [],
      lines: [
        {
          id: createId('line'),
          speakerId: project.characters[0]?.id ?? null,
          text: 'Tulis dialog pembuka untuk babak ini di sini.',
          stageCharacters: project.characters[0]
            ? [{ characterId: project.characters[0].id, position: 'center', expression: 'normal' }]
            : [],
          effect: 'none',
        },
      ],
    };
    onUpdateProject((prev) => ({
      ...prev,
      updatedAt: new Date().toISOString(),
      scenes: [...prev.scenes, newScene],
    }));
    if (resolvedChapterId) {
      setCollapsedChapters((prev) => ({ ...prev, [resolvedChapterId]: false }));
    }
    handleSelectScene(newId);
  };

  const handleDeleteScene = (sceneId: string) => {
    if (project.scenes.length <= 1) return;
    const remaining = project.scenes.filter((s) => s.id !== sceneId);
    onUpdateProject((prev) => ({
      ...prev,
      updatedAt: new Date().toISOString(),
      startSceneId: prev.startSceneId === sceneId ? remaining[0].id : prev.startSceneId,
      scenes: remaining.map((sc) => ({
        ...sc,
        nextSceneId: sc.nextSceneId === sceneId ? null : sc.nextSceneId,
        choices: sc.choices.filter((c) => c.targetSceneId !== sceneId),
      })),
    }));
    if (selectedSceneId === sceneId) {
      handleSelectScene(remaining[0].id);
    }
  };

  const handleAddLine = () => {
    if (!activeScene) return;
    const prevLine = activeScene.lines[safeLineIndex] ?? activeScene.lines[activeScene.lines.length - 1];
    const newLine: VNDialogueLine = {
      id: createId('line'),
      speakerId: prevLine?.speakerId ?? null,
      text: 'Ketik kelanjutan dialog atau narasi di sini...',
      stageCharacters: prevLine ? prevLine.stageCharacters.map((c) => ({ ...c })) : [],
      effect: 'none',
    };
    const insertAt = activeScene.lines.length === 0 ? 0 : safeLineIndex + 1;
    updateActiveScene((scene) => {
      const nextLines = [...scene.lines];
      nextLines.splice(insertAt, 0, newLine);
      return { ...scene, lines: nextLines };
    });
    setSelectedLineIndex(insertAt);
    setPreviewChoices(false);
    requestAnimationFrame(() => {
      dialogueTextareaRef.current?.focus();
      dialogueTextareaRef.current?.select();
    });
  };

  const handleDuplicateLine = (idx: number) => {
    if (!activeScene) return;
    const src = activeScene.lines[idx];
    if (!src) return;
    const copy: VNDialogueLine = {
      ...src,
      id: createId('line'),
      stageCharacters: src.stageCharacters.map((c) => ({ ...c })),
    };
    updateActiveScene((scene) => {
      const next = [...scene.lines];
      next.splice(idx + 1, 0, copy);
      return { ...scene, lines: next };
    });
    setSelectedLineIndex(idx + 1);
  };

  const handleMoveLine = (idx: number, direction: -1 | 1) => {
    if (!activeScene) return;
    const target = idx + direction;
    if (target < 0 || target >= activeScene.lines.length) return;
    updateActiveScene((scene) => {
      const next = [...scene.lines];
      const [moved] = next.splice(idx, 1);
      next.splice(target, 0, moved);
      return { ...scene, lines: next };
    });
    setSelectedLineIndex(target);
  };

  const handleDeleteLine = (idx: number) => {
    if (!activeScene || activeScene.lines.length <= 1) return;
    const nextLen = activeScene.lines.length - 1;
    updateActiveScene((scene) => ({
      ...scene,
      lines: scene.lines.filter((_, i) => i !== idx),
    }));
    if (idx < safeLineIndex) {
      setSelectedLineIndex(Math.max(0, safeLineIndex - 1));
    } else if (idx === safeLineIndex) {
      setSelectedLineIndex(Math.max(0, Math.min(idx, nextLen - 1)));
    }
  };

  const handleToggleStageCharacter = (charId: string) => {
    if (!activeLine) return;
    const exists = activeLine.stageCharacters.some((c) => c.characterId === charId);
    if (exists) {
      updateActiveLine((line) => ({
        ...line,
        stageCharacters: line.stageCharacters.filter((c) => c.characterId !== charId),
      }));
    } else {
      const usedPositions = new Set(activeLine.stageCharacters.map((c) => c.position));
      const freePos: CharacterPosition = !usedPositions.has('center')
        ? 'center'
        : !usedPositions.has('left')
          ? 'left'
          : 'right';
      const nextChar: VNStageCharacter = {
        characterId: charId,
        position: freePos,
        expression: 'normal',
      };
      updateActiveLine((line) => ({
        ...line,
        stageCharacters: [...line.stageCharacters, nextChar],
      }));
    }
  };

  const handleUpdateStageChar = (
    charId: string,
    patch: Partial<VNStageCharacter>,
  ) => {
    updateActiveLine((line) => ({
      ...line,
      stageCharacters: line.stageCharacters.map((sc) =>
        sc.characterId === charId ? { ...sc, ...patch } : sc,
      ),
    }));
  };

  const handleAddChoice = () => {
    if (!activeScene) return;
    const fallbackTarget =
      project.scenes.find((s) => s.id !== activeScene.id)?.id ?? activeScene.id;
    const newChoice: VNChoice = {
      id: createId('choice'),
      label: 'Pilihan baru...',
      targetSceneId: fallbackTarget,
    };
    updateActiveScene((scene) => ({
      ...scene,
      choices: [...scene.choices, newChoice],
    }));
  };

  const handleLiveStageAdvance = () => {
    if (!activeScene) return;
    if (safeLineIndex + 1 < activeScene.lines.length) {
      setSelectedLineIndex(safeLineIndex + 1);
      return;
    }
    if (activeScene.choices.length > 0) {
      setPreviewChoices(true);
      return;
    }
    if (activeScene.nextSceneId) {
      const exists = project.scenes.some((s) => s.id === activeScene.nextSceneId);
      if (exists) {
        handleSelectScene(activeScene.nextSceneId);
        return;
      }
    }
    // Loop back to first line in studio preview for easy testing
    setSelectedLineIndex(0);
  };

  const handleLiveChoiceSelect = (choice: VNChoice) => {
    setPreviewChoices(false);
    if (project.scenes.some((s) => s.id === choice.targetSceneId)) {
      handleSelectScene(choice.targetSceneId);
    }
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImportError(null);
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as VNProject;
      if (!parsed.title || !Array.isArray(parsed.scenes) || parsed.scenes.length === 0) {
        throw new Error('Struktur berkas JSON visual novel tidak valid.');
      }
      onImportProject(parsed);
      setShowProjectSettings(false);
    } catch (err) {
      setImportError(err instanceof Error ? err.message : 'Gagal membaca berkas JSON.');
    } finally {
      e.target.value = '';
    }
  };

  if (!activeScene) return null;

  const canGoNextInPreview =
    safeLineIndex + 1 < activeScene.lines.length ||
    activeScene.choices.length > 0 ||
    Boolean(activeScene.nextSceneId) ||
    activeScene.lines.length > 1;

  const previewNextLabel =
    safeLineIndex + 1 < activeScene.lines.length
      ? 'Lanjut'
      : activeScene.choices.length > 0
        ? 'Lihat Pilihan'
        : activeScene.nextSceneId
          ? 'Babak Berikutnya'
          : 'Ulangi Babak';

  const hasActiveCustomBg = Boolean(activeLine?.customBackgroundUrl?.trim());
  const hasActiveEffectsOrSfx = Boolean(
    activeLine &&
      ((activeLine.effect ?? 'none') !== 'none' ||
        (activeLine.soundEffect && activeLine.soundEffect !== 'none') ||
        Boolean(activeLine.customSfxUrl?.trim()) ||
        Boolean(activeLine.voiceUrl?.trim())),
  );
  const activeFeaturedYoutubeId = activeLine
    ? extractYouTubeVideoId(activeLine.featuredImageUrl)
    : null;
  const hasActiveMedia = Boolean(activeLine?.featuredImageUrl?.trim());

  return (
    <div className="max-w-[1440px] mx-auto px-4 sm:px-6 py-5">
      {/* Studio Workspace Grid: Left Outline (276px) + Center Live Stage & Focused Composer + Right Inspector (312px) */}
      <div className="grid grid-cols-1 lg:grid-cols-[276px_minmax(0,1fr)_312px] gap-5 items-start">
        {/* LEFT COLUMN: PROJECT BAR + TABBED DIALOGUE / SCENES OUTLINE */}
        <aside className="min-w-0 rounded-xl bg-[#151A23] border border-white/8 flex flex-col">
          {/* Project Header Summary */}
          <div className="p-4 border-b border-white/8 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-medium uppercase tracking-wider text-slate-400 truncate">
                Proyek Novel ({projects.length})
              </span>
              <button
                type="button"
                onClick={handleOpenNewProjectModal}
                className="inline-flex items-center gap-1 text-xs font-medium text-[#E8B86D] hover:text-white transition-colors whitespace-nowrap shrink-0"
              >
                <FilePlus2 className="w-3.5 h-3.5" />
                <span>Novel Baru</span>
              </button>
            </div>

            {projects.length > 1 && (
              <select
                aria-label="Pilih proyek novel"
                value={project.id}
                onChange={(e) => onSelectProject(e.target.value)}
                className="w-full rounded-lg bg-[#0E1117] border border-white/12 px-2.5 py-1.5 text-xs font-medium text-white focus:outline-none focus:border-[#DC4C3E]"
              >
                {projects.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.title} ({item.scenes.length} babak)
                  </option>
                ))}
              </select>
            )}

            <div className="min-w-0">
              <h2
                className="text-base font-semibold text-white truncate"
                style={{ fontFamily: 'var(--font-display)' }}
              >
                {project.title}
              </h2>
              <p className="text-xs text-slate-400 mt-0.5 font-mono tabular-nums">
                {chapters.length > 0 ? `${chapters.length} bab · ` : ''}
                {project.scenes.length} babak · {countCoverCharacters(project.characters)} karakter ·{' '}
                {project.backgrounds.length} latar
                {extractYouTubeVideoId(project.coverVideoUrl) ? ' · YT' : ''}
                {getSafeWattpadUrl(project.wattpadUrl) ? ' · Wattpad' : ''}
              </p>
            </div>

            <div className="flex items-center gap-2 min-w-0">
              <button
                type="button"
                onClick={onOpenPublishModal}
                className="flex-1 min-w-0 h-9 inline-flex items-center justify-center gap-1.5 px-3 rounded-lg bg-[#DC4C3E] hover:bg-[#C93E31] text-xs font-semibold text-white transition-colors whitespace-nowrap"
              >
                <Globe className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">
                  {project.publishedNovelId ? 'Perbarui Publikasi' : 'Publikasikan'}
                </span>
              </button>

              <div className="relative group shrink-0">
                <button
                  type="button"
                  onClick={() => setShowProjectSettings(true)}
                  className="inline-flex items-center justify-center h-9 w-9 rounded-lg bg-white/8 hover:bg-white/14 border border-white/8 text-[#E8B86D] hover:text-white transition-colors"
                  aria-label="Pengaturan Novel"
                >
                  <Settings2 className="w-4 h-4" />
                </button>
                <span
                  role="tooltip"
                  className="pointer-events-none absolute bottom-full right-0 mb-2 z-50 w-52 rounded-lg bg-[#0A0D13] border border-white/15 px-2.5 py-1.5 text-[11px] font-normal text-slate-200 leading-snug shadow-2xl opacity-0 invisible group-hover:opacity-100 group-hover:visible group-focus-within:opacity-100 group-focus-within:visible transition-all duration-150"
                >
                  Pengaturan Novel, Sampul YouTube, Wattpad &amp; Ekspor JSON
                </span>
              </div>
            </div>
          </div>

          {/* Active Scene Quick Switcher (Grouped by Bab when available) */}
          <div className="px-4 py-3 border-b border-white/8 bg-[#121720]/70 space-y-1.5">
            <label
              htmlFor="quick-scene-select"
              className="block text-[11px] font-medium text-slate-400"
            >
              Babak Aktif
            </label>
            <div className="flex items-center gap-1.5">
              <select
                id="quick-scene-select"
                value={activeScene.id}
                onChange={(e) => handleSelectScene(e.target.value)}
                className="flex-1 min-w-0 rounded-lg bg-[#0E1117] border border-white/12 px-2.5 py-1.5 text-xs font-medium text-white focus:outline-none focus:border-[#DC4C3E]"
              >
                {chapters.length > 0
                  ? groupScenesByChapter(project.scenes, chapters)
                      .filter((g) => g.scenes.length > 0)
                      .map((group) => (
                        <optgroup
                          key={group.chapter?.id ?? 'unassigned'}
                          label={group.chapter ? group.chapter.title : 'Belum Masuk Bab'}
                        >
                          {group.scenes.map(({ scene, globalIndex }) => (
                            <option key={scene.id} value={scene.id}>
                              {String(globalIndex + 1).padStart(2, '0')} · {scene.title}
                            </option>
                          ))}
                        </optgroup>
                      ))
                  : project.scenes.map((scene, idx) => (
                      <option key={scene.id} value={scene.id}>
                        {String(idx + 1).padStart(2, '0')} · {scene.title}
                      </option>
                    ))}
              </select>
              <button
                type="button"
                onClick={() => handleAddScene()}
                className="p-1.5 rounded-lg bg-white/8 hover:bg-white/15 text-[#E8B86D] hover:text-white transition-colors shrink-0"
                title="Tambah babak baru"
                aria-label="Tambah babak baru"
              >
                <Plus className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Left Outline Segmented Tabs: Urutan Dialog vs Bab & Babak */}
          <div className="grid grid-cols-2 border-b border-white/8">
            <button
              type="button"
              onClick={() => setLeftTab('lines')}
              className={`px-3 py-2.5 text-xs font-medium transition-colors border-b-2 whitespace-nowrap ${
                leftTab === 'lines'
                  ? 'border-[#DC4C3E] text-white bg-white/[0.03]'
                  : 'border-transparent text-slate-400 hover:text-slate-200'
              }`}
            >
              Dialog <span className="font-mono tabular-nums text-slate-400">({activeScene.lines.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setLeftTab('scenes')}
              className={`px-3 py-2.5 text-xs font-medium transition-colors border-b-2 whitespace-nowrap ${
                leftTab === 'scenes'
                  ? 'border-[#E8B86D] text-white bg-white/[0.03]'
                  : 'border-transparent text-slate-400 hover:text-slate-200'
              }`}
            >
              {chapters.length > 0 ? 'Bab & Babak' : 'Babak'}{' '}
              <span className="font-mono tabular-nums text-slate-400">({project.scenes.length})</span>
            </button>
          </div>

          {leftTab === 'lines' ? (
            /* Dialogue Sequence List inside Active Scene */
            <div className="p-3.5 flex-1 flex flex-col min-h-0">
              <div className="flex items-center justify-between mb-2.5 px-0.5">
                <span className="text-[11px] font-medium text-slate-400">
                  Urutan di babak ini
                </span>
                <button
                  type="button"
                  onClick={handleAddLine}
                  className="inline-flex items-center gap-1 text-xs font-medium text-[#DC4C3E] hover:text-[#F0685A] transition-colors whitespace-nowrap"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Tambah Dialog</span>
                </button>
              </div>

              <div className="space-y-1 max-h-[540px] overflow-y-auto pr-1">
                {activeScene.lines.map((ln, idx) => {
                  const isSelected = idx === safeLineIndex;
                  const char = ln.speakerId
                    ? project.characters.find((c) => c.id === ln.speakerId)
                    : null;
                  return (
                    <div
                      key={ln.id}
                      className={`group rounded-lg px-2.5 py-2 transition-colors border ${
                        isSelected
                          ? 'bg-[#1D2432] border-white/15 text-white'
                          : 'bg-transparent border-transparent hover:bg-white/5 text-slate-300'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedLineIndex(idx);
                          setPreviewChoices(false);
                        }}
                        className="w-full text-left"
                      >
                        <div className="flex items-center justify-between gap-2 text-[11px]">
                          <span
                            className="font-semibold truncate"
                            style={{ color: char?.color ?? '#94A3B8' }}
                          >
                            {ln.speakerAlias?.trim() || char?.name || 'Narasi'}
                          </span>
                          <span className="font-mono tabular-nums text-slate-500">#{idx + 1}</span>
                        </div>
                        <p className="text-xs text-slate-300 line-clamp-2 mt-0.5 leading-snug">
                          {ln.text || '(Kosong)'}
                        </p>
                        {((ln.effect ?? 'none') !== 'none' ||
                          Boolean(ln.customBackgroundUrl?.trim()) ||
                          Boolean(ln.featuredImageUrl?.trim()) ||
                          Boolean(ln.voiceUrl?.trim()) ||
                          Boolean(ln.customSfxUrl?.trim()) ||
                          (ln.soundEffect && ln.soundEffect !== 'none')) && (
                          <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 mt-1 text-[10px] text-slate-400">
                            {ln.customBackgroundUrl?.trim() && (
                              <span className="text-amber-300">Latar Kustom</span>
                            )}
                            {(ln.effect ?? 'none') !== 'none' && (
                              <span>
                                {STAGE_EFFECTS.find((ef) => ef.value === ln.effect)?.label ?? ln.effect}
                              </span>
                            )}
                            {ln.featuredImageUrl?.trim() && (
                              <span className="text-[#E8B86D]">
                                {extractYouTubeVideoId(ln.featuredImageUrl) ? 'Video YT' : 'Foto'}
                              </span>
                            )}
                            {ln.voiceUrl?.trim() && (
                              <span className="text-violet-300 truncate max-w-[140px]">
                                Voice: {deriveAudioLabel(ln.voiceUrl)}
                              </span>
                            )}
                            {ln.customSfxUrl?.trim() ? (
                              <span className="text-emerald-300 truncate max-w-[140px]">
                                SFX: {deriveAudioLabel(ln.customSfxUrl)}
                              </span>
                            ) : ln.soundEffect && ln.soundEffect !== 'none' ? (
                              <span className="text-sky-300">
                                {DIALOGUE_SFX_OPTIONS.find((s) => s.value === ln.soundEffect)?.label ??
                                  'SFX'}
                              </span>
                            ) : null}
                          </div>
                        )}
                      </button>

                      {isSelected && (
                        <div className="flex items-center gap-1 mt-2 pt-1.5 border-t border-white/8">
                          <button
                            type="button"
                            onClick={() => handleMoveLine(idx, -1)}
                            disabled={idx === 0}
                            className="p-1 rounded text-slate-400 hover:text-white hover:bg-white/10 disabled:opacity-30"
                            title="Geser ke atas"
                            aria-label="Geser dialog ke atas"
                          >
                            <ArrowUp className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleMoveLine(idx, 1)}
                            disabled={idx === activeScene.lines.length - 1}
                            className="p-1 rounded text-slate-400 hover:text-white hover:bg-white/10 disabled:opacity-30"
                            title="Geser ke bawah"
                            aria-label="Geser dialog ke bawah"
                          >
                            <ArrowDown className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDuplicateLine(idx)}
                            className="p-1 rounded text-slate-400 hover:text-white hover:bg-white/10"
                            title="Duplikasi dialog"
                            aria-label="Duplikasi dialog"
                          >
                            <Copy className="w-3 h-3" />
                          </button>
                          <div className="flex-1" />
                          {activeScene.lines.length > 1 && (
                            <button
                              type="button"
                              onClick={() => handleDeleteLine(idx)}
                              className="p-1 rounded text-slate-400 hover:text-red-400 hover:bg-white/10"
                              title="Hapus dialog"
                              aria-label="Hapus dialog"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          ) : (
            /* Grouped Bab & Babak Outline */
            <div className="p-3.5 flex-1 flex flex-col min-h-0">
              <div className="flex items-center justify-between gap-2 mb-2.5 px-0.5">
                <div className="inline-flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => handleAddChapter(false)}
                    className="inline-flex items-center gap-1 text-xs font-medium text-[#E8B86D] hover:text-white transition-colors whitespace-nowrap"
                  >
                    <FolderPlus className="w-3.5 h-3.5" />
                    <span>Bab Baru</span>
                  </button>
                  <InfoTooltip
                    align="left"
                    text="Buat kategori besar Bab untuk mengelompokkan beberapa babak (mis. 1 Bab berisi 4–5 babak)."
                  />
                </div>
                <button
                  type="button"
                  onClick={() => handleAddScene()}
                  className="inline-flex items-center gap-1 text-xs font-medium text-[#DC4C3E] hover:text-[#F0685A] transition-colors whitespace-nowrap"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Babak Baru</span>
                </button>
              </div>

              <div className="space-y-2.5 max-h-[540px] overflow-y-auto pr-1">
                {groupScenesByChapter(project.scenes, chapters).map((group) => {
                  const chap = group.chapter;
                  const isCollapsed = chap ? Boolean(collapsedChapters[chap.id]) : false;
                  const isEditingThis = chap ? editingChapterId === chap.id : false;

                  return (
                    <div
                      key={chap?.id ?? 'unassigned'}
                      className={chap ? 'space-y-1' : 'space-y-1'}
                    >
                      {/* Bab Header (only shown when chapters exist) */}
                      {chapters.length > 0 && (
                        <div className="flex items-center justify-between gap-1 px-1.5 py-1.5 rounded-lg bg-[#0E1117]/80 border border-white/8">
                          {chap ? (
                            isEditingThis ? (
                              <form
                                className="flex-1 flex items-center gap-1 min-w-0"
                                onSubmit={(e) => {
                                  e.preventDefault();
                                  handleCommitChapterRename(chap.id);
                                }}
                              >
                                <input
                                  type="text"
                                  autoFocus
                                  maxLength={120}
                                  value={editingChapterTitle}
                                  onChange={(e) => setEditingChapterTitle(e.target.value)}
                                  onBlur={() => handleCommitChapterRename(chap.id)}
                                  className="flex-1 min-w-0 rounded bg-[#151A23] border border-[#DC4C3E] px-2 py-0.5 text-xs text-white focus:outline-none"
                                />
                                <button
                                  type="submit"
                                  className="p-1 text-emerald-400 hover:text-white shrink-0"
                                  aria-label="Simpan nama bab"
                                >
                                  <Check className="w-3.5 h-3.5" />
                                </button>
                              </form>
                            ) : (
                              <>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setCollapsedChapters((prev) => ({
                                      ...prev,
                                      [chap.id]: !prev[chap.id],
                                    }))
                                  }
                                  className="flex-1 min-w-0 flex items-center gap-1.5 text-left"
                                >
                                  {isCollapsed ? (
                                    <ChevronRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                                  ) : (
                                    <ChevronDown className="w-3.5 h-3.5 text-[#E8B86D] shrink-0" />
                                  )}
                                  <span className="text-xs font-semibold text-[#E8B86D] truncate">
                                    {chap.title}
                                  </span>
                                  <span className="text-[10px] font-mono tabular-nums text-slate-500 shrink-0">
                                    ({group.scenes.length})
                                  </span>
                                </button>

                                <div className="flex items-center gap-0.5 shrink-0">
                                  <button
                                    type="button"
                                    onClick={() => handleAddScene(chap.id)}
                                    className="p-1 rounded text-slate-400 hover:text-white hover:bg-white/10"
                                    title={`Tambah babak di ${chap.title}`}
                                    aria-label={`Tambah babak di ${chap.title}`}
                                  >
                                    <Plus className="w-3 h-3" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditingChapterId(chap.id);
                                      setEditingChapterTitle(chap.title);
                                    }}
                                    className="p-1 rounded text-slate-400 hover:text-white hover:bg-white/10"
                                    title="Ganti nama bab"
                                    aria-label={`Ganti nama ${chap.title}`}
                                  >
                                    <Pencil className="w-3 h-3" />
                                  </button>
                                  {chapters.length > 1 && (
                                    <>
                                      <button
                                        type="button"
                                        disabled={group.chapterIndex === 0}
                                        onClick={() => handleMoveChapter(chap.id, -1)}
                                        className="p-1 rounded text-slate-400 hover:text-white hover:bg-white/10 disabled:opacity-25"
                                        title="Geser bab ke atas"
                                        aria-label="Geser bab ke atas"
                                      >
                                        <ArrowUp className="w-3 h-3" />
                                      </button>
                                      <button
                                        type="button"
                                        disabled={group.chapterIndex === chapters.length - 1}
                                        onClick={() => handleMoveChapter(chap.id, 1)}
                                        className="p-1 rounded text-slate-400 hover:text-white hover:bg-white/10 disabled:opacity-25"
                                        title="Geser bab ke bawah"
                                        aria-label="Geser bab ke bawah"
                                      >
                                        <ArrowDown className="w-3 h-3" />
                                      </button>
                                    </>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => handleDeleteChapter(chap.id)}
                                    className="p-1 rounded text-slate-500 hover:text-red-400 hover:bg-white/10"
                                    title="Hapus kategori bab (babak tetap aman)"
                                    aria-label={`Hapus ${chap.title}`}
                                  >
                                    <Trash2 className="w-3 h-3" />
                                  </button>
                                </div>
                              </>
                            )
                          ) : (
                            <span className="text-[11px] font-medium text-slate-400 px-1">
                              Belum Masuk Bab ({group.scenes.length})
                            </span>
                          )}
                        </div>
                      )}

                      {!isCollapsed && (
                        <div className={chapters.length > 0 ? 'space-y-1 pl-2' : 'space-y-1'}>
                          {group.scenes.length === 0 && chap ? (
                            <button
                              type="button"
                              onClick={() => handleAddScene(chap.id)}
                              className="w-full text-left px-2.5 py-2 rounded-lg border border-dashed border-white/10 hover:border-[#E8B86D]/50 text-[11px] text-slate-500 hover:text-slate-200 transition-colors"
                            >
                              + Tambah babak pertama di {chap.title}
                            </button>
                          ) : (
                            group.scenes.map(({ scene, globalIndex }) => {
                              const isSelected = scene.id === activeScene.id;
                              const isStart = scene.id === project.startSceneId;
                              return (
                                <div
                                  key={scene.id}
                                  className={`group flex items-center justify-between gap-1.5 rounded-lg px-2.5 py-2 transition-colors border ${
                                    isSelected
                                      ? 'bg-[#1D2432] border-white/15 text-white'
                                      : 'border-transparent text-slate-300 hover:bg-white/5 hover:text-white'
                                  }`}
                                >
                                  <button
                                    type="button"
                                    onClick={() => {
                                      handleSelectScene(scene.id);
                                      setLeftTab('lines');
                                    }}
                                    className="flex-1 min-w-0 text-left"
                                  >
                                    <div className="text-xs font-medium truncate">
                                      <span className="font-mono tabular-nums text-slate-500 mr-1.5">
                                        {String(globalIndex + 1).padStart(2, '0')}
                                      </span>
                                      {scene.title}
                                    </div>
                                    <div className="text-[11px] text-slate-400 mt-0.5 truncate">
                                      {scene.lines.length} dialog
                                      {scene.choices.length > 0
                                        ? ` · ${scene.choices.length} cabang`
                                        : ''}
                                      {scene.musicUrl ? ' · Musik' : ''}
                                      {scene.isEnding ? ' · Akhir' : ''}
                                      {isStart ? ' · Awal' : ''}
                                    </div>
                                  </button>

                                  {project.scenes.length > 1 && (
                                    <button
                                      type="button"
                                      onClick={() => handleDeleteScene(scene.id)}
                                      className="opacity-0 group-hover:opacity-100 focus:opacity-100 p-1 rounded text-slate-500 hover:text-red-400 transition-opacity"
                                      aria-label={`Hapus ${scene.title}`}
                                      title="Hapus babak"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  )}
                                </div>
                              );
                            })
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </aside>

        {/* CENTER COLUMN: LIVE INTERACTIVE STAGE + WRITER-FIRST DIALOGUE COMPOSER */}
        <section className="space-y-4 min-w-0">
          {/* Live Stage Preview */}
          <div className="rounded-xl overflow-hidden border border-white/10 bg-[#151A23] shadow-xl">
            <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 border-b border-white/8 bg-[#121720]">
              <div className="flex items-center gap-2 min-w-0 text-xs">
                {(() => {
                  const activeChap = activeScene.chapterId
                    ? chapters.find((c) => c.id === activeScene.chapterId)
                    : null;
                  return activeChap ? (
                    <>
                      <span className="text-[#E8B86D] font-medium truncate max-w-[140px]">
                        {activeChap.title}
                      </span>
                      <span className="text-slate-600">/</span>
                    </>
                  ) : null;
                })()}
                <span className="font-semibold text-white truncate">{activeScene.title}</span>
                <span className="text-slate-600">·</span>
                <span className="text-slate-400 font-mono tabular-nums whitespace-nowrap">
                  Dialog {safeLineIndex + 1} / {activeScene.lines.length}
                </span>
              </div>

              <div className="flex items-center gap-2">
                {activeScene.choices.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setPreviewChoices((v) => !v)}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                      previewChoices
                        ? 'bg-[#E8B86D] text-[#0E1117]'
                        : 'bg-white/8 text-slate-200 hover:bg-white/12'
                    }`}
                  >
                    <GitBranch className="w-3.5 h-3.5" />
                    <span>{previewChoices ? 'Tutup Pilihan' : 'Pratinjau Pilihan'}</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => onPlayFromScene(activeScene.id)}
                  className="inline-flex items-center gap-1.5 px-3 py-1 rounded-md bg-white/8 hover:bg-white/15 text-xs font-medium text-white transition-colors whitespace-nowrap"
                >
                  <Play className="w-3.5 h-3.5 fill-current" />
                  <span>Uji Layar Penuh</span>
                </button>
              </div>
            </div>

            {/* Interactive 16:9 Live Visual Novel Stage */}
            <VNStage
              scene={activeScene}
              line={activeLine}
              lineIndex={safeLineIndex}
              totalLines={activeScene.lines.length}
              characters={project.characters}
              backgrounds={project.backgrounds}
              showChoices={previewChoices}
              textSpeed="fast"
              soundEnabled={true}
              compact={true}
              canGoNext={canGoNextInPreview}
              nextButtonLabel={previewNextLabel}
              onAdvance={handleLiveStageAdvance}
              onSelectChoice={handleLiveChoiceSelect}
            />
          </div>

          {/* Focused Active Dialogue Composer */}
          {activeLine && (
            <div className="rounded-xl bg-[#151A23] border border-white/8">
              {/* Composer Toolbar: Quick Prev/Next + Line Actions + Add Line CTA */}
              <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-3 rounded-t-xl border-b border-white/8 bg-[#121720]/70">
                <div className="flex items-center gap-2">
                  <div className="inline-flex items-center rounded-lg bg-[#0E1117] border border-white/10 p-0.5">
                    <button
                      type="button"
                      disabled={safeLineIndex === 0}
                      onClick={() => {
                        setSelectedLineIndex(Math.max(0, safeLineIndex - 1));
                        setPreviewChoices(false);
                      }}
                      className="p-1 rounded-md text-slate-300 hover:text-white hover:bg-white/10 disabled:opacity-30 transition-colors"
                      title="Dialog sebelumnya"
                      aria-label="Dialog sebelumnya"
                    >
                      <ChevronLeft className="w-4 h-4" />
                    </button>
                    <span className="px-2 text-xs font-mono tabular-nums font-semibold text-white whitespace-nowrap">
                      Dialog #{safeLineIndex + 1}
                      <span className="text-slate-500 font-normal">/{activeScene.lines.length}</span>
                    </span>
                    <button
                      type="button"
                      disabled={safeLineIndex >= activeScene.lines.length - 1}
                      onClick={() => {
                        setSelectedLineIndex(
                          Math.min(activeScene.lines.length - 1, safeLineIndex + 1),
                        );
                        setPreviewChoices(false);
                      }}
                      className="p-1 rounded-md text-slate-300 hover:text-white hover:bg-white/10 disabled:opacity-30 transition-colors"
                      title="Dialog berikutnya"
                      aria-label="Dialog berikutnya"
                    >
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => handleDuplicateLine(safeLineIndex)}
                    className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/8 transition-colors"
                    title="Duplikasi dialog ini"
                    aria-label="Duplikasi dialog ini"
                  >
                    <Copy className="w-3.5 h-3.5" />
                  </button>
                  {activeScene.lines.length > 1 && (
                    <button
                      type="button"
                      onClick={() => handleDeleteLine(safeLineIndex)}
                      className="p-1.5 rounded-lg text-slate-400 hover:text-red-400 hover:bg-white/8 transition-colors"
                      title="Hapus dialog ini"
                      aria-label="Hapus dialog ini"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                <button
                  type="button"
                  onClick={handleAddLine}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#DC4C3E] hover:bg-[#C93E31] text-white text-xs font-semibold transition-colors whitespace-nowrap"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Dialog Baru</span>
                </button>
              </div>

              {/* CORE WRITING BLOCK: Speaker + Dialogue Text First */}
              <div className="p-5 space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs text-slate-400 mb-1.5">Pembicara</label>
                    <select
                      value={activeLine.speakerId ?? ''}
                      onChange={(e) => {
                        const val = e.target.value || null;
                        updateActiveLine((line) => {
                          let nextChars = line.stageCharacters;
                          if (val && !nextChars.some((c) => c.characterId === val)) {
                            const used = new Set(nextChars.map((c) => c.position));
                            const pos: CharacterPosition = !used.has('center')
                              ? 'center'
                              : !used.has('left')
                                ? 'left'
                                : 'right';
                            nextChars = [
                              ...nextChars,
                              { characterId: val, position: pos, expression: 'normal' },
                            ];
                          }
                          return { ...line, speakerId: val, stageCharacters: nextChars };
                        });
                      }}
                      className="w-full rounded-lg bg-[#0E1117] border border-white/12 px-3 py-2 text-sm text-white focus:outline-none focus:border-[#DC4C3E]"
                    >
                      <option value="">Narasi (Tanpa Pembicara)</option>
                      {project.characters.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <div className="flex items-center gap-1 mb-1.5">
                      <label className="text-xs text-slate-400">Nama Khusus</label>
                      <InfoTooltip text="Opsional. Mengganti nama pembicara yang tampil di kotak dialog khusus untuk baris ini saja." />
                    </div>
                    <input
                      type="text"
                      value={activeLine.speakerAlias ?? ''}
                      onChange={(e) =>
                        updateActiveLine((line) => ({ ...line, speakerAlias: e.target.value }))
                      }
                      placeholder="Contoh: Suara Misterius"
                      className="w-full rounded-lg bg-[#0E1117] border border-white/12 px-3 py-2 text-sm text-white placeholder:text-slate-600 focus:outline-none focus:border-[#DC4C3E]"
                    />
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <div className="flex items-center gap-1">
                      <label className="text-xs text-slate-400">Isi Dialog / Narasi</label>
                      <InfoTooltip
                        align="left"
                        text="Tulis percakapan atau narasi dialog ini. Tekan Ctrl+Enter (atau Cmd+Enter) untuk langsung membuat dialog berikutnya."
                      />
                    </div>
                    <span className="text-[11px] font-mono tabular-nums text-slate-500">
                      {activeLine.text.length} karakter
                    </span>
                  </div>
                  <textarea
                    ref={dialogueTextareaRef}
                    rows={3}
                    value={activeLine.text}
                    onChange={(e) =>
                      updateActiveLine((line) => ({ ...line, text: e.target.value }))
                    }
                    onKeyDown={(e) => {
                      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                        e.preventDefault();
                        handleAddLine();
                      }
                    }}
                    placeholder="Tulis percakapan atau narasi..."
                    className="w-full rounded-lg bg-[#0E1117] border border-white/12 px-3.5 py-2.5 text-sm text-white leading-relaxed placeholder:text-slate-600 focus:outline-none focus:border-[#DC4C3E] resize-y"
                  />
                </div>
              </div>

              {/* TABBED STAGING CONTROLS: Karakter | Latar | Efek & Suara | Media Sisipan */}
              <div className="border-t border-white/8">
                <div className="flex items-center border-b border-white/8 px-3 overflow-x-auto">
                  <button
                    type="button"
                    onClick={() => setLineTab('characters')}
                    className={`inline-flex items-center gap-1.5 px-3 py-2.5 text-xs font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                      lineTab === 'characters'
                        ? 'border-[#DC4C3E] text-white'
                        : 'border-transparent text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    <Users className="w-3.5 h-3.5" />
                    <span>Karakter</span>
                    {activeLine.stageCharacters.length > 0 && (
                      <span className="font-mono tabular-nums text-[#E8B86D]">
                        ({activeLine.stageCharacters.length})
                      </span>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => setLineTab('background')}
                    className={`inline-flex items-center gap-1.5 px-3 py-2.5 text-xs font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                      lineTab === 'background'
                        ? 'border-[#DC4C3E] text-white'
                        : 'border-transparent text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    <ImagePlus className="w-3.5 h-3.5" />
                    <span>Latar</span>
                    {hasActiveCustomBg && (
                      <span className="text-[11px] text-[#E8B86D]">· Kustom</span>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => setLineTab('effects')}
                    className={`inline-flex items-center gap-1.5 px-3 py-2.5 text-xs font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                      lineTab === 'effects'
                        ? 'border-[#DC4C3E] text-white'
                        : 'border-transparent text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>Efek &amp; Suara</span>
                    {hasActiveEffectsOrSfx && (
                      <span className="text-[11px] text-[#E8B86D]">· Aktif</span>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => setLineTab('media')}
                    className={`inline-flex items-center gap-1.5 px-3 py-2.5 text-xs font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                      lineTab === 'media'
                        ? 'border-[#DC4C3E] text-white'
                        : 'border-transparent text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {activeFeaturedYoutubeId ? (
                      <Video className="w-3.5 h-3.5" />
                    ) : (
                      <Image className="w-3.5 h-3.5" />
                    )}
                    <span>Media Sisipan</span>
                    {hasActiveMedia && (
                      <span className="text-[11px] text-[#E8B86D]">
                        · {activeFeaturedYoutubeId ? 'Video' : 'Foto'}
                      </span>
                    )}
                  </button>
                </div>

                {/* TAB 1: CHARACTERS ON STAGE */}
                {lineTab === 'characters' && (
                  <div className="p-5 space-y-3.5">
                    <div className="flex items-center gap-1.5">
                      <span className="text-xs font-medium text-slate-300">Karakter di Panggung</span>
                      <InfoTooltip
                        align="left"
                        text="Pilih karakter yang tampil pada dialog ini, lalu atur posisi, ekspresi, dan arah hadapnya."
                      />
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      {project.characters.length === 0 ? (
                        <button
                          type="button"
                          onClick={() => onNavigateTab('characters')}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-[#0E1117] text-[#E8B86D] hover:text-white border border-white/10 transition-colors whitespace-nowrap"
                        >
                          <UserPlus className="w-3.5 h-3.5" />
                          <span>Tambah di Tab Karakter</span>
                        </button>
                      ) : (
                        project.characters.map((char) => {
                          const onStage = activeLine.stageCharacters.some(
                            (sc) => sc.characterId === char.id,
                          );
                          return (
                            <button
                              key={char.id}
                              type="button"
                              onClick={() => handleToggleStageCharacter(char.id)}
                              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap border ${
                                onStage
                                  ? 'bg-white/14 text-white border-white/25'
                                  : 'bg-[#0E1117] text-slate-400 hover:text-white border-white/8'
                              }`}
                            >
                              <UserPlus className="w-3 h-3" />
                              <span>{char.name}</span>
                            </button>
                          );
                        })
                      )}
                    </div>

                    {activeLine.stageCharacters.length > 0 && (
                      <div className="divide-y divide-white/8 border-t border-white/8">
                        {activeLine.stageCharacters.map((sc) => {
                          const char = project.characters.find((c) => c.id === sc.characterId);
                          if (!char) return null;
                          const resolvedThumb = resolveCharacterImage(char, sc.expression);
                          return (
                            <div
                              key={sc.characterId}
                              className="py-2.5 flex flex-wrap items-center justify-between gap-2"
                            >
                              <div className="flex items-center gap-2 min-w-[100px]">
                                <div className="w-6 h-8 rounded overflow-hidden bg-[#0E1117] border border-white/10 shrink-0 flex items-center justify-center">
                                  {resolvedThumb.url ? (
                                    <img
                                      src={resolvePlayableImageUrl(resolvedThumb.url)}
                                      alt={char.name}
                                      referrerPolicy="no-referrer"
                                      onError={(e) => {
                                        const fallback = getGoogleDriveFallbackUrl(
                                          e.currentTarget.src,
                                        );
                                        if (fallback && e.currentTarget.src !== fallback) {
                                          e.currentTarget.src = fallback;
                                        }
                                      }}
                                      className="w-full h-full object-cover object-top"
                                    />
                                  ) : (
                                    <span
                                      className="text-[10px] font-bold"
                                      style={{ color: char.color }}
                                    >
                                      {char.name.slice(0, 1).toUpperCase()}
                                    </span>
                                  )}
                                </div>
                                <span
                                  className="text-xs font-semibold truncate"
                                  style={{ color: char.color }}
                                >
                                  {char.name}
                                </span>
                              </div>

                              <div className="flex flex-wrap items-center gap-2">
                                <div className="inline-flex rounded-md bg-[#0E1117] p-0.5 border border-white/10">
                                  {POSITIONS.map((pos) => (
                                    <button
                                      key={pos.value}
                                      type="button"
                                      onClick={() =>
                                        handleUpdateStageChar(sc.characterId, { position: pos.value })
                                      }
                                      className={`px-2 py-1 text-[11px] font-medium rounded transition-colors whitespace-nowrap ${
                                        sc.position === pos.value
                                          ? 'bg-white/15 text-white'
                                          : 'text-slate-400 hover:text-slate-200'
                                      }`}
                                    >
                                      {pos.label}
                                    </button>
                                  ))}
                                </div>

                                {(() => {
                                  const customExprs = char.customExpressions ?? [];
                                  const isValidExpr =
                                    CHARACTER_EXPRESSIONS.some((ex) => ex.value === sc.expression) ||
                                    customExprs.some((ce) => ce.id === sc.expression);
                                  const selectValue = isValidExpr ? sc.expression : 'normal';
                                  const renderBuiltinOptions = () =>
                                    CHARACTER_EXPRESSIONS.map((ex) => {
                                      const hasCustomPhoto =
                                        ex.value !== 'normal' &&
                                        Boolean(char.expressionImages?.[ex.value]?.trim());
                                      const resolvedLabel = getBuiltinExpressionLabel(
                                        char,
                                        ex.value,
                                      );
                                      return (
                                        <option key={ex.value} value={ex.value}>
                                          {hasCustomPhoto
                                            ? `${resolvedLabel} · Foto khusus`
                                            : resolvedLabel}
                                        </option>
                                      );
                                    });

                                  return (
                                    <select
                                      value={selectValue}
                                      onChange={(e) =>
                                        handleUpdateStageChar(sc.characterId, {
                                          expression: e.target.value as CharacterExpression,
                                        })
                                      }
                                      className="rounded-md bg-[#0E1117] border border-white/10 px-2 py-1 text-[11px] text-slate-200 focus:outline-none focus:border-[#DC4C3E] max-w-[180px]"
                                    >
                                      {customExprs.length > 0 ? (
                                        <>
                                          <optgroup label="Ekspresi Bawaan">
                                            {renderBuiltinOptions()}
                                          </optgroup>
                                          <optgroup label="Ekspresi Kustom">
                                            {customExprs.map((ce) => {
                                              const hasPhoto = Boolean(ce.imageUrl?.trim());
                                              return (
                                                <option key={ce.id} value={ce.id}>
                                                  {hasPhoto ? `${ce.label} · Foto khusus` : ce.label}
                                                </option>
                                              );
                                            })}
                                          </optgroup>
                                        </>
                                      ) : (
                                        renderBuiltinOptions()
                                      )}
                                    </select>
                                  );
                                })()}

                                <button
                                  type="button"
                                  onClick={() =>
                                    handleUpdateStageChar(sc.characterId, { flipX: !sc.flipX })
                                  }
                                  className={`p-1.5 rounded-md border transition-colors ${
                                    sc.flipX
                                      ? 'bg-white/15 border-white/25 text-white'
                                      : 'bg-[#0E1117] border-white/10 text-slate-400 hover:text-white'
                                  }`}
                                  title="Balik arah karakter"
                                  aria-label="Balik arah karakter"
                                >
                                  <FlipHorizontal2 className="w-3.5 h-3.5" />
                                </button>

                                <button
                                  type="button"
                                  onClick={() => handleToggleStageCharacter(sc.characterId)}
                                  className="p-1.5 rounded-md text-slate-500 hover:text-red-400 transition-colors"
                                  title="Turunkan dari panggung"
                                  aria-label={`Turunkan ${char.name} dari panggung`}
                                >
                                  <X className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}

                {/* TAB 2: CUSTOM PER-DIALOGUE BACKGROUND (GOOGLE DRIVE) */}
                {lineTab === 'background' && (
                  <div className="p-5 space-y-3.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="inline-flex items-center gap-1.5">
                        <span className="text-xs font-medium text-slate-300">
                          Latar Khusus Dialog
                        </span>
                        <InfoTooltip
                          align="left"
                          text="Ganti gambar latar panggung khusus untuk dialog ini saja melalui unggah langsung ke folder Latar di Google Drive atau pilih dari aset novel ini. Kosongkan untuk mengikuti latar bawaan babak."
                        />
                      </div>
                      {hasActiveCustomBg && (
                        <button
                          type="button"
                          onClick={() => {
                            setCustomBgNotice(null);
                            updateActiveLine((line) => ({
                              ...line,
                              customBackgroundUrl: '',
                            }));
                          }}
                          className="inline-flex items-center gap-1 text-xs font-medium text-slate-400 hover:text-red-400 transition-colors whitespace-nowrap"
                        >
                          <X className="w-3.5 h-3.5" />
                          <span>Pakai Latar Babak</span>
                        </button>
                      )}
                    </div>

                    <input
                      ref={customBgFileRef}
                      type="file"
                      accept="image/*"
                      onChange={(e) =>
                        void handleDirectDriveFileChange(
                          'custom_bg',
                          'latar',
                          'image',
                          'Pilih Latar Khusus Dialog',
                          e,
                        )
                      }
                      className="hidden"
                    />

                    <div className="flex flex-wrap items-center gap-2.5">
                      {hasActiveCustomBg && (
                        <div className="w-24 aspect-video rounded-md overflow-hidden bg-[#0E1117] border border-white/15 shrink-0">
                          <img
                            src={resolvePlayableImageUrl(activeLine.customBackgroundUrl)}
                            alt="Pratinjau latar khusus"
                            referrerPolicy="no-referrer"
                            onError={(e) => {
                              const fallback = getGoogleDriveFallbackUrl(e.currentTarget.src);
                              if (fallback && e.currentTarget.src !== fallback) {
                                e.currentTarget.src = fallback;
                              }
                            }}
                            className="w-full h-full object-cover"
                          />
                        </div>
                      )}

                      <div className="flex flex-wrap items-center gap-2 flex-1 min-w-0">
                        <button
                          type="button"
                          disabled={driveUploadingTarget === 'custom_bg'}
                          onClick={() =>
                            triggerDirectDriveUpload(
                              'custom_bg',
                              'latar',
                              'image',
                              'Pilih Latar Khusus Dialog',
                              customBgFileRef,
                              activeLine.customBackgroundUrl,
                            )
                          }
                          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#DC4C3E] hover:bg-[#C93E31] disabled:opacity-60 text-xs font-semibold text-white transition-colors whitespace-nowrap"
                        >
                          {driveUploadingTarget === 'custom_bg' ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Upload className="w-3.5 h-3.5" />
                          )}
                          <span>
                            {driveUploadingTarget === 'custom_bg'
                              ? 'Mengunggah...'
                              : 'Unggah ke Drive'}
                          </span>
                        </button>

                        <button
                          type="button"
                          disabled={driveUploadingTarget === 'custom_bg'}
                          onClick={() =>
                            openDrivePickerFor(
                              'custom_bg',
                              'latar',
                              'image',
                              'Pilih Latar Khusus Dialog',
                              activeLine.customBackgroundUrl,
                            )
                          }
                          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-white/8 hover:bg-white/14 disabled:opacity-60 text-xs font-medium text-slate-200 transition-colors whitespace-nowrap"
                        >
                          <FolderOpen className="w-3.5 h-3.5 text-[#E8B86D]" />
                          <span>Pilih dari Aset Drive</span>
                        </button>
                      </div>
                    </div>

                    {customBgNotice && (
                      <p className="text-[11px] text-[#73C29B]">{customBgNotice}</p>
                    )}

                    {(() => {
                      const seenUrls = new Set<string>();
                      const quickBgs: { id: string; label: string; url: string }[] = [];

                      for (const sc of project.scenes) {
                        for (const ln of sc.lines) {
                          const u = ln.customBackgroundUrl?.trim();
                          if (u && !seenUrls.has(u)) {
                            seenUrls.add(u);
                            quickBgs.push({
                              id: `custom-${u}`,
                              label: deriveImageLabel(u),
                              url: u,
                            });
                          }
                        }
                      }

                      for (const bg of project.backgrounds) {
                        const u = bg.imageUrl?.trim();
                        if (u && !seenUrls.has(u)) {
                          seenUrls.add(u);
                          quickBgs.push({ id: `bg-${bg.id}`, label: bg.name, url: u });
                        }
                      }

                      if (quickBgs.length === 0) return null;
                      return (
                        <div className="pt-1 flex flex-wrap gap-1.5">
                          {quickBgs.slice(0, 10).map((item) => {
                            const isChosen =
                              activeLine.customBackgroundUrl?.trim() === item.url.trim();
                            return (
                              <button
                                key={item.id}
                                type="button"
                                onClick={() => {
                                  setCustomBgNotice(null);
                                  updateActiveLine((line) => ({
                                    ...line,
                                    customBackgroundUrl: isChosen ? '' : item.url,
                                  }));
                                }}
                                className={`inline-flex items-center gap-1.5 pl-1 pr-2.5 py-1 rounded-md text-[11px] font-medium border transition-colors max-w-[180px] ${
                                  isChosen
                                    ? 'bg-[#E8B86D]/18 border-[#E8B86D]/50 text-white'
                                    : 'bg-[#0E1117] border-white/10 text-slate-300 hover:border-white/20 hover:text-white'
                                }`}
                              >
                                <img
                                  src={resolvePlayableImageUrl(item.url)}
                                  alt={item.label}
                                  referrerPolicy="no-referrer"
                                  onError={(e) => {
                                    const fallback = getGoogleDriveFallbackUrl(e.currentTarget.src);
                                    if (fallback && e.currentTarget.src !== fallback) {
                                      e.currentTarget.src = fallback;
                                    }
                                  }}
                                  className="w-6 h-4 rounded object-cover shrink-0 bg-black/40"
                                />
                                <span className="truncate">{item.label}</span>
                              </button>
                            );
                          })}
                        </div>
                      );
                    })()}
                  </div>
                )}

                {/* TAB 3: STAGE EFFECT & DIALOGUE SFX (PRESET + CUSTOM) */}
                {lineTab === 'effects' && (
                  <div className="p-5 space-y-4">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <div className="flex items-center gap-1 mb-1.5">
                          <label className="text-xs text-slate-400">Efek Panggung</label>
                          <InfoTooltip
                            align="left"
                            text="Efek atmosfer visual khusus saat dialog ini tampil (bokeh, hujan, kelopak bunga, kilatan, getaran, dll)."
                          />
                        </div>
                        <select
                          value={activeLine.effect ?? 'none'}
                          onChange={(e) =>
                            updateActiveLine((line) => ({
                              ...line,
                              effect: e.target.value as StageEffect,
                            }))
                          }
                          className="w-full rounded-lg bg-[#0E1117] border border-white/12 px-3 py-2 text-sm text-white focus:outline-none focus:border-[#DC4C3E]"
                        >
                          {STAGE_EFFECTS.map((ef) => (
                            <option key={ef.value} value={ef.value}>
                              {ef.label}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <div className="flex items-center gap-1 mb-1.5">
                          <label className="text-xs text-slate-400">Suara Pembuka</label>
                          <InfoTooltip text="Efek suara bawaan yang otomatis berbunyi saat dialog ini mulai ditampilkan." />
                        </div>
                        <div className="flex items-center gap-2">
                          <select
                            value={activeLine.soundEffect ?? 'none'}
                            onChange={(e) => {
                              const nextSfx = e.target.value as DialogueSfx;
                              updateActiveLine((line) => ({
                                ...line,
                                soundEffect: nextSfx,
                              }));
                              if (nextSfx === 'none') {
                                vnSound.stopDialogueSfx();
                              } else {
                                vnSound.playDialogueSfx(nextSfx, true, activeLineSfxVolume);
                              }
                            }}
                            className="flex-1 min-w-0 rounded-lg bg-[#0E1117] border border-white/12 px-3 py-2 text-sm text-white focus:outline-none focus:border-[#DC4C3E]"
                          >
                            {DIALOGUE_SFX_OPTIONS.map((opt) => (
                              <option key={opt.value} value={opt.value}>
                                {opt.label}
                              </option>
                            ))}
                          </select>
                          <button
                            type="button"
                            disabled={!activeLine.soundEffect || activeLine.soundEffect === 'none'}
                            onClick={() =>
                              vnSound.playDialogueSfx(
                                activeLine.soundEffect,
                                true,
                                activeLineSfxVolume,
                              )
                            }
                            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-white/8 hover:bg-white/14 disabled:opacity-35 disabled:cursor-not-allowed text-xs font-medium text-white transition-colors shrink-0 whitespace-nowrap"
                            title="Tes suara bawaan"
                          >
                            <Volume2 className="w-3.5 h-3.5 text-[#E8B86D]" />
                            <span>Tes</span>
                          </button>
                        </div>
                      </div>
                    </div>

                    {/* Custom SFX (Google Drive SFX folder) */}
                    <div className="pt-4 border-t border-white/8 space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="inline-flex items-center gap-1.5">
                          <Music className="w-3.5 h-3.5 text-[#E8B86D]" />
                          <label className="text-xs font-medium text-slate-300">SFX Kustom</label>
                          <InfoTooltip
                            align="left"
                            text="Opsional (menggantikan suara bawaan). Unggah audio MP3/WAV/OGG langsung ke folder SFX novel ini di Google Drive atau pilih aset SFX yang sudah tersimpan."
                          />
                        </div>
                        {activeLine.customSfxUrl?.trim() && (
                          <button
                            type="button"
                            onClick={() => {
                              vnSound.stopDialogueSfx();
                              setCustomSfxNotice(null);
                              setCustomSfxError(null);
                              updateActiveLine((line) => ({
                                ...line,
                                customSfxUrl: '',
                              }));
                            }}
                            className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-400 hover:text-red-400 transition-colors"
                          >
                            <X className="w-3 h-3" />
                            <span>Hapus SFX</span>
                          </button>
                        )}
                      </div>

                      <input
                        ref={customSfxFileRef}
                        type="file"
                        accept="audio/mpeg,audio/wav,audio/ogg,audio/mp4,audio/webm,audio/aac,.mp3,.wav,.ogg,.m4a"
                        onChange={(e) =>
                          void handleDirectDriveFileChange(
                            'sfx',
                            'sfx',
                            'audio',
                            'Pilih SFX Kustom dari Drive',
                            e,
                          )
                        }
                        className="hidden"
                      />

                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          disabled={driveUploadingTarget === 'sfx'}
                          onClick={() =>
                            triggerDirectDriveUpload(
                              'sfx',
                              'sfx',
                              'audio',
                              'Pilih SFX Kustom dari Drive',
                              customSfxFileRef,
                              activeLine.customSfxUrl,
                            )
                          }
                          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#DC4C3E] hover:bg-[#C93E31] disabled:opacity-60 text-xs font-semibold text-white transition-colors whitespace-nowrap"
                        >
                          {driveUploadingTarget === 'sfx' ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Upload className="w-3.5 h-3.5" />
                          )}
                          <span>
                            {driveUploadingTarget === 'sfx'
                              ? 'Mengunggah...'
                              : 'Unggah SFX ke Drive'}
                          </span>
                        </button>

                        <button
                          type="button"
                          disabled={driveUploadingTarget === 'sfx'}
                          onClick={() =>
                            openDrivePickerFor(
                              'sfx',
                              'sfx',
                              'audio',
                              'Pilih SFX Kustom dari Drive',
                              activeLine.customSfxUrl,
                            )
                          }
                          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-white/8 hover:bg-white/14 disabled:opacity-60 text-xs font-medium text-slate-200 transition-colors whitespace-nowrap"
                        >
                          <FolderOpen className="w-3.5 h-3.5 text-[#E8B86D]" />
                          <span>Pilih dari Aset Drive</span>
                        </button>

                        {activeLine.customSfxUrl?.trim() && (
                          <button
                            type="button"
                            disabled={customSfxTesting}
                            onClick={() => void handleTestCustomSfx(activeLine.customSfxUrl)}
                            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-white/10 hover:bg-white/16 disabled:opacity-50 text-xs font-medium text-white transition-colors shrink-0 whitespace-nowrap"
                            title="Tes putar SFX kustom"
                          >
                            {customSfxTesting ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin text-[#E8B86D]" />
                            ) : (
                              <Volume2 className="w-3.5 h-3.5 text-[#E8B86D]" />
                            )}
                            <span>
                              {customSfxTesting
                                ? 'Memuat...'
                                : `Tes (${deriveAudioLabel(activeLine.customSfxUrl)})`}
                            </span>
                          </button>
                        )}
                      </div>

                      {customSfxError ? (
                        <p className="text-[11px] text-red-400 leading-snug">{customSfxError}</p>
                      ) : customSfxNotice ? (
                        <p className="text-[11px] text-[#73C29B] leading-snug">{customSfxNotice}</p>
                      ) : null}

                      {(() => {
                        const seenUrls = new Set<string>();
                        const reusableSfx: { label: string; url: string }[] = [];

                        for (const item of githubSfxCatalog) {
                          const u = item.url.trim();
                          if (u && !seenUrls.has(u)) {
                            seenUrls.add(u);
                            reusableSfx.push({ label: item.label, url: u });
                          }
                        }

                        for (const sc of project.scenes) {
                          for (const ln of sc.lines) {
                            const u = ln.customSfxUrl?.trim();
                            if (u && !seenUrls.has(u)) {
                              seenUrls.add(u);
                              reusableSfx.push({ label: deriveAudioLabel(u), url: u });
                            }
                          }
                        }

                        if (reusableSfx.length === 0) return null;
                        return (
                          <div className="pt-1 flex flex-wrap gap-1.5">
                              {reusableSfx.slice(0, 10).map((item) => {
                                const isSelected = activeLine.customSfxUrl?.trim() === item.url;
                                return (
                                  <button
                                    key={item.url}
                                    type="button"
                                    onClick={() => {
                                      setCustomSfxError(null);
                                      setCustomSfxNotice(null);
                                      const nextUrl = isSelected ? '' : item.url;
                                      updateActiveLine((line) => ({
                                        ...line,
                                        customSfxUrl: nextUrl,
                                      }));
                                      if (nextUrl) {
                                        void handleTestCustomSfx(nextUrl);
                                      } else {
                                        vnSound.stopDialogueSfx();
                                      }
                                    }}
                                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-medium border transition-colors max-w-[190px] ${
                                      isSelected
                                        ? 'bg-emerald-500/18 border-emerald-400/50 text-emerald-200'
                                        : 'bg-[#0E1117] border-white/10 text-slate-300 hover:border-white/20 hover:text-white'
                                    }`}
                                  >
                                    <Volume2 className="w-3 h-3 shrink-0 text-[#E8B86D]" />
                                    <span className="truncate">{item.label}</span>
                                  </button>
                                );
                              })}
                          </div>
                        );
                      })()}
                    </div>

                    {/* Per-Dialogue SFX Volume Override (Creator-Only) */}
                    <div className="pt-4 border-t border-white/8 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <div className="inline-flex items-center gap-1.5">
                          <Volume2 className="w-3.5 h-3.5 text-[#E8B86D]" />
                          <label
                            htmlFor="line-sfx-volume"
                            className="text-xs font-medium text-slate-300"
                          >
                            Volume SFX Dialog Ini
                          </label>
                          <InfoTooltip
                            align="left"
                            text="Mengatur volume khusus untuk suara pembuka atau SFX kustom di dialog ini. Kosongkan (Reset) agar mengikuti setelan SFX Default Novel."
                          />
                        </div>
                        <div className="flex items-center gap-2">
                          <span
                            className={`text-[11px] ${
                              typeof activeLine.sfxVolume === 'number'
                                ? 'text-[#E8B86D]'
                                : 'text-slate-500'
                            }`}
                          >
                            {typeof activeLine.sfxVolume === 'number'
                              ? 'Kustom Dialog'
                              : 'Default Novel'}
                          </span>
                          <span className="text-xs font-mono tabular-nums text-white w-9 text-right">
                            {activeLineSfxVolume}%
                          </span>
                          {typeof activeLine.sfxVolume === 'number' && (
                            <button
                              type="button"
                              onClick={() =>
                                updateActiveLine((line) => {
                                  const next = { ...line };
                                  delete next.sfxVolume;
                                  return next;
                                })
                              }
                              className="inline-flex items-center gap-1 text-[11px] text-slate-400 hover:text-white transition-colors"
                              title="Kembalikan ke volume SFX default novel"
                            >
                              <RotateCcw className="w-3 h-3" />
                              <span>Reset</span>
                            </button>
                          )}
                        </div>
                      </div>
                      <input
                        id="line-sfx-volume"
                        type="range"
                        min={0}
                        max={100}
                        step={1}
                        value={activeLineSfxVolume}
                        onChange={(e) => {
                          const nextVol = clampVolumePercent(e.target.value, DEFAULT_SFX_VOLUME);
                          updateActiveLine((line) => ({ ...line, sfxVolume: nextVol }));
                        }}
                        className="w-full accent-[#DC4C3E] cursor-pointer"
                      />
                    </div>

                    {/* Voice Over Dialog (Google Drive Voice Subfolder + Auto-Synced Text Speed + Lock/Cut Mode) */}
                    <div className="pt-4 border-t border-white/8 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="inline-flex items-center gap-1.5">
                          <Mic className="w-3.5 h-3.5 text-[#E8B86D]" />
                          <label className="text-xs font-medium text-slate-300">
                            Voice Over Dialog (MP3 — Folder Voice Drive)
                          </label>
                          <InfoTooltip
                            align="left"
                            text="Unggah rekaman suara karakter (MP3/WAV/OGG/M4A) ke subfolder khusus Voice di Google Drive novel ini. Laju ketikan teks akan otomatis menyesuaikan durasi MP3, dan BGM otomatis mengecil saat suara berbicara."
                          />
                        </div>
                        {activeLine.voiceUrl?.trim() && (
                          <button
                            type="button"
                            onClick={() => {
                              vnSound.stopVoiceOver();
                              setVoiceNotice(null);
                              setVoiceError(null);
                              setVoiceDurationSec(null);
                              updateActiveLine((line) => ({
                                ...line,
                                voiceUrl: '',
                              }));
                            }}
                            className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-400 hover:text-red-400 transition-colors"
                          >
                            <X className="w-3 h-3" />
                            <span>Hapus Voice</span>
                          </button>
                        )}
                      </div>

                      <input
                        ref={voiceFileRef}
                        type="file"
                        accept="audio/mpeg,audio/wav,audio/ogg,audio/mp4,audio/webm,audio/aac,.mp3,.wav,.ogg,.m4a"
                        onChange={(e) =>
                          void handleDirectDriveFileChange(
                            'voice',
                            'voice',
                            'audio',
                            'Pilih Voice Over dari Drive',
                            e,
                          )
                        }
                        className="hidden"
                      />

                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          disabled={driveUploadingTarget === 'voice'}
                          onClick={() =>
                            triggerDirectDriveUpload(
                              'voice',
                              'voice',
                              'audio',
                              'Pilih Voice Over dari Drive',
                              voiceFileRef,
                              activeLine.voiceUrl,
                            )
                          }
                          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#DC4C3E] hover:bg-[#C93E31] disabled:opacity-60 text-xs font-semibold text-white transition-colors whitespace-nowrap"
                        >
                          {driveUploadingTarget === 'voice' ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Upload className="w-3.5 h-3.5" />
                          )}
                          <span>
                            {driveUploadingTarget === 'voice'
                              ? 'Mengunggah...'
                              : 'Unggah Voice ke Drive'}
                          </span>
                        </button>

                        <button
                          type="button"
                          disabled={driveUploadingTarget === 'voice'}
                          onClick={() =>
                            openDrivePickerFor(
                              'voice',
                              'voice',
                              'audio',
                              'Pilih Voice Over dari Drive',
                              activeLine.voiceUrl,
                            )
                          }
                          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-white/8 hover:bg-white/14 disabled:opacity-60 text-xs font-medium text-slate-200 transition-colors whitespace-nowrap"
                        >
                          <FolderOpen className="w-3.5 h-3.5 text-[#E8B86D]" />
                          <span>Pilih dari Aset Drive</span>
                        </button>

                        {activeLine.voiceUrl?.trim() && (
                          <button
                            type="button"
                            disabled={voiceTesting && !voicePlayingState}
                            onClick={() => void handleTestVoiceOver(activeLine.voiceUrl)}
                            className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium transition-colors shrink-0 whitespace-nowrap ${
                              voicePlayingState
                                ? 'bg-amber-500/20 border border-amber-400/40 text-amber-200 hover:bg-amber-500/30'
                                : 'bg-white/10 hover:bg-white/16 text-white'
                            }`}
                            title="Tes putar atau hentikan Voice Over"
                          >
                            {voiceTesting && !voicePlayingState ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin text-[#E8B86D]" />
                            ) : voicePlayingState ? (
                              <Pause className="w-3.5 h-3.5 text-amber-300" />
                            ) : (
                              <Volume2 className="w-3.5 h-3.5 text-[#E8B86D]" />
                            )}
                            <span>
                              {voiceTesting && !voicePlayingState
                                ? 'Memuat...'
                                : voicePlayingState
                                  ? 'Hentikan Voice'
                                  : `Tes (${deriveAudioLabel(activeLine.voiceUrl)}${
                                      voiceDurationSec
                                        ? ` · ${voiceDurationSec.toFixed(1)} dtk`
                                        : ''
                                    })`}
                            </span>
                          </button>
                        )}
                      </div>

                      {voiceError ? (
                        <p className="text-[11px] text-red-400 leading-snug">{voiceError}</p>
                      ) : voiceNotice ? (
                        <p className="text-[11px] text-[#73C29B] leading-snug">{voiceNotice}</p>
                      ) : null}

                      {(() => {
                        const seenUrls = new Set<string>();
                        const reusableVoices: { label: string; url: string }[] = [];

                        for (const sc of project.scenes) {
                          for (const ln of sc.lines) {
                            const u = ln.voiceUrl?.trim();
                            if (u && !seenUrls.has(u)) {
                              seenUrls.add(u);
                              reusableVoices.push({ label: deriveAudioLabel(u), url: u });
                            }
                          }
                        }

                        if (reusableVoices.length === 0) return null;
                        return (
                          <div className="pt-0.5 flex flex-wrap gap-1.5">
                            {reusableVoices.slice(0, 10).map((item) => {
                              const isSelected = activeLine.voiceUrl?.trim() === item.url;
                              return (
                                <button
                                  key={item.url}
                                  type="button"
                                  onClick={() => {
                                    setVoiceError(null);
                                    setVoiceNotice(null);
                                    const nextUrl = isSelected ? '' : item.url;
                                    updateActiveLine((line) => ({
                                      ...line,
                                      voiceUrl: nextUrl,
                                    }));
                                    if (nextUrl) {
                                      void handleTestVoiceOver(nextUrl);
                                    } else {
                                      vnSound.stopVoiceOver();
                                    }
                                  }}
                                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-medium border transition-colors max-w-[190px] ${
                                    isSelected
                                      ? 'bg-violet-500/20 border-violet-400/50 text-violet-200'
                                      : 'bg-[#0E1117] border-white/10 text-slate-300 hover:border-white/20 hover:text-white'
                                  }`}
                                >
                                  <Mic className="w-3 h-3 shrink-0 text-[#E8B86D]" />
                                  <span className="truncate">{item.label}</span>
                                </button>
                              );
                            })}
                          </div>
                        );
                      })()}

                      {/* Per-Dialogue Voice Advance Mode & Voice Volume Controls */}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                        <div>
                          <div className="flex items-center gap-1 mb-1.5">
                            <Lock className="w-3 h-3 text-[#E8B86D]" />
                            <label
                              htmlFor="line-voice-advance-mode"
                              className="text-xs text-slate-300"
                            >
                              Saat Pembaca Menekan Spasi / Lanjut
                            </label>
                            <InfoTooltip
                              align="left"
                              text="Mode Tahan: pembaca tidak bisa mempercepat atau lanjut sampai voice selesai. Mode Potong: pembaca boleh mempercepat/lanjut dan suara voice langsung dipotong agar tidak tumpang tindih."
                            />
                          </div>
                          <select
                            id="line-voice-advance-mode"
                            value={activeLine.voiceAdvanceMode ?? ''}
                            onChange={(e) => {
                              const val = e.target.value as '' | VoiceAdvanceMode;
                              updateActiveLine((line) => {
                                const next = { ...line };
                                if (val === 'lock' || val === 'cut') {
                                  next.voiceAdvanceMode = val;
                                } else {
                                  delete next.voiceAdvanceMode;
                                }
                                return next;
                              });
                            }}
                            className="w-full rounded-lg bg-[#0E1117] border border-white/12 px-3 py-2 text-xs text-white focus:outline-none focus:border-[#DC4C3E]"
                          >
                            <option value="">
                              Ikuti Default Novel (
                              {(project.defaultVoiceAdvanceMode ?? DEFAULT_VOICE_ADVANCE_MODE) ===
                              'lock'
                                ? 'Tahan Sampai Selesai'
                                : 'Potong Suara Saat Dilewati'}
                              )
                            </option>
                            <option value="lock">
                              Tahan Dialog (Tunggu Voice Selesai)
                            </option>
                            <option value="cut">
                              Potong Suara (Bisa Lewati &amp; Hentikan Voice)
                            </option>
                          </select>
                        </div>

                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between gap-2">
                            <div className="inline-flex items-center gap-1">
                              <Volume2 className="w-3.5 h-3.5 text-[#E8B86D]" />
                              <label
                                htmlFor="line-voice-volume"
                                className="text-xs text-slate-300"
                              >
                                Volume Voice Dialog Ini
                              </label>
                            </div>
                            <div className="flex items-center gap-2">
                              <span
                                className={`text-[11px] ${
                                  typeof activeLine.voiceVolume === 'number'
                                    ? 'text-[#E8B86D]'
                                    : 'text-slate-500'
                                }`}
                              >
                                {typeof activeLine.voiceVolume === 'number'
                                  ? 'Kustom'
                                  : 'Default'}
                              </span>
                              <span className="text-xs font-mono tabular-nums text-white w-9 text-right">
                                {activeLineVoiceVolume}%
                              </span>
                              {typeof activeLine.voiceVolume === 'number' && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    updateActiveLine((line) => {
                                      const next = { ...line };
                                      delete next.voiceVolume;
                                      return next;
                                    })
                                  }
                                  className="inline-flex items-center gap-1 text-[11px] text-slate-400 hover:text-white transition-colors"
                                  title="Kembalikan ke volume Voice default novel"
                                >
                                  <RotateCcw className="w-3 h-3" />
                                  <span>Reset</span>
                                </button>
                              )}
                            </div>
                          </div>
                          <input
                            id="line-voice-volume"
                            type="range"
                            min={0}
                            max={100}
                            step={1}
                            value={activeLineVoiceVolume}
                            onChange={(e) => {
                              const nextVol = clampVolumePercent(
                                e.target.value,
                                DEFAULT_VOICE_VOLUME,
                              );
                              updateActiveLine((line) => ({ ...line, voiceVolume: nextVol }));
                              vnSound.setActiveVoiceVolume(nextVol);
                            }}
                            className="w-full accent-[#DC4C3E] cursor-pointer"
                          />
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {/* TAB 4: FEATURED MEDIA INSERT (GOOGLE DRIVE PHOTO OR YOUTUBE VIDEO) */}
                {lineTab === 'media' && (
                  <div className="p-5 space-y-3.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="inline-flex items-center gap-1.5">
                        <span className="text-xs font-medium text-slate-300">
                          Foto / Video YouTube Sisipan
                        </span>
                        <InfoTooltip
                          align="left"
                          text="Tampilkan foto dari Google Drive (folder Media) atau video YouTube interaktif di atas panggung tanpa menutupi latar sepenuhnya."
                        />
                        {activeFeaturedYoutubeId && (
                          <span className="text-[11px] font-medium text-[#73C29B]">· YouTube</span>
                        )}
                      </div>
                      {activeLine.featuredImageUrl?.trim() && (
                        <button
                          type="button"
                          onClick={() => {
                            setFeaturedPhotoGdriveNotice(null);
                            setYoutubeMediaDraft('');
                            updateActiveLine((line) => ({
                              ...line,
                              featuredImageUrl: '',
                            }));
                          }}
                          className="inline-flex items-center gap-1 text-xs font-medium text-slate-400 hover:text-red-400 transition-colors whitespace-nowrap"
                        >
                          <X className="w-3.5 h-3.5" />
                          <span>{activeFeaturedYoutubeId ? 'Hapus Video' : 'Hapus Foto'}</span>
                        </button>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2.5">
                      <div className="inline-flex rounded-lg bg-[#0E1117] p-0.5 border border-white/10">
                        <button
                          type="button"
                          onClick={() => setMediaInputMode('photo')}
                          className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-[11px] font-medium transition-colors whitespace-nowrap ${
                            mediaInputMode === 'photo'
                              ? 'bg-[#DC4C3E] text-white'
                              : 'text-slate-400 hover:text-slate-200'
                          }`}
                        >
                          <Image className="w-3 h-3" />
                          <span>Foto (Drive)</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setMediaInputMode('youtube');
                            setYoutubeMediaDraft(
                              activeFeaturedYoutubeId ? activeLine.featuredImageUrl ?? '' : '',
                            );
                          }}
                          className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-[11px] font-medium transition-colors whitespace-nowrap ${
                            mediaInputMode === 'youtube'
                              ? 'bg-[#DC4C3E] text-white'
                              : 'text-slate-400 hover:text-slate-200'
                          }`}
                        >
                          <Video className="w-3 h-3" />
                          <span>Video YouTube</span>
                        </button>
                      </div>

                      <div className="inline-flex rounded-lg bg-[#0E1117] p-0.5 border border-white/10 shrink-0">
                        {POSITIONS.map((pos) => {
                          const activePos = activeLine.featuredImagePosition ?? 'center';
                          return (
                            <button
                              key={pos.value}
                              type="button"
                              onClick={() =>
                                updateActiveLine((line) => ({
                                  ...line,
                                  featuredImagePosition: pos.value,
                                }))
                              }
                              className={`px-2.5 py-1.5 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap ${
                                activePos === pos.value
                                  ? 'bg-white/15 text-white'
                                  : 'text-slate-400 hover:text-slate-200'
                              }`}
                            >
                              {pos.label}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <input
                      ref={mediaPhotoFileRef}
                      type="file"
                      accept="image/*"
                      onChange={(e) =>
                        void handleDirectDriveFileChange(
                          'media',
                          'media',
                          'image',
                          'Pilih Foto Sisipan dari Drive',
                          e,
                        )
                      }
                      className="hidden"
                    />

                    {mediaInputMode === 'photo' ? (
                      <div className="flex flex-wrap items-center gap-2.5">
                        {activeLine.featuredImageUrl?.trim() && !activeFeaturedYoutubeId && (
                          <div className="w-20 h-14 rounded-md overflow-hidden bg-[#0E1117] border border-white/15 shrink-0">
                            <img
                              src={resolvePlayableImageUrl(activeLine.featuredImageUrl)}
                              alt="Pratinjau foto sisipan"
                              referrerPolicy="no-referrer"
                              onError={(e) => {
                                const fallback = getGoogleDriveFallbackUrl(e.currentTarget.src);
                                if (fallback && e.currentTarget.src !== fallback) {
                                  e.currentTarget.src = fallback;
                                }
                              }}
                              className="w-full h-full object-cover"
                            />
                          </div>
                        )}
                        <button
                          type="button"
                          disabled={driveUploadingTarget === 'media'}
                          onClick={() =>
                            triggerDirectDriveUpload(
                              'media',
                              'media',
                              'image',
                              'Pilih Foto Sisipan dari Drive',
                              mediaPhotoFileRef,
                              activeFeaturedYoutubeId ? undefined : activeLine.featuredImageUrl,
                            )
                          }
                          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#DC4C3E] hover:bg-[#C93E31] disabled:opacity-60 text-xs font-semibold text-white transition-colors whitespace-nowrap"
                        >
                          {driveUploadingTarget === 'media' ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Upload className="w-3.5 h-3.5" />
                          )}
                          <span>
                            {driveUploadingTarget === 'media'
                              ? 'Mengunggah...'
                              : 'Unggah Foto ke Drive'}
                          </span>
                        </button>

                        <button
                          type="button"
                          disabled={driveUploadingTarget === 'media'}
                          onClick={() =>
                            openDrivePickerFor(
                              'media',
                              'media',
                              'image',
                              'Pilih Foto Sisipan dari Drive',
                              activeFeaturedYoutubeId ? undefined : activeLine.featuredImageUrl,
                            )
                          }
                          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-white/8 hover:bg-white/14 disabled:opacity-60 text-xs font-medium text-slate-200 transition-colors whitespace-nowrap"
                        >
                          <FolderOpen className="w-3.5 h-3.5 text-[#E8B86D]" />
                          <span>Pilih dari Aset Drive</span>
                        </button>
                      </div>
                    ) : (
                      <div className="space-y-1.5">
                        <input
                          type="url"
                          value={youtubeMediaDraft}
                          onChange={(e) => {
                            const rawValue = e.target.value;
                            setYoutubeMediaDraft(rawValue);
                            const trimmed = rawValue.trim();
                            if (!trimmed) {
                              setFeaturedPhotoGdriveNotice(null);
                              updateActiveLine((line) => ({
                                ...line,
                                featuredImageUrl: '',
                              }));
                              return;
                            }
                            const ytId = extractYouTubeVideoId(trimmed);
                            if (ytId) {
                              setFeaturedPhotoGdriveNotice('Video YouTube valid dan siap diputar.');
                              updateActiveLine((line) => ({
                                ...line,
                                featuredImageUrl: getYouTubeCanonicalUrl(ytId),
                                featuredImagePosition: line.featuredImagePosition ?? 'center',
                              }));
                            } else {
                              setFeaturedPhotoGdriveNotice(
                                'Masukkan tautan YouTube yang valid (youtu.be atau youtube.com/watch). Untuk foto, gunakan tab Foto (Drive).',
                              );
                            }
                          }}
                          placeholder="https://youtu.be/... atau https://www.youtube.com/watch?v=..."
                          className="w-full rounded-lg bg-[#0E1117] border border-white/12 px-3 py-2 text-xs text-white placeholder:text-slate-600 focus:outline-none focus:border-[#DC4C3E]"
                        />
                      </div>
                    )}

                    {featuredPhotoGdriveNotice && (
                      <p className="text-[11px] text-[#73C29B]">{featuredPhotoGdriveNotice}</p>
                    )}

                    {(() => {
                      const quickAssets: { id: string; label: string; url: string }[] = [
                        ...project.characters
                          .filter((c) => !isCharacterCountedInCover(c) && Boolean(c.imageUrl?.trim()))
                          .map((c) => ({
                            id: `char-special-${c.id}`,
                            label: c.name,
                            url: c.imageUrl,
                          })),
                        ...project.backgrounds
                          .filter((b) => Boolean(b.imageUrl?.trim()))
                          .map((b) => ({
                            id: `bg-${b.id}`,
                            label: b.name,
                            url: b.imageUrl,
                          })),
                      ];
                      if (quickAssets.length === 0) return null;
                      return (
                        <div className="pt-1 flex flex-wrap gap-1.5">
                            {quickAssets.slice(0, 8).map((asset) => {
                              const isChosen =
                                activeLine.featuredImageUrl?.trim() === asset.url.trim();
                              return (
                                <button
                                  key={asset.id}
                                  type="button"
                                  onClick={() => {
                                    setFeaturedPhotoGdriveNotice(null);
                                    updateActiveLine((line) => ({
                                      ...line,
                                      featuredImageUrl: isChosen ? '' : asset.url,
                                      featuredImagePosition: line.featuredImagePosition ?? 'center',
                                    }));
                                  }}
                                  className={`inline-flex items-center gap-1.5 pl-1 pr-2.5 py-1 rounded-md text-[11px] font-medium border transition-colors max-w-[180px] ${
                                    isChosen
                                      ? 'bg-[#E8B86D]/18 border-[#E8B86D]/50 text-white'
                                      : 'bg-[#0E1117] border-white/10 text-slate-300 hover:border-white/20 hover:text-white'
                                  }`}
                                >
                                  <img
                                    src={resolvePlayableImageUrl(asset.url)}
                                    alt={asset.label}
                                    referrerPolicy="no-referrer"
                                    onError={(e) => {
                                      const fallback = getGoogleDriveFallbackUrl(
                                        e.currentTarget.src,
                                      );
                                      if (fallback && e.currentTarget.src !== fallback) {
                                        e.currentTarget.src = fallback;
                                      }
                                    }}
                                    className="w-5 h-5 rounded object-cover shrink-0 bg-black/40"
                                  />
                                  <span className="truncate">{asset.label}</span>
                                </button>
                              );
                            })}
                        </div>
                      );
                    })()}
                  </div>
                )}
              </div>
            </div>
          )}
        </section>

        {/* RIGHT COLUMN: TABBED SCENE & FLOW INSPECTOR */}
        <aside className="rounded-xl bg-[#151A23] border border-white/8">
          <div className="grid grid-cols-2 border-b border-white/8">
            <button
              type="button"
              onClick={() => setRightTab('scene')}
              className={`px-3 py-3 text-xs font-medium transition-colors border-b-2 whitespace-nowrap ${
                rightTab === 'scene'
                  ? 'border-[#DC4C3E] text-white bg-white/[0.03]'
                  : 'border-transparent text-slate-400 hover:text-slate-200'
              }`}
            >
              Babak &amp; Musik
            </button>
            <button
              type="button"
              onClick={() => setRightTab('branches')}
              className={`px-3 py-3 text-xs font-medium transition-colors border-b-2 whitespace-nowrap ${
                rightTab === 'branches'
                  ? 'border-[#E8B86D] text-white bg-white/[0.03]'
                  : 'border-transparent text-slate-400 hover:text-slate-200'
              }`}
            >
              Alur &amp; Cabang
              {activeScene.choices.length > 0 && (
                <span className="ml-1 font-mono tabular-nums text-[#E8B86D]">
                  ({activeScene.choices.length})
                </span>
              )}
            </button>
          </div>

          {rightTab === 'scene' ? (
            <div className="p-4 space-y-4">
              {/* Scene Basic Properties */}
              <div className="space-y-3">
                <div>
                  <label className="block text-xs text-slate-400 mb-1.5">Judul Babak</label>
                  <input
                    type="text"
                    value={activeScene.title}
                    onChange={(e) =>
                      updateActiveScene((scene) => ({ ...scene, title: e.target.value }))
                    }
                    className="w-full rounded-lg bg-[#0E1117] border border-white/12 px-3 py-2 text-sm text-white focus:outline-none focus:border-[#DC4C3E]"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <div className="inline-flex items-center gap-1">
                      <label className="text-xs text-slate-400">Kategori Bab</label>
                      <InfoTooltip
                        align="right"
                        text="Kelompokkan babak ini ke dalam kategori besar Bab agar daftar cerita tersusun rapi."
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => handleAddChapter(true)}
                      className="text-[11px] font-medium text-[#E8B86D] hover:text-white transition-colors whitespace-nowrap"
                    >
                      + Buat Bab Baru
                    </button>
                  </div>
                  <select
                    value={activeScene.chapterId ?? ''}
                    onChange={(e) =>
                      updateActiveScene((scene) => ({
                        ...scene,
                        chapterId: e.target.value || undefined,
                      }))
                    }
                    className="w-full rounded-lg bg-[#0E1117] border border-white/12 px-3 py-2 text-sm text-white focus:outline-none focus:border-[#DC4C3E]"
                  >
                    <option value="">(Tanpa Kategori Bab)</option>
                    {chapters.map((ch) => (
                      <option key={ch.id} value={ch.id}>
                        {ch.title}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <div className="inline-flex items-center gap-1">
                      <label className="text-xs text-slate-400">Latar Bawaan Babak</label>
                      <InfoTooltip
                        align="right"
                        text="Latar utama untuk seluruh dialog di babak ini. Bisa diganti per-dialog lewat tab Latar di composer."
                      />
                    </div>
                    {project.backgrounds.length === 0 && (
                      <button
                        type="button"
                        onClick={() => onNavigateTab('backgrounds')}
                        className="text-[11px] font-medium text-[#E8B86D] hover:text-white transition-colors"
                      >
                        + Tambah Latar
                      </button>
                    )}
                  </div>
                  <select
                    value={activeScene.backgroundId}
                    onChange={(e) =>
                      updateActiveScene((scene) => ({ ...scene, backgroundId: e.target.value }))
                    }
                    className="w-full rounded-lg bg-[#0E1117] border border-white/12 px-3 py-2 text-sm text-white focus:outline-none focus:border-[#DC4C3E]"
                  >
                    {(project.backgrounds.length === 0 || !activeScene.backgroundId) && (
                      <option value="">(Belum ada latar dipilih)</option>
                    )}
                    {project.backgrounds.map((bg) => (
                      <option key={bg.id} value={bg.id}>
                        {bg.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs text-slate-400 mb-1.5">Suasana Visual</label>
                  <select
                    value={activeScene.backgroundFilter}
                    onChange={(e) =>
                      updateActiveScene((scene) => ({
                        ...scene,
                        backgroundFilter: e.target.value as BackgroundFilter,
                      }))
                    }
                    className="w-full rounded-lg bg-[#0E1117] border border-white/12 px-3 py-2 text-sm text-white focus:outline-none focus:border-[#DC4C3E]"
                  >
                    {FILTERS.map((f) => (
                      <option key={f.value} value={f.value}>
                        {f.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Scene Background Music (BGM) — Google Drive BGM folder */}
              <div className="pt-4 border-t border-white/8 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="inline-flex items-center gap-1.5">
                    <Music className="w-3.5 h-3.5 text-[#E8B86D]" />
                    <label className="text-xs font-medium text-slate-200">Musik Latar Babak</label>
                    <InfoTooltip
                      align="right"
                      text="Unggah musik latar (MP3/OGG/WAV) langsung ke folder BGM novel ini di Google Drive atau pilih dari aset BGM yang sudah tersimpan."
                    />
                  </div>
                  {activeScene.musicUrl && (
                    <button
                      type="button"
                      onClick={() => {
                        stopPreviewMusic();
                        setMusicGdriveNotice(null);
                        updateActiveScene((scene) => ({ ...scene, musicUrl: '' }));
                      }}
                      className="text-[11px] text-slate-400 hover:text-red-400 transition-colors"
                    >
                      Hapus
                    </button>
                  )}
                </div>

                <input
                  ref={bgmFileRef}
                  type="file"
                  accept="audio/mpeg,audio/wav,audio/ogg,audio/mp4,audio/webm,audio/aac,.mp3,.wav,.ogg,.m4a"
                  onChange={(e) =>
                    void handleDirectDriveFileChange(
                      'bgm',
                      'bgm',
                      'audio',
                      'Pilih Musik Latar (BGM) dari Drive',
                      e,
                    )
                  }
                  className="hidden"
                />

                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    disabled={driveUploadingTarget === 'bgm'}
                    onClick={() =>
                      triggerDirectDriveUpload(
                        'bgm',
                        'bgm',
                        'audio',
                        'Pilih Musik Latar (BGM) dari Drive',
                        bgmFileRef,
                        activeScene.musicUrl,
                      )
                    }
                    className="inline-flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-lg bg-[#DC4C3E] hover:bg-[#C93E31] disabled:opacity-60 text-xs font-semibold text-white transition-colors whitespace-nowrap"
                  >
                    {driveUploadingTarget === 'bgm' ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Upload className="w-3.5 h-3.5" />
                    )}
                    <span>{driveUploadingTarget === 'bgm' ? 'Unggah...' : 'Unggah BGM'}</span>
                  </button>

                  <button
                    type="button"
                    disabled={driveUploadingTarget === 'bgm'}
                    onClick={() =>
                      openDrivePickerFor(
                        'bgm',
                        'bgm',
                        'audio',
                        'Pilih Musik Latar (BGM) dari Drive',
                        activeScene.musicUrl,
                      )
                    }
                    className="inline-flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-lg bg-white/8 hover:bg-white/14 disabled:opacity-60 text-xs font-medium text-slate-200 transition-colors whitespace-nowrap"
                  >
                    <FolderOpen className="w-3.5 h-3.5 text-[#E8B86D]" />
                    <span>Aset Drive</span>
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  {READY_AUDIO_TRACKS.map((track) => {
                    const isActiveTrack = activeScene.musicUrl === track.url;
                    return (
                      <button
                        key={track.url}
                        type="button"
                        onClick={() => {
                          stopPreviewMusic();
                          setMusicGdriveNotice(null);
                          updateActiveScene((scene) => ({ ...scene, musicUrl: track.url }));
                        }}
                        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-medium border transition-colors ${
                          isActiveTrack
                            ? 'bg-[#E8B86D]/18 border-[#E8B86D]/45 text-[#E8B86D]'
                            : 'bg-[#0E1117] border-white/10 text-slate-300 hover:text-white hover:border-white/20'
                        }`}
                      >
                        <Music className="w-3 h-3" />
                        <span>{track.label}</span>
                      </button>
                    );
                  })}
                </div>

                {musicGdriveNotice && (
                  <p className="text-[11px] text-[#73C29B] leading-snug">{musicGdriveNotice}</p>
                )}

                {activeScene.musicUrl && (
                  <div className="space-y-2.5">
                    <button
                      type="button"
                      onClick={handleTogglePreviewMusic}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                        previewMusicPlaying
                          ? 'bg-[#DC4C3E] text-white'
                          : previewMusicLoading
                            ? 'bg-[#E8B86D]/20 text-[#E8B86D]'
                            : 'bg-white/10 hover:bg-white/16 text-slate-200'
                      }`}
                    >
                      {previewMusicLoading ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : previewMusicPlaying ? (
                        <Pause className="w-3.5 h-3.5" />
                      ) : (
                        <Play className="w-3.5 h-3.5 fill-current" />
                      )}
                      <span>
                        {previewMusicLoading
                          ? 'Memuat musik...'
                          : previewMusicPlaying
                            ? 'Jeda Pratinjau'
                            : 'Tes Putar Musik'}
                      </span>
                    </button>

                    {/* Per-Scene BGM Volume Override (Creator-Only) */}
                    <div className="rounded-lg bg-[#0E1117] border border-white/8 p-2.5 space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <label
                          htmlFor="scene-bgm-volume"
                          className="text-[11px] font-medium text-slate-300"
                        >
                          Volume BGM Babak
                        </label>
                        <div className="flex items-center gap-2">
                          <span
                            className={`text-[10px] ${
                              typeof activeScene.musicVolume === 'number'
                                ? 'text-[#E8B86D]'
                                : 'text-slate-500'
                            }`}
                          >
                            {typeof activeScene.musicVolume === 'number' ? 'Kustom' : 'Default'}
                          </span>
                          <span className="text-[11px] font-mono tabular-nums text-white w-8 text-right">
                            {activeSceneBgmVolume}%
                          </span>
                          {typeof activeScene.musicVolume === 'number' && (
                            <button
                              type="button"
                              onClick={() =>
                                updateActiveScene((scene) => {
                                  const next = { ...scene };
                                  delete next.musicVolume;
                                  return next;
                                })
                              }
                              className="text-slate-400 hover:text-white transition-colors"
                              title="Kembalikan ke volume BGM default novel"
                              aria-label="Reset volume BGM babak ke default novel"
                            >
                              <RotateCcw className="w-3 h-3" />
                            </button>
                          )}
                        </div>
                      </div>
                      <input
                        id="scene-bgm-volume"
                        type="range"
                        min={0}
                        max={100}
                        step={1}
                        value={activeSceneBgmVolume}
                        onChange={(e) => {
                          const nextVol = clampVolumePercent(e.target.value, DEFAULT_BGM_VOLUME);
                          updateActiveScene((scene) => ({ ...scene, musicVolume: nextVol }));
                        }}
                        className="w-full accent-[#DC4C3E] cursor-pointer"
                      />
                    </div>
                  </div>
                )}

                {previewMusicError && (
                  <p className="text-[11px] text-red-400 leading-snug">{previewMusicError}</p>
                )}
              </div>

              {/* Start / Ending Status — Hairline separated */}
              <div className="pt-4 border-t border-white/8 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <label className="inline-flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={Boolean(activeScene.isEnding)}
                      onChange={(e) =>
                        updateActiveScene((scene) => ({
                          ...scene,
                          isEnding: e.target.checked,
                          endingTitle: e.target.checked
                            ? scene.endingTitle || scene.title
                            : scene.endingTitle,
                        }))
                      }
                      className="rounded border-white/20 bg-[#0E1117] accent-[#DC4C3E]"
                    />
                    <span>Tandai Akhir Cerita</span>
                  </label>

                  {project.startSceneId === activeScene.id ? (
                    <span className="text-[11px] font-medium text-[#E8B86D] whitespace-nowrap">
                      Babak Pembuka
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateProject((prev) => ({ ...prev, startSceneId: activeScene.id }))
                      }
                      className="text-xs text-[#E8B86D] hover:text-white transition-colors whitespace-nowrap"
                    >
                      Jadikan Awal
                    </button>
                  )}
                </div>

                {activeScene.isEnding && (
                  <div>
                    <label className="block text-xs text-slate-400 mb-1.5">
                      Judul Layar Akhir
                    </label>
                    <input
                      type="text"
                      value={activeScene.endingTitle ?? ''}
                      onChange={(e) =>
                        updateActiveScene((scene) => ({ ...scene, endingTitle: e.target.value }))
                      }
                      placeholder="Akhir 1 — Rahasia Terungkap"
                      className="w-full rounded-lg bg-[#0E1117] border border-white/12 px-3 py-2 text-sm text-white focus:outline-none focus:border-[#DC4C3E]"
                    />
                  </div>
                )}
              </div>
            </div>
          ) : (
            /* TAB 2: BRANCHING CHOICES & AUTO-NEXT FLOW */
            <div className="p-4 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-slate-300">
                  {activeScene.choices.length > 0
                    ? `${activeScene.choices.length} Pilihan Cabang`
                    : 'Kelanjutan Babak'}
                </span>
                <button
                  type="button"
                  onClick={handleAddChoice}
                  className="inline-flex items-center gap-1 text-xs font-medium text-[#E8B86D] hover:text-white transition-colors whitespace-nowrap"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Tambah Pilihan</span>
                </button>
              </div>

              {activeScene.choices.length === 0 ? (
                <div className="space-y-3">
                  <div>
                    <div className="flex items-center gap-1 mb-1.5">
                      <label className="text-xs text-slate-400">Lanjut Otomatis ke Babak</label>
                      <InfoTooltip
                        align="right"
                        text="Jika tidak ada pilihan cabang, cerita akan langsung berpindah ke babak ini setelah dialog terakhir selesai."
                      />
                    </div>
                    <select
                      value={activeScene.nextSceneId ?? ''}
                      onChange={(e) =>
                        updateActiveScene((scene) => ({
                          ...scene,
                          nextSceneId: e.target.value || null,
                        }))
                      }
                      className="w-full rounded-lg bg-[#0E1117] border border-white/12 px-3 py-2 text-sm text-white focus:outline-none focus:border-[#DC4C3E]"
                    >
                      <option value="">Tamat / Berhenti di sini</option>
                      {chapters.length > 0
                        ? groupScenesByChapter(
                            project.scenes.filter((s) => s.id !== activeScene.id),
                            chapters,
                          )
                            .filter((g) => g.scenes.length > 0)
                            .map((group) => (
                              <optgroup
                                key={group.chapter?.id ?? 'unassigned'}
                                label={group.chapter ? group.chapter.title : 'Belum Masuk Bab'}
                              >
                                {group.scenes.map(({ scene }) => (
                                  <option key={scene.id} value={scene.id}>
                                    {scene.title}
                                  </option>
                                ))}
                              </optgroup>
                            ))
                        : project.scenes
                            .filter((s) => s.id !== activeScene.id)
                            .map((s) => (
                              <option key={s.id} value={s.id}>
                                {s.title}
                              </option>
                            ))}
                    </select>
                  </div>
                </div>
              ) : (
                <div className="divide-y divide-white/8 border-t border-white/8">
                  {activeScene.choices.map((choice, idx) => (
                    <div key={choice.id} className="py-3 first:pt-3 space-y-2">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-mono tabular-nums font-medium text-[#E8B86D]">
                          Pilihan {idx + 1}
                        </span>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleSelectScene(choice.targetSceneId)}
                            className="inline-flex items-center gap-1 text-[11px] text-slate-400 hover:text-white transition-colors"
                            title="Buka babak tujuan"
                          >
                            <span>Buka</span>
                            <ArrowRight className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              updateActiveScene((scene) => ({
                                ...scene,
                                choices: scene.choices.filter((c) => c.id !== choice.id),
                              }))
                            }
                            className="p-1 text-slate-500 hover:text-red-400 transition-colors"
                            aria-label={`Hapus pilihan ${idx + 1}`}
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      </div>

                      <input
                        type="text"
                        value={choice.label}
                        onChange={(e) =>
                          updateActiveScene((scene) => ({
                            ...scene,
                            choices: scene.choices.map((c) =>
                              c.id === choice.id ? { ...c, label: e.target.value } : c,
                            ),
                          }))
                        }
                        placeholder="Teks pilihan pemain..."
                        className="w-full rounded-lg bg-[#0E1117] border border-white/12 px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-[#DC4C3E]"
                      />

                      <select
                        value={choice.targetSceneId}
                        onChange={(e) =>
                          updateActiveScene((scene) => ({
                            ...scene,
                            choices: scene.choices.map((c) =>
                              c.id === choice.id ? { ...c, targetSceneId: e.target.value } : c,
                            ),
                          }))
                        }
                        className="w-full rounded-lg bg-[#0E1117] border border-white/12 px-2.5 py-1.5 text-xs text-slate-300 focus:outline-none focus:border-[#DC4C3E]"
                      >
                        {chapters.length > 0
                          ? groupScenesByChapter(project.scenes, chapters)
                              .filter((g) => g.scenes.length > 0)
                              .map((group) => (
                                <optgroup
                                  key={group.chapter?.id ?? 'unassigned'}
                                  label={group.chapter ? group.chapter.title : 'Belum Masuk Bab'}
                                >
                                  {group.scenes.map(({ scene }) => (
                                    <option key={scene.id} value={scene.id}>
                                      Menuju: {scene.title}
                                    </option>
                                  ))}
                                </optgroup>
                              ))
                          : project.scenes.map((s) => (
                              <option key={s.id} value={s.id}>
                                Menuju: {s.title}
                              </option>
                            ))}
                      </select>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </aside>
      </div>

      {/* PROJECT SETTINGS & EXPORT/IMPORT MODAL */}
      {showProjectSettings && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setShowProjectSettings(false)}
        >
          <div
            className="w-full max-w-lg max-h-[88vh] rounded-xl bg-[#151A23] border border-white/12 shadow-2xl overflow-hidden flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-6 py-4 border-b border-white/8 shrink-0">
              <h3 className="text-base font-semibold text-white">Pengaturan Proyek Novel</h3>
              <button
                type="button"
                onClick={() => setShowProjectSettings(false)}
                className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-white/8"
                aria-label="Tutup pengaturan"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 space-y-4 overflow-y-auto">
              <div>
                <label className="block text-xs text-slate-400 mb-1.5">Judul Visual Novel</label>
                <input
                  type="text"
                  value={project.title}
                  onChange={(e) =>
                    onUpdateProject((prev) => ({ ...prev, title: e.target.value }))
                  }
                  className="w-full rounded-lg bg-[#0E1117] border border-white/12 px-3 py-2 text-sm text-white focus:outline-none focus:border-[#DC4C3E]"
                />
              </div>

              <div>
                <label className="block text-xs text-slate-400 mb-1.5">Sinopsis Singkat</label>
                <textarea
                  rows={2}
                  value={project.subtitle}
                  onChange={(e) =>
                    onUpdateProject((prev) => ({ ...prev, subtitle: e.target.value }))
                  }
                  className="w-full rounded-lg bg-[#0E1117] border border-white/12 px-3 py-2 text-sm text-white focus:outline-none focus:border-[#DC4C3E]"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-slate-400 mb-1.5">Nama Penulis</label>
                  <input
                    type="text"
                    value={project.author}
                    onChange={(e) =>
                      onUpdateProject((prev) => ({ ...prev, author: e.target.value }))
                    }
                    className="w-full rounded-lg bg-[#0E1117] border border-white/12 px-3 py-2 text-sm text-white focus:outline-none focus:border-[#DC4C3E]"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-400 mb-1.5">
                    Latar Gambar Sampul
                  </label>
                  <select
                    value={project.coverBackgroundId}
                    onChange={(e) =>
                      onUpdateProject((prev) => ({ ...prev, coverBackgroundId: e.target.value }))
                    }
                    className="w-full rounded-lg bg-[#0E1117] border border-white/12 px-3 py-2 text-sm text-white focus:outline-none focus:border-[#DC4C3E]"
                  >
                    {(project.backgrounds.length === 0 || !project.coverBackgroundId) && (
                      <option value="">(Belum ada latar sampul)</option>
                    )}
                    {project.backgrounds.map((bg) => (
                      <option key={bg.id} value={bg.id}>
                        {bg.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* YouTube Cover Video (Optional, Zero Server Load) */}
              {(() => {
                const rawYoutube = project.coverVideoUrl ?? '';
                const trimmedYoutube = rawYoutube.trim();
                const ytVideoId = extractYouTubeVideoId(trimmedYoutube);
                const hasInvalidYoutube = trimmedYoutube.length > 0 && !ytVideoId;
                return (
                  <div className="rounded-lg bg-[#0E1117] border border-white/10 p-3.5 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="inline-flex items-center gap-1.5">
                        <Video className="w-3.5 h-3.5 text-[#E8B86D]" />
                        <label
                          htmlFor="cover-youtube-input"
                          className="text-xs font-medium text-slate-200"
                        >
                          Video Sampul YouTube
                        </label>
                        <InfoTooltip
                          align="left"
                          text="Opsional. Pembaca di Galeri dan Layar Judul dapat memilih memutar video YouTube ini atau langsung mulai membaca."
                        />
                      </div>
                      {trimmedYoutube && (
                        <button
                          type="button"
                          onClick={() => {
                            setPreviewCoverYoutube(false);
                            onUpdateProject((prev) => ({ ...prev, coverVideoUrl: undefined }));
                          }}
                          className="text-[11px] text-slate-400 hover:text-red-400 transition-colors"
                        >
                          Hapus Video
                        </button>
                      )}
                    </div>

                    <input
                      id="cover-youtube-input"
                      type="url"
                      value={rawYoutube}
                      onChange={(e) => {
                        const val = e.target.value;
                        onUpdateProject((prev) => ({
                          ...prev,
                          coverVideoUrl: val || undefined,
                        }));
                      }}
                      onBlur={() => {
                        const id = extractYouTubeVideoId(project.coverVideoUrl);
                        if (id) {
                          const canonical = getYouTubeCanonicalUrl(id);
                          if (canonical !== project.coverVideoUrl) {
                            onUpdateProject((prev) => ({ ...prev, coverVideoUrl: canonical }));
                          }
                        }
                      }}
                      placeholder="https://youtu.be/... atau https://www.youtube.com/watch?v=..."
                      className="w-full rounded-lg bg-[#151A23] border border-white/12 px-3 py-2 text-xs text-white placeholder:text-slate-600 focus:outline-none focus:border-[#DC4C3E]"
                    />

                    {hasInvalidYoutube ? (
                      <p className="text-[11px] text-amber-300 leading-relaxed">
                        Tautan YouTube belum dikenali.
                      </p>
                    ) : ytVideoId ? (
                      <div className="space-y-2">
                        <div className="flex items-center justify-between gap-2 text-[11px]">
                          <span className="text-[#73C29B]">Tautan YouTube valid</span>
                          <button
                            type="button"
                            onClick={() => setPreviewCoverYoutube((v) => !v)}
                            className="text-slate-300 hover:text-white underline underline-offset-2 shrink-0"
                          >
                            {previewCoverYoutube ? 'Tutup Pratinjau' : 'Tes Putar'}
                          </button>
                        </div>

                        <div className="relative aspect-video rounded-lg overflow-hidden bg-black border border-white/10">
                          {previewCoverYoutube ? (
                            <iframe
                              src={getYouTubeEmbedUrl(ytVideoId, { autoplay: true })}
                              title={`Pratinjau video sampul ${project.title}`}
                              className="w-full h-full border-0"
                              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                              referrerPolicy="strict-origin-when-cross-origin"
                              allowFullScreen
                            />
                          ) : (
                            <>
                              <img
                                src={getYouTubeThumbnailUrl(ytVideoId)}
                                alt={`Thumbnail YouTube ${project.title}`}
                                referrerPolicy="no-referrer"
                                className="w-full h-full object-cover"
                              />
                              <div className="absolute inset-0 bg-black/35 flex items-center justify-center">
                                <button
                                  type="button"
                                  onClick={() => setPreviewCoverYoutube(true)}
                                  className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-[#DC4C3E] hover:bg-[#C93E31] text-white text-xs font-semibold shadow-lg transition-colors"
                                >
                                  <Play className="w-3.5 h-3.5 fill-current" />
                                  <span>Tes Putar Embed</span>
                                </button>
                              </div>
                            </>
                          )}
                        </div>
                      </div>
                    ) : null}
                  </div>
                );
              })()}

              {/* Wattpad Original Story Link (Optional) */}
              {(() => {
                const rawWattpad = project.wattpadUrl ?? '';
                const trimmedWattpad = rawWattpad.trim();
                const parsedWattpad = normalizeWattpadUrl(trimmedWattpad);
                const hasInvalidWattpad = trimmedWattpad.length > 0 && !parsedWattpad.isValid;
                return (
                  <div className="rounded-lg bg-[#0E1117] border border-white/10 p-3.5 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="inline-flex items-center gap-1.5">
                        <BookOpen className="w-3.5 h-3.5 text-[#FF6122]" />
                        <label
                          htmlFor="wattpad-url-input"
                          className="text-xs font-medium text-slate-200"
                        >
                          Tautan Cerita Wattpad
                        </label>
                        <InfoTooltip
                          align="left"
                          text="Opsional. Tombol menuju versi Wattpad akan muncul di Galeri, Layar Judul, dan Splash Akhir Babak."
                        />
                      </div>
                      {trimmedWattpad && (
                        <button
                          type="button"
                          onClick={() =>
                            onUpdateProject((prev) => ({ ...prev, wattpadUrl: undefined }))
                          }
                          className="text-[11px] text-slate-400 hover:text-red-400 transition-colors"
                        >
                          Hapus Tautan
                        </button>
                      )}
                    </div>

                    <input
                      id="wattpad-url-input"
                      type="url"
                      value={rawWattpad}
                      onChange={(e) => {
                        const val = e.target.value;
                        onUpdateProject((prev) => ({
                          ...prev,
                          wattpadUrl: val || undefined,
                        }));
                      }}
                      onBlur={() => {
                        const res = normalizeWattpadUrl(project.wattpadUrl);
                        if (res.isValid && res.url !== project.wattpadUrl) {
                          onUpdateProject((prev) => ({ ...prev, wattpadUrl: res.url }));
                        }
                      }}
                      placeholder="https://www.wattpad.com/story/... atau https://my.w.tt/..."
                      className="w-full rounded-lg bg-[#151A23] border border-white/12 px-3 py-2 text-xs text-white placeholder:text-slate-600 focus:outline-none focus:border-[#FF6122]"
                    />

                    {hasInvalidWattpad ? (
                      <p className="text-[11px] text-amber-300 leading-relaxed">
                        Gunakan tautan https:// yang valid.
                      </p>
                    ) : parsedWattpad.isValid ? (
                      <div className="flex items-center justify-between gap-2 text-[11px]">
                        <span className="text-[#73C29B]">Tautan valid</span>
                        <a
                          href={parsedWattpad.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-[#FF8552] hover:text-white underline underline-offset-2 shrink-0"
                        >
                          <span>Tes Buka</span>
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      </div>
                    ) : null}
                  </div>
                );
              })()}

              {/* Creator-Only Novel Audio Volume Defaults (BGM, SFX & Voice Over) */}
              {(() => {
                const bgmDefault = clampVolumePercent(
                  project.defaultBgmVolume,
                  DEFAULT_BGM_VOLUME,
                );
                const sfxDefault = clampVolumePercent(
                  project.defaultSfxVolume,
                  DEFAULT_SFX_VOLUME,
                );
                const voiceDefault = clampVolumePercent(
                  project.defaultVoiceVolume,
                  DEFAULT_VOICE_VOLUME,
                );
                const voiceModeDefault: VoiceAdvanceMode =
                  project.defaultVoiceAdvanceMode === 'lock' ||
                  project.defaultVoiceAdvanceMode === 'cut'
                    ? project.defaultVoiceAdvanceMode
                    : DEFAULT_VOICE_ADVANCE_MODE;
                const isModified =
                  bgmDefault !== DEFAULT_BGM_VOLUME ||
                  sfxDefault !== DEFAULT_SFX_VOLUME ||
                  voiceDefault !== DEFAULT_VOICE_VOLUME ||
                  voiceModeDefault !== DEFAULT_VOICE_ADVANCE_MODE;

                return (
                  <div className="rounded-lg bg-[#0E1117] border border-white/10 p-3.5 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <div className="inline-flex items-center gap-1.5">
                        <Volume2 className="w-3.5 h-3.5 text-[#E8B86D]" />
                        <span className="text-xs font-medium text-slate-200">
                          Keseimbangan Audio Novel (Khusus Kreator)
                        </span>
                        <InfoTooltip
                          align="left"
                          text="Menentukan volume standar BGM, SFX, dan Voice Over bagi seluruh pembaca (pembaca hanya bisa bisukan/jeda, tanpa slider volume). Saat Voice Over aktif berbicara, volume BGM otomatis dikecilkan ke 45% agar suara karakter jernih."
                        />
                      </div>
                      {isModified && (
                        <button
                          type="button"
                          onClick={() =>
                            onUpdateProject((prev) => ({
                              ...prev,
                              defaultBgmVolume: DEFAULT_BGM_VOLUME,
                              defaultSfxVolume: DEFAULT_SFX_VOLUME,
                              defaultVoiceVolume: DEFAULT_VOICE_VOLUME,
                              defaultVoiceAdvanceMode: DEFAULT_VOICE_ADVANCE_MODE,
                            }))
                          }
                          className="inline-flex items-center gap-1 text-[11px] text-slate-400 hover:text-white transition-colors"
                        >
                          <RotateCcw className="w-3 h-3" />
                          <span>Reset Standar</span>
                        </button>
                      )}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between text-[11px]">
                          <label htmlFor="novel-default-bgm" className="text-slate-300">
                            BGM Default
                          </label>
                          <span className="font-mono tabular-nums text-white">{bgmDefault}%</span>
                        </div>
                        <input
                          id="novel-default-bgm"
                          type="range"
                          min={0}
                          max={100}
                          step={1}
                          value={bgmDefault}
                          onChange={(e) => {
                            const nextVol = clampVolumePercent(e.target.value, DEFAULT_BGM_VOLUME);
                            onUpdateProject((prev) => ({
                              ...prev,
                              defaultBgmVolume: nextVol,
                            }));
                          }}
                          className="w-full accent-[#DC4C3E] cursor-pointer"
                        />
                      </div>

                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between text-[11px]">
                          <label htmlFor="novel-default-sfx" className="text-slate-300">
                            SFX Default
                          </label>
                          <span className="font-mono tabular-nums text-white">{sfxDefault}%</span>
                        </div>
                        <input
                          id="novel-default-sfx"
                          type="range"
                          min={0}
                          max={100}
                          step={1}
                          value={sfxDefault}
                          onChange={(e) => {
                            const nextVol = clampVolumePercent(e.target.value, DEFAULT_SFX_VOLUME);
                            onUpdateProject((prev) => ({
                              ...prev,
                              defaultSfxVolume: nextVol,
                            }));
                          }}
                          className="w-full accent-[#DC4C3E] cursor-pointer"
                        />
                      </div>

                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between text-[11px]">
                          <label htmlFor="novel-default-voice" className="text-slate-300">
                            Voice Default
                          </label>
                          <span className="font-mono tabular-nums text-white">{voiceDefault}%</span>
                        </div>
                        <input
                          id="novel-default-voice"
                          type="range"
                          min={0}
                          max={100}
                          step={1}
                          value={voiceDefault}
                          onChange={(e) => {
                            const nextVol = clampVolumePercent(
                              e.target.value,
                              DEFAULT_VOICE_VOLUME,
                            );
                            onUpdateProject((prev) => ({
                              ...prev,
                              defaultVoiceVolume: nextVol,
                            }));
                          }}
                          className="w-full accent-[#DC4C3E] cursor-pointer"
                        />
                      </div>
                    </div>

                    <div className="pt-2 border-t border-white/8 space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <label
                          htmlFor="novel-default-voice-mode"
                          className="text-[11px] text-slate-300"
                        >
                          Perilaku Lanjut Voice Over Default
                        </label>
                        <span className="text-[10px] text-slate-500">
                          Bisa diatur khusus per dialog
                        </span>
                      </div>
                      <select
                        id="novel-default-voice-mode"
                        value={voiceModeDefault}
                        onChange={(e) => {
                          const mode: VoiceAdvanceMode =
                            e.target.value === 'lock' ? 'lock' : 'cut';
                          onUpdateProject((prev) => ({
                            ...prev,
                            defaultVoiceAdvanceMode: mode,
                          }));
                        }}
                        className="w-full rounded-lg bg-[#151A23] border border-white/12 px-3 py-1.5 text-xs text-white focus:outline-none focus:border-[#DC4C3E]"
                      >
                        <option value="cut">
                          Mode Potong — Pembaca bisa lewati (Spasi/Lanjut) &amp; suara langsung berhenti
                        </option>
                        <option value="lock">
                          Mode Tahan — Pembaca tidak bisa lanjut sampai Voice Over selesai
                        </option>
                      </select>
                    </div>
                  </div>
                );
              })()}

              {/* Google Drive Asset Folder & Legacy External Asset Sync */}
              <div className="rounded-lg bg-[#0E1117] border border-white/10 p-3.5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="inline-flex items-center gap-1.5">
                    <FolderSync className="w-3.5 h-3.5 text-[#E8B86D]" />
                    <span className="text-xs font-medium text-slate-200">
                      Aset Google Drive &amp; Sinkronisasi
                    </span>
                    <InfoTooltip
                      align="left"
                      text="Semua gambar, SFX, BGM, dan Voice Over yang diunggah tersimpan otomatis di 6 subfolder khusus novel ini dengan izin publik. Gunakan Sync untuk menyalin tautan GitHub atau Drive lama ke folder baru."
                    />
                  </div>
                  <span
                    className={`text-[11px] font-medium ${
                      driveConnected ? 'text-[#73C29B]' : 'text-slate-400'
                    }`}
                  >
                    {driveConnected ? 'Drive Terhubung' : 'Belum Terhubung'}
                  </span>
                </div>

                <p className="text-[11px] text-slate-400 font-mono truncate">
                  {DRIVE_ROOT_FOLDER_NAME} / {sanitizeFolderName(project.title, 'Novel Tanpa Judul')}{' '}
                  (Karakter · Latar · Media · SFX · BGM · Voice)
                </p>

                <div className="flex flex-wrap items-center gap-2">
                  {!driveConnected && <GoogleDriveConnectButton compact />}
                  <button
                    type="button"
                    onClick={() => {
                      setShowProjectSettings(false);
                      setShowDriveSyncModal(true);
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/16 text-xs font-medium text-white transition-colors whitespace-nowrap"
                  >
                    <FolderSync className="w-3.5 h-3.5 text-[#E8B86D]" />
                    <span>Sync Aset Novel Lama ke Drive</span>
                  </button>
                </div>
              </div>

              {importError && (
                <p className="text-xs text-red-400 bg-red-500/10 border border-red-500/20 rounded-lg px-3 py-2">
                  {importError}
                </p>
              )}

              <div className="pt-4 border-t border-white/8 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => exportProjectJson(project)}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-white/8 hover:bg-white/14 text-xs font-medium text-white transition-colors whitespace-nowrap"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Ekspor JSON</span>
                  </button>

                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="application/json"
                    onChange={handleImportFile}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-white/8 hover:bg-white/14 text-xs font-medium text-white transition-colors whitespace-nowrap"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    <span>Impor JSON</span>
                  </button>
                </div>

                <div className="flex items-center gap-2">
                  {projects.length > 1 && (
                    <button
                      type="button"
                      onClick={() => {
                        onDeleteProject(project.id);
                        setShowProjectSettings(false);
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium text-slate-400 hover:text-red-400 transition-colors whitespace-nowrap"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Hapus Proyek</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      onResetStarter();
                      setShowProjectSettings(false);
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium text-slate-400 hover:text-amber-300 transition-colors whitespace-nowrap"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Isi Contoh</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* NEW NOVEL PROJECT MODAL */}
      {showNewProjectModal && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setShowNewProjectModal(false)}
        >
          <div
            className="w-full max-w-lg rounded-xl bg-[#151A23] border border-white/12 shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-6 py-4 border-b border-white/8">
              <div className="inline-flex items-center gap-1.5">
                <h3 className="text-base font-semibold text-white">Buat Proyek Novel Baru</h3>
                <InfoTooltip
                  align="left"
                  text="Proyek novel lama tetap tersimpan dan bisa dipilih kembali kapan saja melalui pemilih proyek."
                />
              </div>
              <button
                type="button"
                onClick={() => setShowNewProjectModal(false)}
                className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-white/8"
                aria-label="Tutup jendela novel baru"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSubmitNewProject} className="p-6 space-y-4">
              <div>
                <label className="block text-xs text-slate-400 mb-1.5">Judul Novel Baru</label>
                <input
                  type="text"
                  autoFocus
                  value={newProjectTitle}
                  onChange={(e) => setNewProjectTitle(e.target.value)}
                  placeholder="Contoh: Rahasia Kota Hujan"
                  className="w-full rounded-lg bg-[#0E1117] border border-white/12 px-3.5 py-2 text-sm text-white placeholder:text-slate-600 focus:outline-none focus:border-[#DC4C3E]"
                />
              </div>

              <div>
                <label className="block text-xs text-slate-400 mb-1.5">
                  Sinopsis Singkat (Opsional)
                </label>
                <textarea
                  rows={2}
                  value={newProjectSubtitle}
                  onChange={(e) => setNewProjectSubtitle(e.target.value)}
                  placeholder="Gambaran singkat cerita visual novel barumu..."
                  className="w-full rounded-lg bg-[#0E1117] border border-white/12 px-3.5 py-2 text-sm text-white placeholder:text-slate-600 focus:outline-none focus:border-[#DC4C3E]"
                />
              </div>

              <div>
                <label className="block text-xs text-slate-400 mb-2">Isi Awal Proyek</label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => setNewProjectMode('blank')}
                    className={`text-left p-3.5 rounded-lg border transition-colors ${
                      newProjectMode === 'blank'
                        ? 'bg-[#1D2432] border-[#DC4C3E] text-white'
                        : 'bg-[#0E1117] border-white/10 text-slate-300 hover:border-white/20'
                    }`}
                  >
                    <div className="text-xs font-semibold">Proyek Kosong</div>
                    <p className="text-[11px] text-slate-400 mt-1 leading-relaxed">
                      Karakter kosong & latar kosong. Siap diisi karakter dan latar barumu sendiri.
                    </p>
                  </button>

                  <button
                    type="button"
                    onClick={() => setNewProjectMode('starter')}
                    className={`text-left p-3.5 rounded-lg border transition-colors ${
                      newProjectMode === 'starter'
                        ? 'bg-[#1D2432] border-[#DC4C3E] text-white'
                        : 'bg-[#0E1117] border-white/10 text-slate-300 hover:border-white/20'
                    }`}
                  >
                    <div className="text-xs font-semibold">Salin dari Contoh</div>
                    <p className="text-[11px] text-slate-400 mt-1 leading-relaxed">
                      Menyertakan 3 karakter bawaan, 3 latar contoh, dan struktur babak cabang.
                    </p>
                  </button>
                </div>
              </div>

              <div className="pt-3 border-t border-white/8 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowNewProjectModal(false)}
                  className="px-4 py-2 rounded-lg bg-white/8 hover:bg-white/14 text-xs font-medium text-slate-200 transition-colors"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="inline-flex items-center gap-1.5 px-5 py-2 rounded-lg bg-[#DC4C3E] hover:bg-[#C93E31] text-white text-xs sm:text-sm font-semibold transition-colors"
                >
                  <FilePlus2 className="w-4 h-4" />
                  <span>Buat Proyek Novel</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ACTIVE-NOVEL GOOGLE DRIVE ASSET PICKER MODAL */}
      {drivePickerState && (
        <DriveAssetPickerModal
          project={project}
          initialCategory={drivePickerState.category}
          acceptKind={drivePickerState.kind}
          title={drivePickerState.title}
          currentUrl={drivePickerState.currentUrl}
          onSelect={(asset) =>
            applyDriveAssetToTarget(drivePickerState.target, asset, {
              projectId: drivePickerState.projectId,
              sceneId: drivePickerState.sceneId,
              lineId: drivePickerState.lineId,
            })
          }
          onClose={() => setDrivePickerState(null)}
        />
      )}

      {/* LEGACY EXTERNAL ASSET SYNC TO GOOGLE DRIVE MODAL */}
      {showDriveSyncModal && (
        <DriveSyncModal
          project={project}
          onApplySyncedProject={(updated) => onUpdateProject(() => updated)}
          onOpenPublishModal={onOpenPublishModal}
          onClose={() => setShowDriveSyncModal(false)}
        />
      )}
    </div>
  );
}
