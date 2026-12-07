import { useRef, useState } from 'react';
import { Plus, Trash2, Upload } from 'lucide-react';
import type { SpriteDisplayMode, VNCharacter, VNProject } from '../types/vn';
import { BUILTIN_ASSETS } from '../data/starterProject';
import { createId, readImageFileAsDataUrl } from '../utils/storage';

interface CharacterStudioProps {
  project: VNProject;
  onUpdateProject: (updater: (prev: VNProject) => VNProject) => void;
}

const ACCENT_SWATCHES = ['#E8B86D', '#73C29B', '#E57A6E', '#7AA6E5', '#C39BE8', '#F2C185'];

const BUILTIN_PORTRAITS = [
  { label: 'Nadia', url: BUILTIN_ASSETS.charNadia },
  { label: 'Raka', url: BUILTIN_ASSETS.charRaka },
  { label: 'Sinta', url: BUILTIN_ASSETS.charSinta },
];

export function CharacterStudio({ project, onUpdateProject }: CharacterStudioProps) {
  const [selectedId, setSelectedId] = useState<string>(project.characters[0]?.id ?? '');
  const [uploadError, setUploadError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const activeChar =
    project.characters.find((c) => c.id === selectedId) ?? project.characters[0] ?? null;

  const updateChar = (id: string, patch: Partial<VNCharacter>) => {
    onUpdateProject((prev) => ({
      ...prev,
      updatedAt: new Date().toISOString(),
      characters: prev.characters.map((c) => (c.id === id ? { ...c, ...patch } : c)),
    }));
  };

  const handleAddCharacter = () => {
    const newId = createId('char');
    const color = ACCENT_SWATCHES[project.characters.length % ACCENT_SWATCHES.length];
    const newChar: VNCharacter = {
      id: newId,
      name: `Karakter ${project.characters.length + 1}`,
      role: 'Peran karakter dalam cerita',
      color,
      imageUrl: BUILTIN_ASSETS.charNadia,
      spriteMode: 'cutout',
    };
    onUpdateProject((prev) => ({
      ...prev,
      updatedAt: new Date().toISOString(),
      characters: [...prev.characters, newChar],
    }));
    setSelectedId(newId);
  };

  const handleDeleteCharacter = (id: string) => {
    if (project.characters.length <= 1) return;
    const remaining = project.characters.filter((c) => c.id !== id);
    onUpdateProject((prev) => ({
      ...prev,
      updatedAt: new Date().toISOString(),
      characters: remaining,
      scenes: prev.scenes.map((sc) => ({
        ...sc,
        lines: sc.lines.map((ln) => ({
          ...ln,
          speakerId: ln.speakerId === id ? null : ln.speakerId,
          stageCharacters: ln.stageCharacters.filter((s) => s.characterId !== id),
        })),
      })),
    }));
    if (selectedId === id) {
      setSelectedId(remaining[0]?.id ?? '');
    }
  };

  const handleUploadImage = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !activeChar) return;
    setUploadError(null);
    try {
      const dataUrl = await readImageFileAsDataUrl(file, 960);
      const isPng = file.type === 'image/png' || file.type === 'image/webp';
      updateChar(activeChar.id, {
        imageUrl: dataUrl,
        spriteMode: isPng ? 'transparent' : 'framed',
      });
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Gagal mengunggah gambar.');
    } finally {
      e.target.value = '';
    }
  };

  return (
    <div className="max-w-[1280px] mx-auto px-4 sm:px-6 py-6">
      <div className="flex flex-wrap items-end justify-between gap-4 mb-6">
        <div>
          <h1
            className="text-2xl sm:text-3xl font-semibold text-white"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            Pemeran & Karakter
          </h1>
          <p className="text-sm text-slate-400 mt-1">
            Kelola potret karakter, warna nama di kotak dialog, serta mode tampilan sprite di panggung.
          </p>
        </div>

        <button
          type="button"
          onClick={handleAddCharacter}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#DC4C3E] hover:bg-[#C93E31] text-white text-sm font-semibold transition-colors whitespace-nowrap"
        >
          <Plus className="w-4 h-4" />
          <span>Tambah Karakter</span>
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-[360px_minmax(0,1fr)] gap-6 items-start">
        {/* Character Directory List */}
        <div className="space-y-2.5">
          {project.characters.map((char) => {
            const isSelected = char.id === activeChar?.id;
            return (
              <button
                key={char.id}
                type="button"
                onClick={() => setSelectedId(char.id)}
                className={`w-full text-left p-3 rounded-xl border transition-colors flex items-center gap-3.5 ${
                  isSelected
                    ? 'bg-[#1A212E] border-white/20'
                    : 'bg-[#151A23] border-white/8 hover:border-white/15'
                }`}
              >
                <div className="w-14 h-16 rounded-lg overflow-hidden bg-[#0E1117] border border-white/10 shrink-0">
                  {char.imageUrl ? (
                    <img
                      src={char.imageUrl}
                      alt={char.name}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover object-top"
                    />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center text-sm font-semibold text-slate-400">
                      {char.name.slice(0, 1)}
                    </div>
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-semibold truncate" style={{ color: char.color }}>
                    {char.name}
                  </div>
                  <p className="text-xs text-slate-400 line-clamp-2 mt-0.5 leading-snug">
                    {char.role}
                  </p>
                </div>
              </button>
            );
          })}
        </div>

        {/* Character Detail Editor */}
        {activeChar && (
          <div className="rounded-xl bg-[#151A23] border border-white/8 p-6 grid grid-cols-1 md:grid-cols-[240px_minmax(0,1fr)] gap-6">
            {/* Portrait Preview */}
            <div className="space-y-3">
              <div className="aspect-[3/4] w-full rounded-xl overflow-hidden bg-[#0E1117] border border-white/10 relative">
                {activeChar.imageUrl && (
                  <img
                    src={activeChar.imageUrl}
                    alt={activeChar.name}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover object-top"
                  />
                )}
              </div>

              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                onChange={handleUploadImage}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="w-full inline-flex items-center justify-center gap-2 px-3.5 py-2 rounded-lg bg-white/8 hover:bg-white/14 text-xs font-medium text-white transition-colors"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>Unggah Gambar Sendiri</span>
              </button>

              <div>
                <label className="block text-[11px] text-slate-400 mb-1">
                  Atau URL Gambar (https://)
                </label>
                <input
                  type="url"
                  value={activeChar.imageUrl.startsWith('https://') ? activeChar.imageUrl : ''}
                  onChange={(e) => {
                    const val = e.target.value.trim();
                    if (val) {
                      updateChar(activeChar.id, { imageUrl: val, spriteMode: 'framed' });
                    }
                  }}
                  placeholder="https://contoh.com/karakter.png"
                  className="w-full rounded-lg bg-[#0E1117] border border-white/10 px-2.5 py-1.5 text-xs text-slate-200 placeholder:text-slate-600 focus:outline-none focus:border-[#DC4C3E]"
                />
              </div>

              {uploadError && <p className="text-xs text-red-400">{uploadError}</p>}

              <div className="pt-2">
                <p className="text-[11px] text-slate-400 mb-2">Atau pilih ilustrasi bawaan:</p>
                <div className="grid grid-cols-3 gap-1.5">
                  {BUILTIN_PORTRAITS.map((preset) => (
                    <button
                      key={preset.label}
                      type="button"
                      onClick={() =>
                        updateChar(activeChar.id, {
                          imageUrl: preset.url,
                          spriteMode: 'cutout',
                        })
                      }
                      className="rounded-md overflow-hidden border border-white/10 hover:border-[#DC4C3E] transition-colors aspect-[3/4]"
                      title={preset.label}
                    >
                      <img
                        src={preset.url}
                        alt={preset.label}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover object-top"
                      />
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Form Controls */}
            <div className="space-y-5">
              <div className="flex items-start justify-between gap-3">
                <h2 className="text-base font-semibold text-white">Detail Karakter</h2>
                {project.characters.length > 1 && (
                  <button
                    type="button"
                    onClick={() => handleDeleteCharacter(activeChar.id)}
                    className="inline-flex items-center gap-1.5 text-xs text-slate-400 hover:text-red-400 transition-colors"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Hapus</span>
                  </button>
                )}
              </div>

              <div>
                <label className="block text-xs text-slate-400 mb-1.5">Nama Karakter</label>
                <input
                  type="text"
                  value={activeChar.name}
                  onChange={(e) => updateChar(activeChar.id, { name: e.target.value })}
                  className="w-full rounded-lg bg-[#0E1117] border border-white/12 px-3.5 py-2 text-sm text-white focus:outline-none focus:border-[#DC4C3E]"
                />
              </div>

              <div>
                <label className="block text-xs text-slate-400 mb-1.5">Catatan Peran</label>
                <textarea
                  rows={2}
                  value={activeChar.role}
                  onChange={(e) => updateChar(activeChar.id, { role: e.target.value })}
                  className="w-full rounded-lg bg-[#0E1117] border border-white/12 px-3.5 py-2 text-sm text-white focus:outline-none focus:border-[#DC4C3E]"
                />
              </div>

              <div>
                <label className="block text-xs text-slate-400 mb-2">
                  Warna Nama di Kotak Dialog
                </label>
                <div className="flex flex-wrap items-center gap-2">
                  {ACCENT_SWATCHES.map((swatch) => (
                    <button
                      key={swatch}
                      type="button"
                      onClick={() => updateChar(activeChar.id, { color: swatch })}
                      className={`w-7 h-7 rounded-full border-2 transition-transform ${
                        activeChar.color.toLowerCase() === swatch.toLowerCase()
                          ? 'border-white scale-110'
                          : 'border-transparent hover:scale-105'
                      }`}
                      style={{ backgroundColor: swatch }}
                      aria-label={`Pilih warna ${swatch}`}
                    />
                  ))}
                  <input
                    type="color"
                    value={activeChar.color}
                    onChange={(e) => updateChar(activeChar.id, { color: e.target.value })}
                    className="w-8 h-8 rounded bg-transparent border-0 cursor-pointer"
                    aria-label="Pilih warna kustom"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs text-slate-400 mb-1.5">
                  Mode Tampilan di Panggung
                </label>
                <select
                  value={activeChar.spriteMode}
                  onChange={(e) =>
                    updateChar(activeChar.id, {
                      spriteMode: e.target.value as SpriteDisplayMode,
                    })
                  }
                  className="w-full rounded-lg bg-[#0E1117] border border-white/12 px-3.5 py-2 text-sm text-white focus:outline-none focus:border-[#DC4C3E]"
                >
                  <option value="cutout">Potong Latar Otomatis (Ilustrasi latar polos)</option>
                  <option value="framed">Bingkai Potret (Foto / latar bebas)</option>
                  <option value="transparent">Transparan Langsung (PNG tanpa latar)</option>
                </select>
              </div>

              {/* Mini Nameplate Preview */}
              <div className="pt-4 border-t border-white/8">
                <p className="text-xs text-slate-400 mb-2">Pratinjau Kotak Nama</p>
                <div className="rounded-lg bg-[#0B0E14] border border-white/10 p-4">
                  <div
                    className="text-sm font-semibold mb-1"
                    style={{ color: activeChar.color }}
                  >
                    {activeChar.name || 'Tanpa Nama'}
                  </div>
                  <p className="text-sm text-slate-200">
                    “Halo! Begini tampilan nama dan warna dialogku saat tampil di panggung cerita.”
                  </p>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
