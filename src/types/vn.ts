export type CharacterPosition = 'left' | 'center' | 'right';

export type CharacterExpression = 'normal' | 'senang' | 'terkejut' | 'serius' | 'sedih';

export type SpriteDisplayMode = 'cutout' | 'framed' | 'transparent';

export type SceneTransition = 'fade' | 'cut' | 'flash';

export type BackgroundFilter = 'none' | 'warm' | 'night' | 'rain' | 'sepia';

export type StageEffect = 'none' | 'shake' | 'dim';

export interface VNCharacter {
  id: string;
  name: string;
  role: string;
  color: string;
  imageUrl: string;
  spriteMode: SpriteDisplayMode;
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
}

export interface VNProject {
  id: string;
  title: string;
  subtitle: string;
  author: string;
  coverBackgroundId: string;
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
