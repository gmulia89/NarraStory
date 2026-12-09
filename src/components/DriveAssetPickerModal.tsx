import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  FolderOpen,
  Image as ImageIcon,
  Loader2,
  Music,
  Pause,
  Play,
  RefreshCw,
  Search,
  Upload,
  X,
} from 'lucide-react';
import type { VNProject } from '../types/vn';
import {
  AUDIO_DRIVE_CATEGORIES,
  DRIVE_CATEGORY_META,
  DRIVE_ROOT_FOLDER_NAME,
  DriveAuthError,
  IMAGE_DRIVE_CATEGORIES,
  listNovelDriveAssets,
  sanitizeFolderName,
  uploadAssetToDrive,
  type DriveAssetCategory,
  type DriveAssetItem,
  type DriveAssetKind,
} from '../services/driveAssetService';
import {
  getAudioPlaybackCandidates,
  getGoogleDriveFallbackUrl,
  resolvePlayableImageUrl,
} from '../utils/imageUrl';
import { GoogleDriveConnectButton, useDriveConnected } from './GoogleDriveConnectButton';

interface DriveAssetPickerModalProps {
  project: VNProject;
  initialCategory: DriveAssetCategory;
  acceptKind: DriveAssetKind;
  title?: string;
  currentUrl?: string;
  onSelect: (asset: DriveAssetItem) => void;
  onClose: () => void;
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function DriveAssetPickerModal({
  project,
  initialCategory,
  acceptKind,
  title,
  currentUrl,
  onSelect,
  onClose,
}: DriveAssetPickerModalProps) {
  const driveConnected = useDriveConnected();
  const allowedCategories =
    acceptKind === 'image' ? IMAGE_DRIVE_CATEGORIES : AUDIO_DRIVE_CATEGORIES;

  const [activeCategory, setActiveCategory] = useState<DriveAssetCategory>(
    allowedCategories.includes(initialCategory) ? initialCategory : allowedCategories[0],
  );
  const [items, setItems] = useState<DriveAssetItem[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadStatus, setUploadStatus] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [playingAudioId, setPlayingAudioId] = useState<string | null>(null);
  const [loadingAudioId, setLoadingAudioId] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const stopAudioPreview = useCallback(() => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.removeAttribute('src');
      audioRef.current.load();
      audioRef.current = null;
    }
    setPlayingAudioId(null);
    setLoadingAudioId(null);
  }, []);

  useEffect(() => {
    return () => stopAudioPreview();
  }, [stopAudioPreview]);

  const fetchCategoryFiles = useCallback(
    async (category: DriveAssetCategory) => {
      if (!driveConnected) return;
      setLoading(true);
      setErrorMsg(null);
      try {
        const list = await listNovelDriveAssets({ project, category });
        setItems(list);
      } catch (err) {
        if (err instanceof DriveAuthError) {
          setErrorMsg(err.message);
        } else {
          setErrorMsg(
            err instanceof Error ? err.message : 'Gagal memuat daftar aset dari Google Drive.',
          );
        }
      } finally {
        setLoading(false);
      }
    },
    [driveConnected, project],
  );

  useEffect(() => {
    stopAudioPreview();
    if (driveConnected) {
      void fetchCategoryFiles(activeCategory);
    }
  }, [activeCategory, driveConnected, fetchCategoryFiles, stopAudioPreview]);

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return items;
    return items.filter((item) => item.name.toLowerCase().includes(q));
  }, [items, searchQuery]);

  const handleToggleAudioPreview = (item: DriveAssetItem) => {
    if (playingAudioId === item.id || loadingAudioId === item.id) {
      stopAudioPreview();
      return;
    }

    stopAudioPreview();
    const candidates = getAudioPlaybackCandidates(item.canonicalUrl);
    if (candidates.length === 0) return;

    const audio = new Audio();
    audio.volume = 0.6;
    audioRef.current = audio;
    setLoadingAudioId(item.id);

    let idx = 0;
    const tryNext = () => {
      if (audioRef.current !== audio) return;
      if (idx >= candidates.length) {
        stopAudioPreview();
        setErrorMsg('Audio belum siap diputar. Coba beberapa detik lagi.');
        return;
      }
      audio.src = candidates[idx++];
      audio.load();
      void audio.play().catch(() => {
        // Handled via error listener or user gesture
      });
    };

    audio.addEventListener('playing', () => {
      if (audioRef.current !== audio) return;
      setLoadingAudioId(null);
      setPlayingAudioId(item.id);
    });
    audio.addEventListener('ended', () => {
      if (audioRef.current !== audio) return;
      stopAudioPreview();
    });
    audio.addEventListener('error', () => {
      tryNext();
    });

    tryNext();
  };

  const handleUploadFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setErrorMsg(null);
    setUploading(true);
    setUploadStatus(
      acceptKind === 'image'
        ? `Mengoptimalkan "${file.name}" ke WebP ringan...`
        : `Mengunggah "${file.name}" ke folder ${DRIVE_CATEGORY_META[activeCategory].folderName}...`,
    );

    try {
      const uploaded = await uploadAssetToDrive({
        project,
        category: activeCategory,
        file,
        fileName: file.name,
        onStageChange: (stage) => {
          if (stage === 'optimizing') {
            setUploadStatus(`Mengoptimalkan "${file.name}" ke WebP ringan...`);
          } else {
            setUploadStatus(
              `Mengunggah "${file.name}" ke folder ${DRIVE_CATEGORY_META[activeCategory].folderName}...`,
            );
          }
        },
      });
      setItems((prev) => [uploaded, ...prev.filter((i) => i.id !== uploaded.id)]);
      setUploadStatus(null);
      onSelect(uploaded);
      onClose();
    } catch (err) {
      setUploadStatus(null);
      setErrorMsg(err instanceof Error ? err.message : 'Gagal mengunggah file ke Google Drive.');
    } finally {
      setUploading(false);
    }
  };

  const activeMeta = DRIVE_CATEGORY_META[activeCategory];
  const novelFolderLabel = sanitizeFolderName(project.title, 'Novel Tanpa Judul');

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-3xl max-h-[86vh] rounded-xl bg-[#151A23] border border-white/12 shadow-2xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-4 px-5 py-4 border-b border-white/8 shrink-0">
          <div className="min-w-0">
            <h3 className="text-base font-semibold text-white truncate">
              {title || `Aset Drive · ${activeMeta.label}`}
            </h3>
            <p className="text-[11px] text-slate-400 mt-0.5 truncate font-mono">
              {DRIVE_ROOT_FOLDER_NAME} / {novelFolderLabel} / {activeMeta.folderName}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/8 transition-colors shrink-0"
            aria-label="Tutup pustaka aset Drive"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Category Tabs (Active Novel Only) & Toolbar */}
        <div className="px-5 py-3 border-b border-white/8 bg-[#11151D] flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="inline-flex rounded-lg bg-[#0E1117] p-0.5 border border-white/10">
            {allowedCategories.map((cat) => {
              const meta = DRIVE_CATEGORY_META[cat];
              const isActive = cat === activeCategory;
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setActiveCategory(cat)}
                  className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                    isActive
                      ? 'bg-[#DC4C3E] text-white'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {meta.folderName}
                </button>
              );
            })}
          </div>

          {driveConnected && (
            <div className="flex items-center gap-2 flex-1 sm:flex-initial justify-end min-w-[200px]">
              <div className="relative flex-1 sm:w-52">
                <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={`Cari di ${activeMeta.folderName}...`}
                  className="w-full rounded-lg bg-[#0E1117] border border-white/12 pl-8 pr-3 py-1.5 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-[#DC4C3E]"
                />
              </div>

              <button
                type="button"
                disabled={loading}
                onClick={() => void fetchCategoryFiles(activeCategory)}
                className="p-2 rounded-lg bg-white/8 hover:bg-white/14 text-slate-300 hover:text-white transition-colors shrink-0"
                title="Muat ulang daftar aset"
                aria-label="Muat ulang daftar aset"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              </button>

              <input
                ref={fileInputRef}
                type="file"
                accept={activeMeta.accept}
                onChange={handleUploadFile}
                className="hidden"
              />
              <button
                type="button"
                disabled={uploading}
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#DC4C3E] hover:bg-[#C93E31] disabled:opacity-60 text-xs font-semibold text-white transition-colors whitespace-nowrap shrink-0"
              >
                {uploading ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Upload className="w-3.5 h-3.5" />
                )}
                <span>Unggah Baru</span>
              </button>
            </div>
          )}
        </div>

        {/* Notices / Errors */}
        {uploadStatus && (
          <div className="px-5 py-2.5 bg-[#E8B86D]/12 border-b border-[#E8B86D]/25 text-xs text-[#E8B86D] flex items-center gap-2 shrink-0">
            <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
            <span className="truncate">{uploadStatus}</span>
          </div>
        )}
        {errorMsg && (
          <div className="px-5 py-2.5 bg-red-500/10 border-b border-red-500/20 text-xs text-red-300 flex items-center justify-between gap-2 shrink-0">
            <span>{errorMsg}</span>
            <button
              type="button"
              onClick={() => setErrorMsg(null)}
              className="text-red-200/80 hover:text-white shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5">
          {!driveConnected ? (
            <div className="py-12 px-4 text-center max-w-md mx-auto space-y-4">
              <div className="w-12 h-12 rounded-xl bg-white/6 border border-white/10 mx-auto flex items-center justify-center">
                <FolderOpen className="w-6 h-6 text-[#E8B86D]" />
              </div>
              <div className="space-y-1.5">
                <h4 className="text-sm font-semibold text-white">
                  Hubungkan Google Drive untuk Mengelola Aset
                </h4>
                <p className="text-xs text-slate-400 leading-relaxed">
                  Aset novel ini akan otomatis tersusun di folder{' '}
                  <span className="text-slate-200 font-medium">
                    {DRIVE_ROOT_FOLDER_NAME} / {novelFolderLabel}
                  </span>{' '}
                  dengan izin baca publik otomatis bagi pembaca.
                </p>
              </div>
              <div className="pt-1 flex justify-center">
                <GoogleDriveConnectButton
                  onConnected={() => setErrorMsg(null)}
                  onError={(msg) => setErrorMsg(msg)}
                />
              </div>
            </div>
          ) : loading ? (
            <div className="py-14 flex flex-col items-center justify-center gap-2.5 text-slate-400">
              <Loader2 className="w-6 h-6 animate-spin text-[#E8B86D]" />
              <p className="text-xs">
                Memuat aset {activeMeta.folderName} milik novel ini...
              </p>
            </div>
          ) : filteredItems.length === 0 ? (
            <div className="py-12 px-4 text-center max-w-sm mx-auto space-y-3.5">
              {acceptKind === 'image' ? (
                <ImageIcon className="w-8 h-8 text-slate-500 mx-auto" />
              ) : (
                <Music className="w-8 h-8 text-slate-500 mx-auto" />
              )}
              <p className="text-xs text-slate-400 leading-relaxed">
                {searchQuery.trim()
                  ? `Tidak ada file yang cocok dengan "${searchQuery}" di folder ${activeMeta.folderName}.`
                  : `Belum ada file di folder ${activeMeta.folderName} milik novel ini.`}
              </p>
              <button
                type="button"
                disabled={uploading}
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#DC4C3E] hover:bg-[#C93E31] text-xs font-semibold text-white transition-colors"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>Unggah ke Folder {activeMeta.folderName}</span>
              </button>
            </div>
          ) : acceptKind === 'image' ? (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
              {filteredItems.map((item) => {
                const isSelected = currentUrl?.trim() === item.canonicalUrl;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      onSelect(item);
                      onClose();
                    }}
                    className={`group text-left rounded-xl overflow-hidden border transition-all bg-[#0E1117] ${
                      isSelected
                        ? 'border-[#E8B86D] ring-1 ring-[#E8B86D]'
                        : 'border-white/10 hover:border-[#DC4C3E]'
                    }`}
                  >
                    <div
                      className={`${
                        activeCategory === 'karakter' ? 'aspect-[3/4]' : 'aspect-video'
                      } w-full bg-[#0A0D12] overflow-hidden relative`}
                    >
                      <img
                        src={resolvePlayableImageUrl(item.canonicalUrl)}
                        alt={item.name}
                        referrerPolicy="no-referrer"
                        onError={(e) => {
                          const fallback =
                            item.thumbnailLink || getGoogleDriveFallbackUrl(item.canonicalUrl);
                          if (fallback && e.currentTarget.src !== fallback) {
                            e.currentTarget.src = fallback;
                          }
                        }}
                        className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-200"
                      />
                      {isSelected && (
                        <span className="absolute top-2 right-2 w-6 h-6 rounded-full bg-[#E8B86D] text-[#0E1117] flex items-center justify-center shadow">
                          <Check className="w-3.5 h-3.5" />
                        </span>
                      )}
                    </div>
                    <div className="p-2.5">
                      <p className="text-xs font-medium text-slate-200 truncate" title={item.name}>
                        {item.name}
                      </p>
                      {item.size > 0 && (
                        <p className="text-[10px] text-slate-500 font-mono tabular-nums mt-0.5">
                          {formatBytes(item.size)}
                        </p>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="space-y-2">
              {filteredItems.map((item) => {
                const isSelected = currentUrl?.trim() === item.canonicalUrl;
                const isPlaying = playingAudioId === item.id;
                const isAudioLoading = loadingAudioId === item.id;
                return (
                  <div
                    key={item.id}
                    className={`rounded-xl border px-3.5 py-2.5 flex items-center justify-between gap-3 transition-colors ${
                      isSelected
                        ? 'bg-[#E8B86D]/12 border-[#E8B86D]/50'
                        : 'bg-[#0E1117] border-white/10 hover:border-white/20'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0 flex-1">
                      <button
                        type="button"
                        onClick={() => handleToggleAudioPreview(item)}
                        className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 transition-colors ${
                          isPlaying
                            ? 'bg-[#DC4C3E] text-white'
                            : 'bg-white/8 hover:bg-white/14 text-[#E8B86D]'
                        }`}
                        title={isPlaying ? 'Hentikan pratinjau' : 'Tes putar audio'}
                      >
                        {isAudioLoading ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : isPlaying ? (
                          <Pause className="w-3.5 h-3.5" />
                        ) : (
                          <Play className="w-3.5 h-3.5 fill-current" />
                        )}
                      </button>
                      <div className="min-w-0">
                        <p className="text-xs font-medium text-white truncate" title={item.name}>
                          {item.name}
                        </p>
                        <p className="text-[10.5px] text-slate-500 font-mono tabular-nums">
                          {activeMeta.folderName}
                          {item.size > 0 ? ` · ${formatBytes(item.size)}` : ''}
                        </p>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        stopAudioPreview();
                        onSelect(item);
                        onClose();
                      }}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                        isSelected
                          ? 'bg-[#E8B86D] text-[#0E1117]'
                          : 'bg-white/10 hover:bg-[#DC4C3E] text-white'
                      }`}
                    >
                      {isSelected ? 'Terpilih' : 'Pilih'}
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
