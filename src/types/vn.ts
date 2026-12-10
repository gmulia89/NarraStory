export type CharacterPosition = 'left' | 'center' | 'right';

export type BuiltinCharacterExpression =
  | 'normal'
  | 'senang'
  | 'terkejut'
  | 'serius'
  | 'sedih'
  | 'marah'
  | 'malu';

export type CharacterExpression = BuiltinCharacterExpression | (string & {});

export interface VNCustomExpression {
  id: string;
  label: string;
  imageUrl: string;
}

export const MAX_CUSTOM_EXPRESSIONS = 20;
export const MAX_EXPRESSION_LABEL_LENGTH = 40;

export const CHARACTER_EXPRESSIONS: { value: BuiltinCharacterExpression; label: string }[] = [
  { value: 'normal', label: 'Normal' },
  { value: 'senang', label: 'Senang' },
  { value: 'sedih', label: 'Sedih' },
  { value: 'terkejut', label: 'Terkejut' },
  { value: 'serius', label: 'Serius' },
  { value: 'marah', label: 'Marah' },
  { value: 'malu', label: 'Malu' },
];

export function isBuiltinExpression(expr: string): expr is BuiltinCharacterExpression {
  return (
    expr === 'normal' ||
    expr === 'senang' ||
    expr === 'terkejut' ||
    expr === 'serius' ||
    expr === 'sedih' ||
    expr === 'marah' ||
    expr === 'malu'
  );
}

export function getBuiltinExpressionDefaultLabel(expr: BuiltinCharacterExpression): string {
  return CHARACTER_EXPRESSIONS.find((item) => item.value === expr)?.label ?? 'Normal';
}

export type SpriteDisplayMode = 'cutout' | 'framed' | 'transparent';

export type CharacterCategory = 'character' | 'special_image';

export type SceneTransition = 'fade' | 'cut' | 'flash';

export type BackgroundFilter = 'none' | 'warm' | 'night' | 'rain' | 'sepia';

export type StageEffect =
  | 'none'
  | 'bokeh'
  | 'sparkles'
  | 'petals'
  | 'rain'
  | 'vignette'
  | 'flash'
  | 'heartbeat'
  | 'shake'
  | 'dim';

export const STAGE_EFFECTS: { value: StageEffect; label: string }[] = [
  { value: 'none', label: 'Normal' },
  { value: 'bokeh', label: 'Light Bokeh' },
  { value: 'sparkles', label: 'Kilau Cahaya' },
  { value: 'petals', label: 'Kelopak Melayang' },
  { value: 'rain', label: 'Hujan Rintik' },
  { value: 'vignette', label: 'Fokus Sinematik' },
  { value: 'flash', label: 'Kilat / Memori' },
  { value: 'heartbeat', label: 'Detak Jantung' },
  { value: 'shake', label: 'Getar' },
  { value: 'dim', label: 'Redup' },
];

export type DialogueSfx =
  | 'none'
  | 'heels'
  | 'crowd'
  | 'door_chime'
  | 'door_knock'
  | 'footsteps'
  | 'glass_clink'
  | 'paper_flip'
  | 'phone_buzz'
  | 'heartbeat'
  | 'rain_thunder'
  | 'dramatic_hit'
  | 'sparkle_chime';

export const DIALOGUE_SFX_OPTIONS: { value: DialogueSfx; label: string }[] = [
  { value: 'none', label: 'Tanpa Efek Suara' },
  { value: 'heels', label: 'Ketukan Heels' },
  { value: 'crowd', label: 'Suara Keramaian' },
  { value: 'door_chime', label: 'Lonceng Pintu Kafe' },
  { value: 'door_knock', label: 'Ketukan Pintu Kayu' },
  { value: 'footsteps', label: 'Langkah Kaki' },
  { value: 'glass_clink', label: 'Dentingan Gelas' },
  { value: 'paper_flip', label: 'Balik Berkas / Kertas' },
  { value: 'phone_buzz', label: 'Notifikasi / Getar Ponsel' },
  { value: 'heartbeat', label: 'Detak Jantung' },
  { value: 'rain_thunder', label: 'Guntur & Hujan' },
  { value: 'dramatic_hit', label: 'Dentuman Dramatis' },
  { value: 'sparkle_chime', label: 'Kilau Romantis' },
];

