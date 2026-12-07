export type CharacterPosition = 'left' | 'center' | 'right';

export type CharacterExpression =
  | 'normal'
  | 'senang'
  | 'terkejut'
  | 'serius'
  | 'sedih'
  | 'marah'
  | 'malu';

export const CHARACTER_EXPRESSIONS: { value: CharacterExpression; label: string }[] = [
  { value: 'normal', label: 'Normal' },
  { value: 'senang', label: 'Senang' },
  { value: 'sedih', label: 'Sedih' },
  { value: 'terkejut', label: 'Terkejut' },
  { value: 'serius', label: 'Serius' },
  { value: 'marah', label: 'Marah' },
  { value: 'malu', label: 'Malu' },
];

export type SpriteDisplayMode = 'cutout' | 'framed' | 'transparent';

export type CharacterCategory = 'character' | 'special_image';

export type SceneTransition = 'fade' | 'cut' | 'flash';

export type BackgroundFilter = 'none' | 'warm' | 'night' | 'rain' | 'sepia';

export type StageEffect = 'none' | 'shake' | 'dim';

export interface VNCharacter {
  id: string;
  name: string;
  role: string;
  color: string;
  imageUrl: string;
  expressionImages?: Partial<Record<CharacterExpression, string>>;
  spriteMode: SpriteDisplayMode;
  category?: CharacterCategory;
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
    const customUrl = character.expressionImages?.[expression]?.trim();
    if (customUrl) {
      return { url: customUrl, isCustomExpression: true };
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
}

export interface VNScene {
  id: string;
  title: string;
  backgroundId: string;
  backgroundFilter: BackgroundFilter;
  transition: SceneTransition;
  lines: VNDialogueLine[];
  choices: VNChoice[]; // Displayed after the last line of the scene
  nextSceneId: string | null; // Used when choices is empty
  isEnding?: boolean;
  endingTitle?: string;
  musicUrl?: string;
}

export interface VNProject {
  id: string;
  title: string;
  subtitle: string;
  author: string;
  coverBackgroundId: string;
  coverVideoUrl?: string;
  startSceneId: string;
  characters: VNCharacter[];
  backgrounds: VNBackground[];
  scenes: VNScene[];
  updatedAt: string;
  publishedNovelId?: string;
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
