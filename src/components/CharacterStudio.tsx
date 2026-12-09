import { useRef, useState } from 'react';
import {
  FolderOpen,
  Globe,
  ImagePlus,
  Layers,
  Loader2,
  Plus,
  RotateCcw,
  Trash2,
  Upload,
  User,
  UserPlus,
  X,
} from 'lucide-react';
import {
  MAX_CUSTOM_EXPRESSIONS,
  MAX_EXPRESSION_LABEL_LENGTH,
  countCoverCharacters,
  getBuiltinExpressionDefaultLabel,
  getCharacterExpressionOptions,
  isBuiltinExpression,
  isCharacterCountedInCover,
  type BuiltinCharacterExpression,
  type CharacterCategory,
  type CharacterExpression,
  type SpriteDisplayMode,
  type VNCharacter,
  type VNCustomExpression,
  type VNProject,
} from '../types/vn';
import { BUILTIN_ASSETS } from '../data/starterProject';
import { createId } from '../utils/storage';
import { getGoogleDriveFallbackUrl, resolvePlayableImageUrl } from '../utils/imageUrl';
import { formatOptimizationNotice } from '../utils/imageOptimizer';
import { DriveAuthError, uploadAssetToDrive } from '../services/driveAssetService';
import { DriveAssetPickerModal } from './DriveAssetPickerModal';
import { useDriveConnected } from './GoogleDriveConnectButton';

interface CharacterStudioProps {
  project: VNProject;
  onUpdateProject: (updater: (prev: VNProject) => VNProject) => void;
  onOpenPublishModal?: () => void;
}

const ACCENT_SWATCHES = ['#E8B86D', '#73C29B', '#E57A6E', '#7AA6E5', '#C39BE8', '#F2C185'];

const BUILTIN_PORTRAITS = [
  { label: 'Nadia', url: BUILTIN_ASSETS.charNadia },
  { label: 'Raka', url: BUILTIN_ASSETS.charRaka },
  { label: 'Sinta', url: BUILTIN_ASSETS.charSinta },
];

function countCharacterPhotos(char: VNCharacter): number {
  const base = char.imageUrl?.trim() ? 1 : 0;
  const presetExtras = Object.entries(char.expressionImages ?? {}).filter(
    ([key, val]) => key !== 'normal' && typeof val === 'string' && val.trim().length > 0,
  ).length;
  const customExtras = (char.customExpressions ?? []).filter(
    (ce) => typeof ce.imageUrl === 'string' && ce.imageUrl.trim().length > 0,
  ).length;
  return base + presetExtras + customExtras;
}

function getSlotImageUrl(char: VNCharacter, expr: CharacterExpression): string {
  if (expr === 'normal') return char.imageUrl || '';
  if (isBuiltinExpression(expr)) return char.expressionImages?.[expr] || '';
  return char.customExpressions?.find((ce) => ce.id === expr)?.imageUrl || '';
}