export type VoiceAdvanceMode = 'lock' | 'cut';

export const DEFAULT_BGM_VOLUME = 45;
export const DEFAULT_SFX_VOLUME = 75;
export const DEFAULT_VOICE_VOLUME = 90;
export const DEFAULT_VOICE_ADVANCE_MODE: VoiceAdvanceMode = 'cut';
export const BGM_VOICE_DUCK_FACTOR = 0.45;

export function isVoiceAdvanceMode(value: unknown): value is VoiceAdvanceMode {
  return value === 'lock' || value === 'cut';
}

export function clampVolumePercent(value: unknown, fallback: number): number {
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(0, Math.min(100, Math.round(num)));
}

export function resolveSceneBgmVolume(
  project: { defaultBgmVolume?: number } | null | undefined,
  scene: { musicVolume?: number } | null | undefined,
): number {
  if (typeof scene?.musicVolume === 'number' && Number.isFinite(scene.musicVolume)) {
    return clampVolumePercent(scene.musicVolume, DEFAULT_BGM_VOLUME);
  }
  if (typeof project?.defaultBgmVolume === 'number' && Number.isFinite(project.defaultBgmVolume)) {
    return clampVolumePercent(project.defaultBgmVolume, DEFAULT_BGM_VOLUME);
  }
  return DEFAULT_BGM_VOLUME;
}

export function resolveLineSfxVolume(
  project: { defaultSfxVolume?: number } | null | undefined,
  line: { sfxVolume?: number } | null | undefined,
): number {
  if (typeof line?.sfxVolume === 'number' && Number.isFinite(line.sfxVolume)) {
    return clampVolumePercent(line.sfxVolume, DEFAULT_SFX_VOLUME);
  }
  if (typeof project?.defaultSfxVolume === 'number' && Number.isFinite(project.defaultSfxVolume)) {
    return clampVolumePercent(project.defaultSfxVolume, DEFAULT_SFX_VOLUME);
  }
  return DEFAULT_SFX_VOLUME;
}

export function resolveLineVoiceVolume(
  project: { defaultVoiceVolume?: number } | null | undefined,
  line: { voiceVolume?: number } | null | undefined,
): number {
  if (typeof line?.voiceVolume === 'number' && Number.isFinite(line.voiceVolume)) {
    return clampVolumePercent(line.voiceVolume, DEFAULT_VOICE_VOLUME);
  }
  if (
    typeof project?.defaultVoiceVolume === 'number' &&
    Number.isFinite(project.defaultVoiceVolume)
  ) {
    return clampVolumePercent(project.defaultVoiceVolume, DEFAULT_VOICE_VOLUME);
  }
  return DEFAULT_VOICE_VOLUME;
}

export function resolveLineVoiceAdvanceMode(
  project: { defaultVoiceAdvanceMode?: VoiceAdvanceMode } | null | undefined,
  line: { voiceAdvanceMode?: VoiceAdvanceMode } | null | undefined,
): VoiceAdvanceMode {
  if (isVoiceAdvanceMode(line?.voiceAdvanceMode)) {
    return line.voiceAdvanceMode;
  }
  if (isVoiceAdvanceMode(project?.defaultVoiceAdvanceMode)) {
    return project.defaultVoiceAdvanceMode;
  }
  return DEFAULT_VOICE_ADVANCE_MODE;
}

