import { useRef, useState } from 'react';
import { ImagePlus, Link2, Plus, Trash2, Upload } from 'lucide-react';
import type { BackgroundFilter, VNBackground, VNProject } from '../types/vn';
import { createId, readImageFileAsDataUrl } from '../utils/storage';
import {
  getGoogleDriveFallbackUrl,
  normalizeImageUrl,
  resolvePlayableImageUrl,
} from '../utils/imageUrl';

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
  const [uploadTargetId, setUploadTargetId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [convertedBgIds, setConvertedBgIds] = useState<Record<string, boolean>>({});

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
    setUploadTargetId(null);
    fileInputRef.current?.click();
  };

  const handleAddEmptyUrlCard = () => {
    setErrorMsg(null);
    const newBg: VNBackground = {
      id: createId('bg'),
      name: `Latar ${project.backgrounds.length + 1}`,
      locationNote: 'Tempel URL gambar https:// atau unggah dari perangkat',
      imageUrl: '',
      defaultFilter: 'none',
    };
    appendBackground(newBg);
  };

  const handleReplaceImage = (id: string) => {
    setUploadTargetId(id);
    fileInputRef.current?.click();
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMsg(null);
    try {
      const dataUrl = await readImageFileAsDataUrl(file, 1440);
      if (uploadTargetId) {
        updateBackground(uploadTargetId, { imageUrl: dataUrl });
      } else {
        const cleanName = file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ');
        const newBg: VNBackground = {
          id: createId('bg'),
          name: cleanName || `Latar ${project.backgrounds.length + 1}`,
          locationNote: 'Latar unggahan kustom',
          imageUrl: dataUrl,
          defaultFilter: 'none',
        };
        appendBackground(newBg);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal memuat gambar latar.');
    } finally {
      e.target.value = '';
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
            Unggah latar 16:9 dari perangkatmu atau tempel langsung URL gambar maupun link bagikan Google Drive.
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
            onClick={handleAddEmptyUrlCard}
            className="inline-flex items-center gap-2 px-3.5 py-2.5 rounded-lg bg-white/8 hover:bg-white/14 text-white text-sm font-medium transition-colors whitespace-nowrap"
          >
            <Link2 className="w-4 h-4" />
            <span>Tambah Latar URL</span>
          </button>
          <button
            type="button"
            onClick={handleUploadNew}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#DC4C3E] hover:bg-[#C93E31] text-white text-sm font-semibold transition-colors whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            <span>Unggah Latar Baru</span>
          </button>
        </div>
      </div>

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
            Tambahkan latar tempat pertamamu dengan mengunggah gambar dari perangkat atau menempelkan URL gambar{' '}
            <code className="font-mono text-slate-300">https://</code>. Latar pertama otomatis terpasang ke sampul dan babak awal.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
            <button
              type="button"
              onClick={handleUploadNew}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#DC4C3E] hover:bg-[#C93E31] text-white text-sm font-semibold transition-colors"
            >
              <Upload className="w-4 h-4" />
              <span>Unggah Gambar Latar</span>
            </button>
            <button
              type="button"
              onClick={handleAddEmptyUrlCard}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-white/8 hover:bg-white/14 text-slate-200 text-sm font-medium transition-colors"
            >
              <Link2 className="w-4 h-4" />
              <span>Tambah dari URL</span>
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
                        Unggah gambar atau isi URL https:// di bawah
                      </p>
                    </div>
                  )}
                  <button
                    type="button"
                    onClick={() => handleReplaceImage(bg.id)}
                    className="absolute bottom-2.5 right-2.5 inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md bg-[#0E1117]/85 hover:bg-[#0E1117] border border-white/15 text-xs font-medium text-white transition-colors"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    <span>{bg.imageUrl ? 'Ganti Gambar' : 'Unggah Gambar'}</span>
                  </button>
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
                    <div>
                      <input
                        type="url"
                        value={bg.imageUrl.startsWith('https://') ? bg.imageUrl : ''}
                        onChange={(e) => {
                          const normalized = normalizeImageUrl(e.target.value);
                          setConvertedBgIds((prev) => ({
                            ...prev,
                            [bg.id]: normalized.convertedFromGDrive,
                          }));
                          updateBackground(bg.id, { imageUrl: normalized.url });
                        }}
                        placeholder="URL https:// atau link Google Drive (otomatis dikonversi)"
                        className="w-full rounded-lg bg-[#0E1117] border border-white/10 px-3 py-1.5 text-xs text-slate-300 placeholder:text-slate-600 focus:outline-none focus:border-[#DC4C3E]"
                      />
                      {convertedBgIds[bg.id] && (
                        <p className="mt-1 text-[11px] text-[#73C29B] leading-snug">
                          Link Google Drive otomatis dikonversi. Pastikan akses file: Siapa saja yang memiliki link.
                        </p>
                      )}
                    </div>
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
    </div>
  );
}
