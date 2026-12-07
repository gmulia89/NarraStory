import { useRef, useState } from 'react';
import { Plus, Trash2, Upload } from 'lucide-react';
import type { BackgroundFilter, VNBackground, VNProject } from '../types/vn';
import { createId, readImageFileAsDataUrl } from '../utils/storage';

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
        onUpdateProject((prev) => ({
          ...prev,
          updatedAt: new Date().toISOString(),
          backgrounds: [...prev.backgrounds, newBg],
        }));
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal memuat gambar latar.');
    } finally {
      e.target.value = '';
    }
  };

  const handleDeleteBackground = (id: string) => {
    if (project.backgrounds.length <= 1) return;
    const remaining = project.backgrounds.filter((b) => b.id !== id);
    onUpdateProject((prev) => ({
      ...prev,
      updatedAt: new Date().toISOString(),
      coverBackgroundId:
        prev.coverBackgroundId === id ? remaining[0].id : prev.coverBackgroundId,
      backgrounds: remaining,
      scenes: prev.scenes.map((sc) =>
        sc.backgroundId === id ? { ...sc, backgroundId: remaining[0].id } : sc,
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
            Unggah latar 16:9 kustom dari perangkatmu atau sesuaikan suasana bawaan untuk tiap lokasi.
          </p>
        </div>

        <div>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            onChange={handleFileChange}
            className="hidden"
          />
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

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
        {project.backgrounds.map((bg) => {
          const usedCount = project.scenes.filter((s) => s.backgroundId === bg.id).length;
          return (
            <div
              key={bg.id}
              className="rounded-xl bg-[#151A23] border border-white/8 overflow-hidden flex flex-col"
            >
              <div className="relative aspect-video bg-[#0E1117] overflow-hidden">
                {bg.imageUrl && (
                  <img
                    src={bg.imageUrl}
                    alt={bg.name}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                )}
                <button
                  type="button"
                  onClick={() => handleReplaceImage(bg.id)}
                  className="absolute bottom-2.5 right-2.5 inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md bg-[#0E1117]/85 hover:bg-[#0E1117] border border-white/15 text-xs font-medium text-white transition-colors"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>Ganti Gambar</span>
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
                  <input
                    type="url"
                    value={bg.imageUrl.startsWith('https://') ? bg.imageUrl : ''}
                    onChange={(e) => {
                      const val = e.target.value.trim();
                      if (val) updateBackground(bg.id, { imageUrl: val });
                    }}
                    placeholder="URL gambar daring (https://...) untuk publikasi"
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
                    {project.backgrounds.length > 1 && (
                      <button
                        type="button"
                        onClick={() => handleDeleteBackground(bg.id)}
                        className="p-1 text-slate-500 hover:text-red-400 transition-colors"
                        aria-label={`Hapus ${bg.name}`}
                        title="Hapus latar"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
