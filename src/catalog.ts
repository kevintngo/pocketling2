import type { CharmId, Look, SceneId, Settings, SpeciesId } from './contract';

export const BODY_COLOURS = [
  '#e05c46', '#f08a8a', '#f4a27c', '#e2b034', '#7c9a4a', '#35bdb6',
  '#5aa9e6', '#6c7a9e', '#b79ae8', '#7a5ad0', '#f6e3be', '#f4f1f6',
] as const;

export const ACCENT_COLOURS = [
  '#e2b034', '#f8e8be', '#ff6a55', '#f7a1c0', '#9ccb3c',
  '#8fe3c8', '#8ccbf2', '#c9b3f5', '#fffdf4', '#5b4a7a',
] as const;

export const DEFAULT_LOOKS: Record<SpeciesId, Look> = {
  tumblenub: { species: 'tumblenub', body: '#e05c46', accent: '#e2b034', pattern: 'belly', eyes: 'round' },
  puddlop: { species: 'puddlop', body: '#35bdb6', accent: '#8fe3c8', pattern: 'plain', eyes: 'round' },
  sprig: { species: 'sprig', body: '#7c9a4a', accent: '#9ccb3c', pattern: 'spots', eyes: 'round' },
  fuzzle: { species: 'fuzzle', body: '#b79ae8', accent: '#c9b3f5', pattern: 'plain', eyes: 'round' },
  cragling: { species: 'cragling', body: '#6c7a9e', accent: '#c9b3f5', pattern: 'plain', eyes: 'round' },
  shroomp: { species: 'shroomp', body: '#f6e3be', accent: '#ff6a55', pattern: 'spots', eyes: 'round' },
  unibean: { species: 'unibean', body: '#f4a27c', accent: '#e2b034', pattern: 'plain', eyes: 'round' },
  nimbo: { species: 'nimbo', body: '#f4f1f6', accent: '#8ccbf2', pattern: 'plain', eyes: 'round' },
};

export const DEFAULT_SETTINGS: Settings = {
  lang: 'en',
  look: DEFAULT_LOOKS.tumblenub,
  scene: 'meadow',
  charms: ['strawberry', null, null],
};

export type Unlock =
  | { level: number; kind: 'species'; id: SpeciesId }
  | { level: number; kind: 'scene'; id: SceneId }
  | { level: number; kind: 'charm'; id: CharmId };

export const UNLOCKS: Unlock[] = [
  { level: 2, kind: 'charm', id: 'donut' },
  { level: 3, kind: 'scene', id: 'toadstools' },
  { level: 4, kind: 'species', id: 'fuzzle' },
  { level: 5, kind: 'charm', id: 'duck' },
  { level: 6, kind: 'scene', id: 'cavern' },
  { level: 7, kind: 'species', id: 'shroomp' },
  { level: 8, kind: 'charm', id: 'gem' },
  { level: 9, kind: 'charm', id: 'rainbow' },
  { level: 10, kind: 'species', id: 'nimbo' },
  { level: 11, kind: 'scene', id: 'canyon' },
  { level: 12, kind: 'charm', id: 'clover' },
  { level: 13, kind: 'species', id: 'cragling' },
  { level: 14, kind: 'charm', id: 'dice' },
  { level: 15, kind: 'scene', id: 'playroom' },
  { level: 16, kind: 'charm', id: 'shell' },
  { level: 17, kind: 'species', id: 'unibean' },
  { level: 18, kind: 'charm', id: 'key' },
  { level: 19, kind: 'charm', id: 'tumblenub' },
];

export function unlockLevel(kind: Unlock['kind'], id: string): number {
  return UNLOCKS.find((u) => u.kind === kind && u.id === id)?.level ?? 1;
}
