import { useRef, useState } from 'react';
import { FolderOpen, ImagePlus, Loader2, Plus, Trash2, Upload } from 'lucide-react';
import type { BackgroundFilter, VNBackground, VNProject } from '../types/vn';
import { createId } from '../utils/storage';
import { getGoogleDriveFallbackUrl, resolvePlayableImageUrl } from '../utils/imageUrl';
import { formatOptimizationNotice } from '../utils/imageOptimizer';
import { DriveAuthError, uploadAssetToDrive } from '../services/driveAssetService';
import { DriveAssetPickerModal } from './DriveAssetPickerModal';
import { useDriveConnected } from './GoogleDriveConnectButton';

interface BackgroundStudioProps {
  project: VNProject;
  onUpdateProject: (updater: (prev: VNProject) => VNProject) => void;
}

const FILTER_OPTIONS: { value: BackgroundFilter; label: string }[] = [
  { value: 'none', label: 'Asli' },
  { value: 'warm', label: 'Senja Hangat' },
  { value: 'night', label: 'Malam' },
  { value: 'rain', label: 'Hujan' },
  { value: 'sepia', label: 'Sepia' },
];

export function BackgroundStudio({ project, onUpdateProject }: BackgroundStudioProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const driveConnected = useDriveConnected();
  const [uploadTargetId, setUploadTargetId] = useState<string | null>(null);
  const [pickerTargetId, setPickerTargetId] = useState<string | null>(null);
  const [showDrivePicker, setShowDrivePicker] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [noticeMsg, setNoticeMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const appendBackground = (newBg: VNBackground) => {
    onUpdateProject((prev) => ({
      ...prev,
      updatedAt: new Date().toISOString(),
      coverBackgroundId: prev.coverBackgroundId || newBg.id,
      backgrounds: [...prev.backgrounds, newBg],
      scenes: prev.scenes.map((sc) =>
        sc.backgroundId ? sc : { ...sc, backgroundId: newBg.id },
      ),
    }));
  };

  const updateBackground = (id: string, patch: Partial<VNBackground>) => {
    onUpdateProject((prev) => ({
      ...prev,
      updatedAt: new Date().toISOString(),
      backgrounds: prev.backgrounds.map((b) => (b.id === id ? { ...b, ...patch } : b)),
    }));
  };

  const handleUploadNew = () => {
    setErrorMsg(null);
    setNoticeMsg(null);
    if (!driveConnected) {
      setPickerTargetId(null);
      setShowDrivePicker(true);
      return;
    }
    setUploadTargetId(null);
    fileInputRef.current?.click();
  };

  const handleOpenPickerNew = () => {
    setErrorMsg(null);
    setNoticeMsg(null);
    setPickerTargetId(null);
    setShowDrivePicker(true);
  };

  const handleReplaceImage = (id: string) => {
    setErrorMsg(null);
    setNoticeMsg(null);
    if (!driveConnected) {
      setPickerTargetId(id);
      setShowDrivePicker(true);
      return;
    }
    setUploadTargetId(id);
    fileInputRef.current?.click();
  };

  const handlePickReplaceImage = (id: string) => {
    setErrorMsg(null);
    setNoticeMsg(null);
    setPickerTargetId(id);
    setShowDrivePicker(true);
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setErrorMsg(null);
    setNoticeMsg(null);
    setUploading(true);
    try {
      const uploaded = await uploadAssetToDrive({
        project,
        category: 'latar',
        file,
        fileName: file.name,
      });

      if (uploadTargetId) {
        updateBackground(uploadTargetId, { imageUrl: uploaded.canonicalUrl });
      } else {
        const cleanName = file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ');
        const newBg: VNBackground = {
          id: createId('bg'),
          name: cleanName || `Latar ${project.backgrounds.length + 1}`,
          locationNote: 'Latar Google Drive',
          imageUrl: uploaded.canonicalUrl,
          defaultFilter: 'none',
        };
        appendBackground(newBg);
      }
      const optNote = formatOptimizationNotice(uploaded.optimization);
      setNoticeMsg(
        optNote
          ? `Tersimpan di Google Drive (${uploaded.name} · ${optNote}) dengan izin publik otomatis.`
          : `Tersimpan di Google Drive (${uploaded.name}) dengan izin publik otomatis.`,
      );
    } catch (err) {
      if (err instanceof DriveAuthError) {
        setPickerTargetId(uploadTargetId);
        setShowDrivePicker(true);
      }
      setErrorMsg(err instanceof Error ? err.message : 'Gagal mengunggah gambar latar ke Google Drive.');
    } finally {
      setUploading(false);
    }
  };

  const handleDeleteBackground = (id: string) => {
    const remaining = project.backgrounds.filter((b) => b.id !== id);
    const fallbackId = remaining[0]?.id ?? '';
    onUpdateProject((prev) => ({
      ...prev,
      updatedAt: new Date().toISOString(),
      coverBackgroundId: prev.coverBackgroundId === id ? fallbackId : prev.coverBackgroundId,
      backgrounds: remaining,
      scenes: prev.scenes.map((sc) =>
        sc.backgroundId === id ? { ...sc, backgroundId: fallbackId } : sc,
      ),
    }));
  };

  const pickerCurrentUrl = pickerTargetId
    ? project.backgrounds.find((b) => b.id === pickerTargetId)?.imageUrl
    : undefined;

  return (
    <div className="max-w-[1280px] mx-auto px-4 sm:px-6 py-6">
      <div className="flex flex-wrap items-end justify-between gap-4 mb-6">
        <div>
          <h1
            className="text-2xl sm:text-3xl font-semibold text-white"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            Galeri Latar Tempat
          </h1>
          <p className="text-sm text-slate-400 mt-1">
            Unggah gambar latar 16:9 langsung ke folder <span className="text-slate-200 font-medium">Latar</span> di Google Drive atau pilih aset yang sudah tersimpan untuk novel ini.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            onChange={handleFileChange}
            className="hidden"
          />
          <button
            type="button"
            disabled={uploading}
            onClick={handleOpenPickerNew}
            className="inline-flex items-center gap-2 px-3.5 py-2.5 rounded-lg bg-white/8 hover:bg-white/14 disabled:opacity-60 text-white text-sm font-medium transition-colors whitespace-nowrap"
          >
            <FolderOpen className="w-4 h-4 text-[#E8B86D]" />
            <span>Pilih dari Aset Drive</span>
          </button>
          <button
            type="button"
            disabled={uploading}
            onClick={handleUploadNew}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#DC4C3E] hover:bg-[#C93E31] disabled:opacity-60 text-white text-sm font-semibold transition-colors whitespace-nowrap"
          >
            {uploading ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Plus className="w-4 h-4" />
            )}
            <span>{uploading ? 'Mengunggah...' : 'Unggah Latar ke Drive'}</span>
          </button>
        </div>
      </div>

      {noticeMsg && (
        <p className="mb-4 text-xs text-[#73C29B] bg-[#73C29B]/10 border border-[#73C29B]/25 rounded-lg px-4 py-2.5">
          {noticeMsg}
        </p>
      )}
      {errorMsg && (
        <p className="mb-4 text-xs text-red-400 bg-red-500/10 border border-red-500/20 rounded-lg px-4 py-2.5">
          {errorMsg}
        </p>
      )}

      {project.backgrounds.length === 0 ? (
        <div className="rounded-xl bg-[#151A23] border border-white/8 p-10 text-center max-w-lg mx-auto space-y-4">
          <ImagePlus className="w-8 h-8 text-[#E8B86D] mx-auto" />
          <h2
            className="text-xl font-semibold text-white"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            Belum Ada Latar di Proyek Ini
          </h2>
          <p className="text-sm text-slate-400 leading-relaxed">
            Unggah latar tempat pertamamu langsung ke Google Drive atau pilih dari pustaka aset novel ini. Latar pertama otomatis terpasang ke sampul dan babak awal.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
            <button
              type="button"
              disabled={uploading}
              onClick={handleUploadNew}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#DC4C3E] hover:bg-[#C93E31] disabled:opacity-60 text-white text-sm font-semibold transition-colors"
            >
              <Upload className="w-4 h-4" />
              <span>Unggah ke Google Drive</span>
            </button>
            <button
              type="button"
              disabled={uploading}
              onClick={handleOpenPickerNew}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-white/8 hover:bg-white/14 disabled:opacity-60 text-slate-200 text-sm font-medium transition-colors"
            >
              <FolderOpen className="w-4 h-4 text-[#E8B86D]" />
              <span>Pilih dari Aset Drive</span>
            </button>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {project.backgrounds.map((bg) => {
            const usedCount = project.scenes.filter((s) => s.backgroundId === bg.id).length;
            return (
              <div
                key={bg.id}
                className="rounded-xl bg-[#151A23] border border-white/8 overflow-hidden flex flex-col"
              >
                <div className="relative aspect-video bg-[#0E1117] overflow-hidden flex items-center justify-center">
                  {bg.imageUrl ? (
                    <img
                      src={resolvePlayableImageUrl(bg.imageUrl)}
                      alt={bg.name}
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
                    <div className="text-center px-4 space-y-1">
                      <ImagePlus className="w-6 h-6 text-slate-500 mx-auto" />
                      <p className="text-xs text-slate-400">
                        Unggah gambar atau pilih dari Aset Drive
                      </p>
                    </div>
                  )}
                  <div className="absolute bottom-2.5 right-2.5 flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={uploading}
                      onClick={() => handlePickReplaceImage(bg.id)}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md bg-[#0E1117]/88 hover:bg-[#0E1117] border border-white/15 text-xs font-medium text-slate-200 transition-colors"
                      title="Pilih gambar latar dari Aset Drive novel ini"
                    >
                      <FolderOpen className="w-3.5 h-3.5 text-[#E8B86D]" />
                      <span>Drive</span>
                    </button>
                    <button
                      type="button"
                      disabled={uploading}
                      onClick={() => handleReplaceImage(bg.id)}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md bg-[#0E1117]/88 hover:bg-[#0E1117] border border-white/15 text-xs font-medium text-white transition-colors"
                      title="Unggah gambar baru ke folder Latar di Drive"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      <span>{bg.imageUrl ? 'Ganti' : 'Unggah'}</span>
                    </button>
                  </div>
                </div>

                <div className="p-4 space-y-3 flex-1 flex flex-col justify-between">
                  <div className="space-y-2.5">
                    <input
                      type="text"
                      value={bg.name}
                      onChange={(e) => updateBackground(bg.id, { name: e.target.value })}
                      className="w-full rounded-lg bg-[#0E1117] border border-white/10 px-3 py-1.5 text-sm font-semibold text-white focus:outline-none focus:border-[#DC4C3E]"
                    />
                    <input
                      type="text"
                      value={bg.locationNote}
                      onChange={(e) => updateBackground(bg.id, { locationNote: e.target.value })}
                      placeholder="Catatan lokasi..."
                      className="w-full rounded-lg bg-[#0E1117] border border-white/10 px-3 py-1.5 text-xs text-slate-300 placeholder:text-slate-600 focus:outline-none focus:border-[#DC4C3E]"
                    />
                  </div>

                  <div className="pt-2 flex items-center justify-between gap-2 border-t border-white/6">
                    <select
                      value={bg.defaultFilter}
                      onChange={(e) =>
                        updateBackground(bg.id, {
                          defaultFilter: e.target.value as BackgroundFilter,
                        })
                      }
                      className="rounded-md bg-[#0E1117] border border-white/10 px-2.5 py-1 text-xs text-slate-300 focus:outline-none focus:border-[#DC4C3E]"
                    >
                      {FILTER_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          Suasana: {opt.label}
                        </option>
                      ))}
                    </select>

                    <div className="flex items-center gap-2 text-xs text-slate-400 font-mono tabular-nums">
                      <span>{usedCount} babak</span>
                      <button
                        type="button"
                        onClick={() => handleDeleteBackground(bg.id)}
                        className="p-1 text-slate-500 hover:text-red-400 transition-colors"
                        aria-label={`Hapus ${bg.name}`}
                        title="Hapus latar"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {showDrivePicker && (
        <DriveAssetPickerModal
          project={project}
          initialCategory="latar"
          acceptKind="image"
          title={pickerTargetId ? 'Ganti Gambar Latar dari Drive' : 'Tambah Latar dari Aset Drive'}
          currentUrl={pickerCurrentUrl}
          onSelect={(asset) => {
            if (pickerTargetId) {
              updateBackground(pickerTargetId, { imageUrl: asset.canonicalUrl });
            } else {
              const cleanName = asset.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ');
              const newBg: VNBackground = {
                id: createId('bg'),
                name: cleanName || `Latar ${project.backgrounds.length + 1}`,
                locationNote: 'Latar Google Drive',
                imageUrl: asset.canonicalUrl,
                defaultFilter: 'none',
              };
              appendBackground(newBg);
            }
            setNoticeMsg(`Memasang latar dari Google Drive: ${asset.name}`);
            setErrorMsg(null);
          }}
          onClose={() => setShowDrivePicker(false)}
        />
      )}
    </div>
  );
}