export function CharacterStudio({
  project,
  onUpdateProject,
  onOpenPublishModal,
}: CharacterStudioProps) {
  const [selectedId, setSelectedId] = useState<string>(project.characters[0]?.id ?? '');
  const [activeExpression, setActiveExpression] = useState<CharacterExpression>('normal');
  const [uploadingDrive, setUploadingDrive] = useState(false);
  const [showDrivePicker, setShowDrivePicker] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [uploadNotice, setUploadNotice] = useState<string | null>(null);
  const [addingCustomExpr, setAddingCustomExpr] = useState(false);
  const [newCustomLabel, setNewCustomLabel] = useState('');
  const [customExprError, setCustomExprError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const driveConnected = useDriveConnected();

  const activeChar =
    project.characters.find((c) => c.id === selectedId) ?? project.characters[0] ?? null;

  const activeExpressionOptions = activeChar ? getCharacterExpressionOptions(activeChar) : [];
  const activeExprMeta =
    activeExpressionOptions.find((e) => e.value === activeExpression) ??
    activeExpressionOptions[0] ?? {
      value: 'normal' as CharacterExpression,
      label: 'Normal',
      isCustom: false,
      imageUrl: '',
    };
  const activeCustomExpr =
    activeChar?.customExpressions?.find((ce) => ce.id === activeExpression) ?? null;
  const customExprCount = activeChar?.customExpressions?.length ?? 0;
  const canAddCustomExpr = customExprCount < MAX_CUSTOM_EXPRESSIONS;

  const updateChar = (id: string, patch: Partial<VNCharacter>) => {
    onUpdateProject((prev) => ({
      ...prev,
      updatedAt: new Date().toISOString(),
      characters: prev.characters.map((c) => (c.id === id ? { ...c, ...patch } : c)),
    }));
  };

  const setExpressionImage = (
    charId: string,
    expr: CharacterExpression,
    url: string,
    nextSpriteMode?: SpriteDisplayMode,
  ) => {
    onUpdateProject((prev) => ({
      ...prev,
      updatedAt: new Date().toISOString(),
      characters: prev.characters.map((c) => {
        if (c.id !== charId) return c;
        if (expr === 'normal') {
          return {
            ...c,
            imageUrl: url,
            spriteMode: nextSpriteMode ?? c.spriteMode,
          };
        }
        if (isBuiltinExpression(expr)) {
          const nextMap = { ...(c.expressionImages ?? {}) };
          if (url.trim()) {
            nextMap[expr] = url;
          } else {
            delete nextMap[expr];
          }
          return {
            ...c,
            expressionImages: nextMap,
            spriteMode: nextSpriteMode ?? c.spriteMode,
          };
        }
        const nextCustom = (c.customExpressions ?? []).map((ce) =>
          ce.id === expr ? { ...ce, imageUrl: url } : ce,
        );
        return {
          ...c,
          customExpressions: nextCustom,
          spriteMode: nextSpriteMode ?? c.spriteMode,
        };
      }),
    }));
  };

  const handleAddCustomExpression = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeChar) return;
    const trimmed = newCustomLabel.trim().slice(0, MAX_EXPRESSION_LABEL_LENGTH);
    if (!trimmed) {
      setCustomExprError('Tulis caption ekspresi terlebih dahulu.');
      return;
    }
    const existingList = activeChar.customExpressions ?? [];
    if (existingList.length >= MAX_CUSTOM_EXPRESSIONS) {
      setCustomExprError(`Maksimal ${MAX_CUSTOM_EXPRESSIONS} ekspresi kustom per karakter.`);
      return;
    }
    const normalized = trimmed.toLowerCase();
    const isDuplicate = activeExpressionOptions.some(
      (opt) => opt.label.trim().toLowerCase() === normalized,
    );
    if (isDuplicate) {
      setCustomExprError('Caption ekspresi dengan nama ini sudah ada pada karakter ini.');
      return;
    }

    const newExpr: VNCustomExpression = {
      id: createId('cx'),
      label: trimmed,
      imageUrl: '',
    };
    updateChar(activeChar.id, {
      customExpressions: [...existingList, newExpr],
    });
    setActiveExpression(newExpr.id);
    setNewCustomLabel('');
    setAddingCustomExpr(false);
    setCustomExprError(null);
    setUploadError(null);
    setUploadNotice(null);
  };

  const handleRenameBuiltinExpression = (
    charId: string,
    expr: BuiltinCharacterExpression,
    nextLabel: string,
  ) => {
    const clamped = nextLabel.slice(0, MAX_EXPRESSION_LABEL_LENGTH);
    onUpdateProject((prev) => ({
      ...prev,
      updatedAt: new Date().toISOString(),
      characters: prev.characters.map((c) => {
        if (c.id !== charId) return c;
        const nextLabels = { ...(c.expressionLabels ?? {}) };
        nextLabels[expr] = clamped;
        return {
          ...c,
          expressionLabels: nextLabels,
        };
      }),
    }));
  };

  const handleBlurBuiltinExpressionLabel = (
    charId: string,
    expr: BuiltinCharacterExpression,
  ) => {
    const targetChar = project.characters.find((c) => c.id === charId);
    if (!targetChar) return;
    const raw = targetChar.expressionLabels?.[expr];
    if (raw === undefined) return;
    const defaultLabel = getBuiltinExpressionDefaultLabel(expr);
    const trimmed = raw.trim().slice(0, MAX_EXPRESSION_LABEL_LENGTH);
    if (!trimmed || trimmed === defaultLabel) {
      handleResetBuiltinExpressionLabel(charId, expr);
    } else if (trimmed !== raw) {
      handleRenameBuiltinExpression(charId, expr, trimmed);
    }
  };

  const handleResetBuiltinExpressionLabel = (
    charId: string,
    expr: BuiltinCharacterExpression,
  ) => {
    onUpdateProject((prev) => ({
      ...prev,
      updatedAt: new Date().toISOString(),
      characters: prev.characters.map((c) => {
        if (c.id !== charId || !c.expressionLabels) return c;
        const nextLabels = { ...c.expressionLabels };
        delete nextLabels[expr];
        return {
          ...c,
          expressionLabels: nextLabels,
        };
      }),
    }));
  };

  const handleRenameCustomExpression = (charId: string, exprId: string, nextLabel: string) => {
    const clamped = nextLabel.slice(0, MAX_EXPRESSION_LABEL_LENGTH);
    onUpdateProject((prev) => ({
      ...prev,
      updatedAt: new Date().toISOString(),
      characters: prev.characters.map((c) => {
        if (c.id !== charId) return c;
        return {
          ...c,
          customExpressions: (c.customExpressions ?? []).map((ce) =>
            ce.id === exprId ? { ...ce, label: clamped } : ce,
          ),
        };
      }),
    }));
  };

  const handleBlurCustomExpressionLabel = (charId: string, exprId: string) => {
    const target = project.characters
      .find((c) => c.id === charId)
      ?.customExpressions?.find((ce) => ce.id === exprId);
    if (!target) return;
    const trimmed = target.label.trim().slice(0, MAX_EXPRESSION_LABEL_LENGTH);
    if (trimmed !== target.label || !trimmed) {
      handleRenameCustomExpression(charId, exprId, trimmed || 'Ekspresi Kustom');
    }
  };

  const handleDeleteCustomExpression = (charId: string, exprId: string) => {
    onUpdateProject((prev) => ({
      ...prev,
      updatedAt: new Date().toISOString(),
      characters: prev.characters.map((c) => {
        if (c.id !== charId) return c;
        return {
          ...c,
          customExpressions: (c.customExpressions ?? []).filter((ce) => ce.id !== exprId),
        };
      }),
      scenes: prev.scenes.map((sc) => ({
        ...sc,
        lines: sc.lines.map((ln) => ({
          ...ln,
          stageCharacters: ln.stageCharacters.map((stc) =>
            stc.characterId === charId && stc.expression === exprId
              ? { ...stc, expression: 'normal' }
              : stc,
          ),
        })),
      })),
    }));
    if (activeExpression === exprId) {
      setActiveExpression('normal');
    }
    setUploadError(null);
    setUploadNotice(null);
  };

  const handleSelectCharacter = (charId: string) => {
    setSelectedId(charId);
    setActiveExpression('normal');
    setAddingCustomExpr(false);
    setNewCustomLabel('');
    setCustomExprError(null);
    setUploadError(null);
    setUploadNotice(null);
  };

  const handleAddCharacter = () => {
    const newId = createId('char');
    const color = ACCENT_SWATCHES[project.characters.length % ACCENT_SWATCHES.length];
    const newChar: VNCharacter = {
      id: newId,
      name: `Karakter ${project.characters.length + 1}`,
      role: 'Peran karakter dalam cerita',
      color,
      imageUrl: '',
      expressionImages: {},
      customExpressions: [],
      spriteMode: 'framed',
      category: 'character',
    };
    onUpdateProject((prev) => ({
      ...prev,
      updatedAt: new Date().toISOString(),
      characters: [...prev.characters, newChar],
    }));
    setSelectedId(newId);
    setActiveExpression('normal');
    setAddingCustomExpr(false);
    setNewCustomLabel('');
    setCustomExprError(null);
  };

  const handleDeleteCharacter = (id: string) => {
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
      setActiveExpression('normal');
      setAddingCustomExpr(false);
      setNewCustomLabel('');
      setCustomExprError(null);
    }
  };

  const handleTriggerUpload = () => {
    setUploadError(null);
    setUploadNotice(null);
    if (!driveConnected) {
      setShowDrivePicker(true);
      return;
    }
    fileInputRef.current?.click();
  };

  const handleUploadImage = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !activeChar) return;
    setUploadError(null);
    setUploadNotice(null);
    setUploadingDrive(true);
    try {
      const uploaded = await uploadAssetToDrive({
        project,
        category: 'karakter',
        file,
        fileName: file.name,
      });
      const isTransparentSource =
        Boolean(uploaded.optimization?.hasTransparency) ||
        file.type === 'image/png' ||
        file.type === 'image/webp';
      const suggestedMode: SpriteDisplayMode | undefined =
        activeExpression === 'normal'
          ? isTransparentSource
            ? 'transparent'
            : 'framed'
          : undefined;
      setExpressionImage(activeChar.id, activeExpression, uploaded.canonicalUrl, suggestedMode);
      const optNote = formatOptimizationNotice(uploaded.optimization);
      setUploadNotice(
        optNote
          ? `Tersimpan di Google Drive (${uploaded.name} · ${optNote}) dengan izin publik.`
          : `Tersimpan di Google Drive (${uploaded.name}) dengan izin publik.`,
      );
    } catch (err) {
      if (err instanceof DriveAuthError) {
        setShowDrivePicker(true);
      }
      setUploadError(err instanceof Error ? err.message : 'Gagal mengunggah gambar ke Google Drive.');
    } finally {
      setUploadingDrive(false);
    }
  };

  const activeSlotUrl = activeChar ? getSlotImageUrl(activeChar, activeExpression) : '';
  const previewDisplayUrl = resolvePlayableImageUrl(activeSlotUrl || activeChar?.imageUrl || '');
  const usingFallbackPreview =
    activeExpression !== 'normal' && !activeSlotUrl && Boolean(activeChar?.imageUrl);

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
            Atur foto tokoh, ekspresi, serta kategori apakah masuk hitungan karakter di sampul atau sebagai gambar khusus.
          </p>
          {project.characters.length > 0 && (
            <p className="text-xs text-slate-500 mt-1 font-mono tabular-nums">
              {countCoverCharacters(project.characters)} tokoh dihitung di sampul
              {project.characters.length - countCoverCharacters(project.characters) > 0
                ? ` · ${project.characters.length - countCoverCharacters(project.characters)} gambar khusus`
                : ''}
            </p>
          )}
        </div>

        <div className="flex items-center gap-2.5 flex-wrap">
          {project.publishedNovelId && onOpenPublishModal && (
            <button
              type="button"
              onClick={onOpenPublishModal}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-white/10 hover:bg-white/16 border border-white/12 text-white text-sm font-medium transition-colors whitespace-nowrap"
            >
              <Globe className="w-4 h-4 text-[#E8B86D]" />
              <span>Perbarui Publikasi</span>
            </button>
          )}
          <button
            type="button"
            onClick={handleAddCharacter}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#DC4C3E] hover:bg-[#C93E31] text-white text-sm font-semibold transition-colors whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            <span>Tambah Karakter</span>
          </button>
        </div>
      </div>

      {project.characters.length === 0 ? (
        <div className="rounded-xl bg-[#151A23] border border-white/8 p-10 text-center max-w-lg mx-auto space-y-4">
          <UserPlus className="w-8 h-8 text-[#E8B86D] mx-auto" />
          <h2
            className="text-xl font-semibold text-white"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            Belum Ada Karakter di Proyek Ini
          </h2>
          <p className="text-sm text-slate-400 leading-relaxed">
            Tambahkan karakter pertamamu, lalu unggah foto utama dan ekspresi langsung ke folder{' '}
            <span className="text-slate-200 font-medium">Karakter</span> di Google Drive atau pilih dari aset novel ini.
          </p>
          <button
            type="button"
            onClick={handleAddCharacter}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#DC4C3E] hover:bg-[#C93E31] text-white text-sm font-semibold transition-colors"
          >
            <Plus className="w-4 h-4" />
            <span>Tambah Karakter Pertama</span>
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-[320px_minmax(0,1fr)] gap-6 items-start">
          {/* Character Directory List */}
          <div className="space-y-2.5">
            {project.characters.map((char) => {
              const isSelected = char.id === activeChar?.id;
              const photoCount = countCharacterPhotos(char);
              return (
                <button
                  key={char.id}
                  type="button"
                  onClick={() => handleSelectCharacter(char.id)}
                  className={`w-full text-left p-3 rounded-xl border transition-colors flex items-center gap-3.5 ${
                    isSelected
                      ? 'bg-[#1A212E] border-white/20'
                      : 'bg-[#151A23] border-white/8 hover:border-white/15'
                  }`}
                >
                  <div className="w-14 h-16 rounded-lg overflow-hidden bg-[#0E1117] border border-white/10 shrink-0">
                    {char.imageUrl ? (
                      <img
                        src={resolvePlayableImageUrl(char.imageUrl)}
                        alt={char.name}
                        referrerPolicy="no-referrer"
                        onError={(e) => {
                          const fallback = getGoogleDriveFallbackUrl(e.currentTarget.src);
                          if (fallback && e.currentTarget.src !== fallback) {
                            e.currentTarget.src = fallback;
                          }
                        }}
                        className="w-full h-full object-cover object-top"
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center text-sm font-semibold text-slate-300">
                        <span
                          className="w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold text-[#0E1117]"
                          style={{ backgroundColor: char.color }}
                        >
                          {(char.name || '?').slice(0, 1).toUpperCase()}
                        </span>
                      </div>
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-semibold truncate" style={{ color: char.color }}>
                      {char.name}
                    </div>
                    <p className="text-xs text-slate-400 line-clamp-1 mt-0.5 leading-snug">
                      {char.role}
                    </p>
                    <p className="text-[11px] text-slate-500 mt-1 font-mono tabular-nums truncate">
                      {photoCount} foto
                      {isCharacterCountedInCover(char)
                        ? ' · Tokoh'
                        : ' · Gambar Khusus'}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Character Detail Editor */}
          {activeChar && (
            <div className="rounded-xl bg-[#151A23] border border-white/8 p-5 sm:p-6 grid grid-cols-1 md:grid-cols-[248px_minmax(0,1fr)] gap-6">
              {/* Portrait Preview & Active Expression Uploader */}
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-white truncate">
                    {activeExpression === 'normal'
                      ? `Foto Utama (${activeExprMeta.label})`
                      : `Ekspresi: ${activeExprMeta.label}`}
                  </span>
                  {activeSlotUrl && (
                    <button
                      type="button"
                      onClick={() => setExpressionImage(activeChar.id, activeExpression, '')}
                      className="inline-flex items-center gap-1 text-[11px] text-slate-400 hover:text-red-400 transition-colors shrink-0"
                      title="Hapus foto untuk ekspresi ini"
                    >
                      <X className="w-3 h-3" />
                      <span>Hapus Foto</span>
                    </button>
                  )}
                </div>

                <div className="aspect-[3/4] w-full rounded-xl overflow-hidden bg-[#0E1117] border border-white/10 relative flex items-center justify-center">
                  {previewDisplayUrl ? (
                    <>
                      <img
                        src={previewDisplayUrl}
                        alt={`${activeChar.name} (${activeExprMeta.label})`}
                        referrerPolicy="no-referrer"
                        onError={(e) => {
                          const fallback = getGoogleDriveFallbackUrl(e.currentTarget.src);
                          if (fallback && e.currentTarget.src !== fallback) {
                            e.currentTarget.src = fallback;
                          }
                        }}
                        className={`w-full h-full object-cover object-top transition-opacity ${
                          usingFallbackPreview ? 'opacity-45' : 'opacity-100'
                        }`}
                      />
                      {usingFallbackPreview && (
                        <div className="absolute inset-x-3 bottom-3 rounded-lg bg-[#0E1117]/90 border border-white/12 px-3 py-2 text-center">
                          <p className="text-[11px] text-slate-200 leading-snug">
                            Belum ada foto khusus <strong>{activeExprMeta.label}</strong>. Saat ini memakai foto utama.
                          </p>
                        </div>
                      )}
                    </>
                  ) : (
                    <div className="p-5 text-center space-y-2.5">
                      <span
                        className="w-14 h-14 rounded-full mx-auto flex items-center justify-center text-xl font-bold text-[#0E1117]"
                        style={{ backgroundColor: activeChar.color }}
                      >
                        {(activeChar.name || '?').slice(0, 1).toUpperCase()}
                      </span>
                      <p className="text-xs text-slate-400 leading-relaxed">
                        Belum ada foto untuk ekspresi {activeExprMeta.label}. Unggah langsung ke Google Drive atau pilih dari aset novel ini.
                      </p>
                    </div>
                  )}
                </div>

                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  onChange={handleUploadImage}
                  className="hidden"
                />
                <div className="space-y-2">
                  <button
                    type="button"
                    disabled={uploadingDrive}
                    onClick={handleTriggerUpload}
                    className="w-full inline-flex items-center justify-center gap-2 px-3.5 py-2 rounded-lg bg-[#DC4C3E] hover:bg-[#C93E31] disabled:opacity-60 text-xs font-semibold text-white transition-colors"
                  >
                    {uploadingDrive ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Upload className="w-3.5 h-3.5" />
                    )}
                    <span>
                      {uploadingDrive
                        ? 'Mengunggah ke Drive...'
                        : activeExpression === 'normal' && !activeExprMeta.isRenamed
                          ? 'Unggah Foto ke Drive'
                          : `Unggah ${activeExprMeta.label} ke Drive`}
                    </span>
                  </button>

                  <button
                    type="button"
                    disabled={uploadingDrive}
                    onClick={() => {
                      setUploadError(null);
                      setShowDrivePicker(true);
                    }}
                    className="w-full inline-flex items-center justify-center gap-2 px-3.5 py-2 rounded-lg bg-white/8 hover:bg-white/14 disabled:opacity-60 text-xs font-medium text-slate-200 transition-colors"
                  >
                    <FolderOpen className="w-3.5 h-3.5 text-[#E8B86D]" />
                    <span>Pilih dari Aset Drive</span>
                  </button>
                </div>

                {uploadNotice && (
                  <p className="text-[11px] text-[#73C29B] leading-snug">{uploadNotice}</p>
                )}
                {uploadError && <p className="text-xs text-red-400 leading-snug">{uploadError}</p>}

                <div className="pt-2">
                  <p className="text-[11px] text-slate-400 mb-2">
                    Atau pilih ilustrasi bawaan untuk {activeExprMeta.label}:
                  </p>
                  <div className="grid grid-cols-3 gap-1.5">
                    {BUILTIN_PORTRAITS.map((preset) => (
                      <button
                        key={preset.label}
                        type="button"
                        onClick={() =>
                          setExpressionImage(
                            activeChar.id,
                            activeExpression,
                            preset.url,
                            'cutout',
                          )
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

              {/* Form Controls & Expression Photo Bank */}
              <div className="space-y-5">
                <div className="flex items-start justify-between gap-3">
                  <h2 className="text-base font-semibold text-white">Detail Karakter</h2>
                  <button
                    type="button"
                    onClick={() => handleDeleteCharacter(activeChar.id)}
                    className="inline-flex items-center gap-1.5 text-xs text-slate-400 hover:text-red-400 transition-colors"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Hapus</span>
                  </button>
                </div>

                {/* Multi-Photo Expression Selector Grid */}
                <div className="rounded-lg bg-[#0E1117] border border-white/8 p-3.5 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-200">
                      Koleksi Foto Ekspresi &amp; Emosi
                    </span>
                    <span className="text-[11px] font-mono tabular-nums text-slate-400">
                      {countCharacterPhotos(activeChar)}/{activeExpressionOptions.length} terisi
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-400 leading-relaxed">
                    Pilih kotak emosi di bawah lalu unggah foto ke Google Drive atau pilih dari aset novel ini. Anda juga bisa menambah ekspresi kustom dengan caption sendiri untuk dipakai di menu Naskah.
                  </p>
                  <div className="grid grid-cols-3 sm:grid-cols-4 gap-2 pt-1">
                    {activeExpressionOptions.map((expr) => {
                      const slotUrl = expr.imageUrl;
                      const isSelectedSlot = activeExpression === expr.value;
                      return (
                        <button
                          key={expr.value}
                          type="button"
                          onClick={() => {
                            setActiveExpression(expr.value);
                            setAddingCustomExpr(false);
                            setCustomExprError(null);
                            setUploadError(null);
                            setUploadNotice(null);
                          }}
                          className={`group rounded-lg overflow-hidden border text-left transition-all ${
                            isSelectedSlot
                              ? 'border-[#DC4C3E] ring-1 ring-[#DC4C3E] bg-[#1A212E]'
                              : 'border-white/10 hover:border-white/25 bg-[#151A23]'
                          }`}
                        >
                          <div className="aspect-[3/4] w-full bg-[#0A0D12] overflow-hidden flex items-center justify-center relative">
                            {slotUrl ? (
                              <img
                                src={resolvePlayableImageUrl(slotUrl)}
                                alt={`${activeChar.name} ${expr.label}`}
                                referrerPolicy="no-referrer"
                                onError={(e) => {
                                  const fallback = getGoogleDriveFallbackUrl(e.currentTarget.src);
                                  if (fallback && e.currentTarget.src !== fallback) {
                                    e.currentTarget.src = fallback;
                                  }
                                }}
                                className="w-full h-full object-cover object-top"
                              />
                            ) : (
                              <div className="flex flex-col items-center justify-center gap-1 text-slate-500 p-2 text-center">
                                <ImagePlus className="w-4 h-4 opacity-70" />
                                <span className="text-[10px] leading-tight">
                                  {expr.value === 'normal'
                                    ? 'Kosong'
                                    : expr.isCustom
                                      ? 'Kustom'
                                      : 'Utama'}
                                </span>
                              </div>
                            )}
                          </div>
                          <div className="px-2 py-1.5 flex items-center justify-between gap-1">
                            <span
                              className={`text-[11px] font-medium truncate ${
                                isSelectedSlot
                                  ? 'text-white'
                                  : expr.isCustom || expr.isRenamed
                                    ? 'text-[#E8B86D]'
                                    : 'text-slate-300'
                              }`}
                              title={
                                expr.isRenamed && expr.defaultLabel
                                  ? `${expr.label} (Bawaan: ${expr.defaultLabel})`
                                  : expr.label
                              }
                            >
                              {expr.label}
                            </span>
                            {slotUrl && (
                              <span className="text-[10px] text-[#73C29B] shrink-0">Ada</span>
                            )}
                          </div>
                        </button>
                      );
                    })}

                    {canAddCustomExpr && (
                      <button
                        type="button"
                        onClick={() => {
                          setAddingCustomExpr(true);
                          setCustomExprError(null);
                        }}
                        className={`rounded-lg border border-dashed text-center transition-colors flex flex-col items-center justify-center p-2.5 min-h-[120px] ${
                          addingCustomExpr
                            ? 'border-[#E8B86D] bg-[#1A212E] text-white'
                            : 'border-white/18 hover:border-[#E8B86D]/70 bg-[#121720]/70 hover:bg-[#1A212E]/80 text-slate-300 hover:text-white'
                        }`}
                      >
                        <Plus className="w-4 h-4 text-[#E8B86D] mb-1.5" />
                        <span className="text-[11px] font-medium leading-tight">
                          Tambah Ekspresi
                        </span>
                        <span className="text-[10px] text-slate-500 mt-1">
                          Caption bebas
                        </span>
                      </button>
                    )}
                  </div>

                  {/* Inline Form to Add a Custom Expression */}
                  {addingCustomExpr && (
                    <form
                      onSubmit={handleAddCustomExpression}
                      className="mt-2 pt-3 border-t border-white/8 space-y-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <label
                          htmlFor="new-custom-expr-caption"
                          className="text-[11px] font-medium text-slate-300"
                        >
                          Caption Ekspresi Kustom Baru
                        </label>
                        <span className="text-[10px] font-mono tabular-nums text-slate-500">
                          {newCustomLabel.length}/{MAX_EXPRESSION_LABEL_LENGTH}
                        </span>
                      </div>
                      <div className="flex flex-col sm:flex-row gap-2">
                        <input
                          id="new-custom-expr-caption"
                          type="text"
                          autoFocus
                          maxLength={MAX_EXPRESSION_LABEL_LENGTH}
                          value={newCustomLabel}
                          onChange={(e) => {
                            setNewCustomLabel(e.target.value);
                            if (customExprError) setCustomExprError(null);
                          }}
                          placeholder="Mis. Menangis, Kostum Pesta, Kilas Balik..."
                          className="flex-1 min-w-0 rounded-lg bg-[#151A23] border border-white/12 px-3 py-1.5 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-[#DC4C3E]"
                        />
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="submit"
                            className="px-3 py-1.5 rounded-lg bg-[#DC4C3E] hover:bg-[#C93E31] text-white text-xs font-semibold transition-colors"
                          >
                            Simpan
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setAddingCustomExpr(false);
                              setNewCustomLabel('');
                              setCustomExprError(null);
                            }}
                            className="px-2.5 py-1.5 rounded-lg bg-white/8 hover:bg-white/14 text-slate-300 text-xs font-medium transition-colors"
                          >
                            Batal
                          </button>
                        </div>
                      </div>
                      {customExprError && (
                        <p className="text-[11px] text-red-400">{customExprError}</p>
                      )}
                    </form>
                  )}

                  {/* Unified Inline Caption Editor Bar (Preset + Custom Expressions) */}
                  {!addingCustomExpr &&
                    (activeCustomExpr ? (
                      <div className="mt-2 pt-3 border-t border-white/8 space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <label
                            htmlFor="edit-expr-caption"
                            className="text-[11px] font-medium text-[#E8B86D]"
                          >
                            Ubah Caption Ekspresi Kustom
                          </label>
                          <span className="text-[10px] font-mono tabular-nums text-slate-500">
                            {activeCustomExpr.label.length}/{MAX_EXPRESSION_LABEL_LENGTH}
                          </span>
                        </div>
                        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                          <input
                            id="edit-expr-caption"
                            type="text"
                            maxLength={MAX_EXPRESSION_LABEL_LENGTH}
                            value={activeCustomExpr.label}
                            onChange={(e) =>
                              handleRenameCustomExpression(
                                activeChar.id,
                                activeCustomExpr.id,
                                e.target.value,
                              )
                            }
                            onBlur={() =>
                              handleBlurCustomExpressionLabel(activeChar.id, activeCustomExpr.id)
                            }
                            className="flex-1 min-w-0 rounded-lg bg-[#151A23] border border-white/12 px-3 py-1.5 text-xs text-white focus:outline-none focus:border-[#E8B86D]"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              handleDeleteCustomExpression(activeChar.id, activeCustomExpr.id)
                            }
                            className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/6 hover:bg-red-500/15 border border-white/10 hover:border-red-400/40 text-xs font-medium text-slate-300 hover:text-red-300 transition-colors shrink-0"
                            title="Hapus slot ekspresi kustom ini"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>Hapus Slot</span>
                          </button>
                        </div>
                      </div>
                    ) : isBuiltinExpression(activeExpression) ? (
                      (() => {
                        const defaultLabel = getBuiltinExpressionDefaultLabel(activeExpression);
                        const rawOverride = activeChar.expressionLabels?.[activeExpression];
                        const inputValue = rawOverride !== undefined ? rawOverride : defaultLabel;
                        const isCustomized =
                          rawOverride !== undefined &&
                          rawOverride.trim().length > 0 &&
                          rawOverride.trim() !== defaultLabel;

                        return (
                          <div className="mt-2 pt-3 border-t border-white/8 space-y-1.5">
                            <div className="flex items-center justify-between gap-2">
                              <label
                                htmlFor="edit-expr-caption"
                                className="text-[11px] font-medium text-slate-300"
                              >
                                Ubah Caption Ekspresi{' '}
                                {isCustomized && (
                                  <span className="text-slate-500 font-normal">
                                    (Bawaan: {defaultLabel})
                                  </span>
                                )}
                              </label>
                              <span className="text-[10px] font-mono tabular-nums text-slate-500">
                                {inputValue.length}/{MAX_EXPRESSION_LABEL_LENGTH}
                              </span>
                            </div>
                            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                              <input
                                id="edit-expr-caption"
                                type="text"
                                maxLength={MAX_EXPRESSION_LABEL_LENGTH}
                                value={inputValue}
                                placeholder={`Bawaan: ${defaultLabel}`}
                                onChange={(e) =>
                                  handleRenameBuiltinExpression(
                                    activeChar.id,
                                    activeExpression,
                                    e.target.value,
                                  )
                                }
                                onBlur={() =>
                                  handleBlurBuiltinExpressionLabel(activeChar.id, activeExpression)
                                }
                                className="flex-1 min-w-0 rounded-lg bg-[#151A23] border border-white/12 px-3 py-1.5 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-[#E8B86D]"
                              />
                              {isCustomized && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleResetBuiltinExpressionLabel(
                                      activeChar.id,
                                      activeExpression,
                                    )
                                  }
                                  className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/6 hover:bg-white/12 border border-white/10 text-xs font-medium text-slate-300 hover:text-white transition-colors shrink-0"
                                  title={`Kembalikan caption ke "${defaultLabel}"`}
                                >
                                  <RotateCcw className="w-3.5 h-3.5 text-[#E8B86D]" />
                                  <span>Reset ke {defaultLabel}</span>
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })()
                    ) : null)}
                </div>

                <div>
                  <label className="block text-xs text-slate-400 mb-1.5">Nama Karakter / Gambar</label>
                  <input
                    type="text"
                    value={activeChar.name}
                    onChange={(e) => updateChar(activeChar.id, { name: e.target.value })}
                    className="w-full rounded-lg bg-[#0E1117] border border-white/12 px-3.5 py-2 text-sm text-white focus:outline-none focus:border-[#DC4C3E]"
                  />
                </div>

                {/* Category & Cover Count Toggle */}
                <div>
                  <label className="block text-xs text-slate-400 mb-2">
                    Kategori &amp; Hitungan di Sampul
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {(
                      [
                        {
                          value: 'character' as CharacterCategory,
                          title: 'Tokoh Cerita',
                          desc: 'Masuk hitungan jumlah karakter di layar sampul novel.',
                          Icon: User,
                        },
                        {
                          value: 'special_image' as CharacterCategory,
                          title: 'Gambar Khusus',
                          desc: 'Untuk ilustrasi/properti khusus; tidak dihitung di sampul.',
                          Icon: Layers,
                        },
                      ] as const
                    ).map(({ value, title, desc, Icon }) => {
                      const currentCategory: CharacterCategory = isCharacterCountedInCover(activeChar)
                        ? 'character'
                        : 'special_image';
                      const isActive = currentCategory === value;
                      return (
                        <button
                          key={value}
                          type="button"
                          onClick={() => updateChar(activeChar.id, { category: value })}
                          className={`text-left p-3 rounded-lg border transition-colors ${
                            isActive
                              ? 'bg-[#1D2432] border-[#DC4C3E] text-white'
                              : 'bg-[#0E1117] border-white/10 text-slate-300 hover:border-white/20'
                          }`}
                        >
                          <div className="flex items-center gap-2 text-xs font-semibold">
                            <Icon
                              className={`w-3.5 h-3.5 ${
                                isActive ? 'text-[#E8B86D]' : 'text-slate-400'
                              }`}
                            />
                            <span>{title}</span>
                          </div>
                          <p className="text-[11px] text-slate-400 mt-1 leading-snug">{desc}</p>
                        </button>
                      );
                    })}
                  </div>
                  {project.publishedNovelId && (
                    <p className="text-[11px] text-slate-500 mt-2 leading-snug">
                      Setelah mengubah kategori, klik <strong className="text-slate-300">Perbarui Publikasi</strong> agar hitungan karakter di Galeri dan pembaca umum ikut diperbarui.
                    </p>
                  )}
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

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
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
                      className="w-full rounded-lg bg-[#0E1117] border border-white/12 px-3 py-2 text-xs sm:text-sm text-white focus:outline-none focus:border-[#DC4C3E]"
                    >
                      <option value="cutout">Potong Latar Otomatis (Ilustrasi latar polos)</option>
                      <option value="framed">Bingkai Potret (Foto / latar bebas)</option>
                      <option value="transparent">Transparan Langsung (PNG tanpa latar)</option>
                    </select>
                  </div>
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
      )}

      {showDrivePicker && activeChar && (
        <DriveAssetPickerModal
          project={project}
          initialCategory="karakter"
          acceptKind="image"
          title={`Pilih Foto ${activeChar.name} (${activeExprMeta.label})`}
          currentUrl={activeSlotUrl}
          onSelect={(asset) => {
            const isPng = asset.mimeType === 'image/png' || asset.mimeType === 'image/webp';
            const suggestedMode: SpriteDisplayMode | undefined =
              activeExpression === 'normal' ? (isPng ? 'transparent' : 'framed') : undefined;
            setExpressionImage(activeChar.id, activeExpression, asset.canonicalUrl, suggestedMode);
            setUploadNotice(`Memasang aset Drive: ${asset.name}`);
            setUploadError(null);
          }}
          onClose={() => setShowDrivePicker(false)}
        />
      )}
    </div>
  );
}
