import {
  CHARMS, CHARM_SLOTS, EYES, LANGS, PATTERNS, SCENES, SPECIES,
  type CharmId, type CharmSet, type LangId, type Look, type Settings,
} from '../contract';
import { DEFAULT_LOOKS, DEFAULT_SETTINGS } from '../catalog';

export const STORAGE_KEY = 'pocketling2.settings.v1';

export type SettingKey = keyof Settings;
export type IsOpen = (kind: 'species' | 'scene' | 'charm', id: string) => boolean;
const ALL_OPEN: IsOpen = () => true;
export type Listener = (settings: Settings, changed: ReadonlySet<SettingKey>) => void;

const KEYS_OF: SettingKey[] = ['lang', 'look', 'scene', 'charms'];

const isOneOf = <T extends string>(list: readonly T[], v: unknown): v is T =>
  typeof v === 'string' && (list as readonly string[]).includes(v);

const isHex = (v: unknown): v is string => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v);

export function detectLang(prefs: readonly string[] = navigator.languages ?? [navigator.language]): LangId {
  for (const tag of prefs) {
    if (typeof tag !== 'string') continue;
    const base = tag.toLowerCase().split(/[-_]/)[0];
    if (isOneOf(LANGS, base)) return base;
  }
  return 'en';
}

export function cleanLook(v: unknown): Look {
  const o = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;
  const species = isOneOf(SPECIES, o.species) ? o.species : DEFAULT_SETTINGS.look.species;
  const base = DEFAULT_LOOKS[species];
  return {
    species,
    body: isHex(o.body) ? o.body.toLowerCase() : base.body,
    accent: isHex(o.accent) ? o.accent.toLowerCase() : base.accent,
    pattern: isOneOf(PATTERNS, o.pattern) ? o.pattern : base.pattern,
    eyes: isOneOf(EYES, o.eyes) ? o.eyes : base.eyes,
  };
}

export function cleanCharms(v: unknown, open: IsOpen = ALL_OPEN): CharmSet {
  if (!Array.isArray(v)) return [...DEFAULT_SETTINGS.charms];
  const out: CharmSet = [];
  const seen = new Set<CharmId>();
  for (let i = 0; i < CHARM_SLOTS; i++) {
    const c = v[i];
    if (isOneOf(CHARMS, c) && !seen.has(c) && open('charm', c)) { seen.add(c); out.push(c); } else out.push(null);
  }
  return out;
}

export function cleanSettings(v: unknown, fallbackLang: LangId, open: IsOpen = ALL_OPEN): Settings {
  const o = (v && typeof v === 'object' && !Array.isArray(v) ? v : {}) as Record<string, unknown>;
  const look = cleanLook(o.look);
  const scene = isOneOf(SCENES, o.scene) ? o.scene : DEFAULT_SETTINGS.scene;
  return {
    lang: isOneOf(LANGS, o.lang) ? o.lang : fallbackLang,
    look: open('species', look.species) ? look : { ...DEFAULT_SETTINGS.look },
    scene: open('scene', scene) ? scene : DEFAULT_SETTINGS.scene,
    charms: 'charms' in o ? cleanCharms(o.charms, open) : [...DEFAULT_SETTINGS.charms],
  };
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

const copy = (s: Settings): Settings => ({ lang: s.lang, look: { ...s.look }, scene: s.scene, charms: [...s.charms] });

export class Store {
  private state: Settings;
  private readonly listeners = new Set<Listener>();

  constructor(private readonly open: IsOpen = ALL_OPEN) {
    this.state = cleanSettings(this.read(), detectLang(), open);
    this.write();
    addEventListener('storage', (e) => {
      if (e.key !== STORAGE_KEY || e.newValue === null) return;
      this.apply(cleanSettings(this.parse(e.newValue), this.state.lang, this.open), false);
    });
  }

  get(): Settings {
    return copy(this.state);
  }

  set(patch: Partial<Settings>) {
    const next = cleanSettings({ ...this.state, ...patch }, this.state.lang, this.open);
    this.apply(next, true);
  }

  subscribe(fn: Listener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private apply(next: Settings, persist: boolean) {
    const changed = new Set<SettingKey>();
    for (const k of KEYS_OF) if (!same(this.state[k], next[k])) changed.add(k);
    if (!changed.size) return;
    this.state = next;
    if (persist) this.write();
    const snapshot = this.get();
    for (const fn of [...this.listeners]) fn(snapshot, changed);
  }

  private parse(raw: string | null): unknown {
    if (!raw) return null;
    try { return JSON.parse(raw); } catch { return null; }
  }

  private read(): unknown {
    try { return this.parse(localStorage.getItem(STORAGE_KEY)); } catch { return null; }
  }

  private write() {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(this.state)); } catch { return; }
  }
}