export interface VNCharacter {
  id: string;
  name: string;
  role: string;
  color: string;
  imageUrl: string;
  expressionImages?: Partial<Record<BuiltinCharacterExpression, string>>;
  expressionLabels?: Partial<Record<BuiltinCharacterExpression, string>>;
  customExpressions?: VNCustomExpression[];
  spriteMode: SpriteDisplayMode;
  category?: CharacterCategory;
}

export function getBuiltinExpressionLabel(
  character: VNCharacter,
  expr: BuiltinCharacterExpression,
): string {
  const custom = character.expressionLabels?.[expr]?.trim();
  if (custom) return custom.slice(0, MAX_EXPRESSION_LABEL_LENGTH);
  return getBuiltinExpressionDefaultLabel(expr);
}

export interface CharacterExpressionOption {
  value: CharacterExpression;
  label: string;
  defaultLabel?: string;
  isRenamed?: boolean;
  isCustom: boolean;
  imageUrl: string;
}

export function getCharacterExpressionOptions(
  character: VNCharacter,
): CharacterExpressionOption[] {
  const builtins: CharacterExpressionOption[] = CHARACTER_EXPRESSIONS.map((expr) => {
    const resolvedLabel = getBuiltinExpressionLabel(character, expr.value);
    return {
      value: expr.value,
      label: resolvedLabel,
      defaultLabel: expr.label,
      isRenamed: resolvedLabel !== expr.label,
      isCustom: false,
      imageUrl:
        expr.value === 'normal'
          ? character.imageUrl || ''
          : character.expressionImages?.[expr.value] || '',
    };
  });

  const customs: CharacterExpressionOption[] = (character.customExpressions ?? []).map((ce) => ({
    value: ce.id,
    label: ce.label,
    isCustom: true,
    imageUrl: ce.imageUrl || '',
  }));

  return [...builtins, ...customs];
}

export function isCharacterCountedInCover(character: VNCharacter): boolean {
  return character.category !== 'special_image';
}

export function countCoverCharacters(characters: VNCharacter[]): number {
  return characters.filter(isCharacterCountedInCover).length;
}

export function resolveCharacterImage(
  character: VNCharacter,
  expression: CharacterExpression = 'normal',
): { url: string; isCustomExpression: boolean } {
  if (expression !== 'normal') {
    const customMatch = character.customExpressions?.find((ce) => ce.id === expression);
    if (customMatch?.imageUrl?.trim()) {
      return { url: customMatch.imageUrl.trim(), isCustomExpression: true };
    }
    const presetUrl = isBuiltinExpression(expression)
      ? character.expressionImages?.[expression]?.trim()
      : undefined;
    if (presetUrl) {
      return { url: presetUrl, isCustomExpression: true };
    }
  }
  return { url: character.imageUrl, isCustomExpression: false };
}

export interface VNBackground {
  id: string;
  name: string;
  locationNote: string;
  imageUrl: string;
  defaultFilter: BackgroundFilter;
}

export interface VNStageCharacter {
  characterId: string;
  position: CharacterPosition;
  expression: CharacterExpression;
  flipX?: boolean;
}

export interface VNChoice {
  id: string;
  label: string;
  targetSceneId: string;
}

export interface VNDialogueLine {
  id: string;
  speakerId: string | null; // null = Narasi
  speakerAlias?: string; // Optional custom speaker display override
  text: string;
  stageCharacters: VNStageCharacter[];
  effect: StageEffect;
  customBackgroundUrl?: string; // Optional per-dialogue custom background image (Google Drive, GitHub, or https://)
  featuredImageUrl?: string; // Optional large insert photo or YouTube video that leaves surrounding background visible
  featuredImagePosition?: CharacterPosition;
  soundEffect?: DialogueSfx;
  customSfxUrl?: string; // Optional custom audio SFX URL (GitHub raw, /sfx/, Google Drive, or https://)
  sfxVolume?: number; // Optional per-dialogue SFX volume override (0-100), defaults to project.defaultSfxVolume
  voiceUrl?: string; // Optional per-dialogue Voice Over MP3/audio URL (Google Drive Voice folder or https://)
  voiceVolume?: number; // Optional per-dialogue Voice Over volume override (0-100), defaults to project.defaultVoiceVolume
  voiceAdvanceMode?: VoiceAdvanceMode; // Optional per-dialogue behavior ('lock' = wait for voice, 'cut' = cut voice on advance)
}

