import type { Texture, WebGLRenderer } from 'three';

export const ACTION_KEYS = ['feed', 'treat', 'wash', 'sleep', 'play', 'bubbles', 'dance', 'trick'] as const;
export const MENU_KEYS = ['monster', 'scene', 'charms', 'photo'] as const;
export const KEYS = [...ACTION_KEYS, ...MENU_KEYS] as const;
export type ActionKey = (typeof ACTION_KEYS)[number];
export type MenuKey = (typeof MENU_KEYS)[number];
export type KeyId = (typeof KEYS)[number];

export const KEY_CLUSTERS = 3;

export const LANGS = ['en', 'es', 'fr', 'de', 'pt', 'ja', 'ko', 'zh'] as const;
export type LangId = (typeof LANGS)[number];

export const SPECIES = ['tumblenub', 'puddlop', 'sprig', 'fuzzle', 'cragling', 'shroomp', 'unibean', 'nimbo'] as const;
export type SpeciesId = (typeof SPECIES)[number];

export const PATTERNS = ['plain', 'belly', 'spots', 'stripes'] as const;
export type PatternId = (typeof PATTERNS)[number];

export const EYES = ['round', 'sparkle', 'sleepy', 'dot'] as const;
export type EyesId = (typeof EYES)[number];

export interface Look {
  species: SpeciesId;
  body: string;
  accent: string;
  pattern: PatternId;
  eyes: EyesId;
}

export const SCENES = ['meadow', 'toadstools', 'cove', 'cavern', 'canyon', 'playroom'] as const;
export type SceneId = (typeof SCENES)[number];

export const CHARMS = [
  'strawberry', 'heart', 'mushroom', 'clover', 'gem', 'dice',
  'key', 'donut', 'rainbow', 'duck', 'shell', 'tumblenub',
] as const;
export type CharmId = (typeof CHARMS)[number];
export const CHARM_SLOTS = 3;
export type CharmSet = (CharmId | null)[];

export interface Settings {
  lang: LangId;
  look: Look;
  scene: SceneId;
  charms: CharmSet;
}

export const LCD_CELLS = { x: 320, y: 200 } as const;

export const FONT =
  "'Fredoka Variable', 'Hiragino Maru Gothic ProN', 'Hiragino Sans', 'Yu Gothic UI', 'Apple SD Gothic Neo', 'Malgun Gothic', 'PingFang SC', 'Microsoft YaHei', 'Noto Sans CJK SC', system-ui, sans-serif";

export type TouchPhase = 'down' | 'move' | 'up' | 'cancel';

export const PET_EVENTS = [
  'hatch', 'feed', 'treat', 'wash', 'sleep', 'wake', 'play', 'bubbles', 'dance', 'trick', 'pet', 'photo',
] as const;
export type PetEvent = (typeof PET_EVENTS)[number];

export interface Needs { food: number; joy: number; energy: number; clean: number }

export interface Progress { level: number; fraction: number }

export const MAX_LEVEL = 20;

export interface PetScreen {
  readonly texture: Texture;
  readonly cells: { readonly x: number; readonly y: number };
  readonly backlight: number;
  readonly needs: Needs;
  readonly firstFrame: Promise<void>;
  onEvent: ((event: PetEvent) => void) | null;
  update(dt: number): boolean;
  key(id: ActionKey, down: boolean): void;
  touch(phase: TouchPhase, u: number, v: number): void;
  motion(roll: number, pitch: number, spin: number): void;
  setLook(look: Look): void;
  setScene(scene: SceneId): void;
  setProgress(progress: Progress): void;
  celebrate(): void;
  photo(): Promise<Blob>;
  thumb(look: Look, px: number): Promise<Blob>;
  dispose(): void;
}

export type CreatePetScreen = (renderer: WebGLRenderer, init: { look: Look; scene: SceneId }) => PetScreen;

export interface Insets { top: number; right: number; bottom: number; left: number }

export interface Rect { left: number; top: number; right: number; bottom: number }

export type ToyFocus = 'toy' | 'charms';

export interface Toy {
  press(id: KeyId): void;
  setCharms(charms: CharmSet): void;
  setInsets(px: Insets): void;
  setFocus(focus: ToyFocus): void;
  charmThumb(id: CharmId, px: number): Promise<Blob>;
  bounds(): Rect;
  onMenuKey: ((id: MenuKey) => void) | null;
  onPress: ((id: KeyId) => void) | null;
  onHover: ((id: KeyId | null) => void) | null;
}