export interface VNChapter {
  id: string;
  title: string;
  description?: string;
}

export interface VNScene {
  id: string;
  title: string;
  chapterId?: string;
  backgroundId: string;
  backgroundFilter: BackgroundFilter;
  transition: SceneTransition;
  lines: VNDialogueLine[];
  choices: VNChoice[]; // Displayed after the last line of the scene
  nextSceneId: string | null; // Used when choices is empty
  isEnding?: boolean;
  endingTitle?: string;
  musicUrl?: string;
  musicVolume?: number; // Optional per-scene BGM volume override (0-100), defaults to project.defaultBgmVolume
}

export interface VNProject {
  id: string;
  title: string;
  subtitle: string;
  author: string;
  coverBackgroundId: string;
  coverVideoUrl?: string;
  wattpadUrl?: string;
  defaultBgmVolume?: number; // Creator default BGM volume (0-100), defaults to 45
  defaultSfxVolume?: number; // Creator default SFX volume (0-100), defaults to 75
  defaultVoiceVolume?: number; // Creator default Voice Over volume (0-100), defaults to 90
  defaultVoiceAdvanceMode?: VoiceAdvanceMode; // Creator default Voice Over behavior ('lock' | 'cut'), defaults to 'cut'
  startSceneId: string;
  chapters?: VNChapter[];
  characters: VNCharacter[];
  backgrounds: VNBackground[];
  scenes: VNScene[];
  updatedAt: string;
  publishedNovelId?: string;
}

export interface ChapterSceneGroup<T extends { id: string; chapterId?: string }> {
  chapter: VNChapter | null;
  chapterIndex: number;
  scenes: { scene: T; globalIndex: number }[];
}

export function groupScenesByChapter<T extends { id: string; chapterId?: string }>(
  scenes: T[],
  chapters?: VNChapter[],
): ChapterSceneGroup<T>[] {
  const validChapters = Array.isArray(chapters) ? chapters : [];
  if (validChapters.length === 0) {
    return [
      {
        chapter: null,
        chapterIndex: -1,
        scenes: scenes.map((scene, globalIndex) => ({ scene, globalIndex })),
      },
    ];
  }

  const chapterMap = new Map<string, { scene: T; globalIndex: number }[]>();
  validChapters.forEach((ch) => chapterMap.set(ch.id, []));
  const unassigned: { scene: T; globalIndex: number }[] = [];

  scenes.forEach((scene, globalIndex) => {
    const cid = scene.chapterId?.trim();
    if (cid && chapterMap.has(cid)) {
      chapterMap.get(cid)!.push({ scene, globalIndex });
    } else {
      unassigned.push({ scene, globalIndex });
    }
  });

  const groups: ChapterSceneGroup<T>[] = validChapters.map((chapter, chapterIndex) => ({
    chapter,
    chapterIndex,
    scenes: chapterMap.get(chapter.id) ?? [],
  }));

  if (unassigned.length > 0) {
    groups.push({
      chapter: null,
      chapterIndex: -1,
      scenes: unassigned,
    });
  }

  return groups;
}

export interface VNBacklogEntry {
  id: string;
  sceneTitle: string;
  speakerName: string | null;
  speakerColor?: string;
  text: string;
}

export interface VNSaveSlot {
  slotId: number;
  savedAt: string;
  sceneId: string;
  sceneTitle: string;
  lineIndex: number;
  previewText: string;
  backgroundUrl: string;
  backlog: VNBacklogEntry[];
}

export type AppView = 'script' | 'play' | 'characters' | 'backgrounds' | 'gallery';
