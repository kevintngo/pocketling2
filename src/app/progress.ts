import {
  CHARMS, MAX_LEVEL, PET_EVENTS, SCENES, SPECIES,
  type CharmId, type PetEvent, type SceneId, type SpeciesId,
} from '../contract';
import { UNLOCKS, unlockLevel, type Unlock } from '../catalog';

export const PROGRESS_KEY = 'pocketling2.progress.v1';

export const STAMPS = [
  'firstMeal', 'firstBath', 'firstNight', 'ballGames', 'happyFeet', 'showOff', 'fullHouse', 'photoAlbum',
  'bestFriends', 'threeDays', 'oneWeek', 'collector', 'explorer', 'wholeFamily', 'level10', 'level20',
] as const;
export type StampId = (typeof STAMPS)[number];

export type UnlockKind = Unlock['kind'];

const CARE_KEYS: readonly PetEvent[] = ['feed', 'treat', 'wash', 'sleep', 'play', 'bubbles', 'dance', 'trick'];

const per = (v: number, over: Partial<Record<PetEvent, number>> = {}) =>
  Object.fromEntries(PET_EVENTS.map((e) => [e, over[e] ?? v])) as Record<PetEvent, number>;

export const TUNING = {
  base: per(11, { hatch: 30, treat: 8, sleep: 2, wake: 22, pet: 4, photo: 10 }),
  spend: per(0.6, { pet: 0.2, photo: 0.7, sleep: 0.6 }),
  refillMin: per(5, { pet: 5, photo: 15, sleep: 20 }),
  discovery: 6,
  dailyBase: 20,
  dailyPerRun: 8,
  dailyRunCap: 6,
  sleepFullMin: 30,
  cost: [40, 60, 75, 90, 100, 100, 100, 100, 100, 100, 105, 105, 110, 110, 115, 115, 120, 120, 125],
};

export const LEVEL_AT: number[] = (() => {
  const at = [0, 0];
  for (let l = 1; l < MAX_LEVEL; l++) at.push(at[l] + TUNING.cost[l - 1]);
  return at;
})();

export interface ProgressData {
  v: 1;
  points: number;
  fresh: Record<PetEvent, number>;
  freshAt: number;
  counts: Record<PetEvent, number>;
  hatched: string | null;
  lastVisit: string | null;
  run: number;
  bestRun: number;
  stamps: Partial<Record<StampId, string>>;
  tried: { species: SpeciesId[]; scene: SceneId[]; charm: CharmId[] };
  seen: Record<UnlockKind, number>;
  today: { date: string; keys: PetEvent[] };
  sleptAt: number | null;
  longSleeps: number;
}

export interface ProgressChange {
  gained: number;
  levels: number[];
  stamps: StampId[];
  event: PetEvent | 'visit' | 'choice' | 'seen' | null;
}

export interface StorageLike {
  getItem(k: string): string | null;
  setItem(k: string, v: string): void;
}

export const dayKey = (t: number) => {
  const d = new Date(t);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

const dayNumber = (key: string) => {
  const [y, m, d] = key.split('-').map(Number);
  return Math.round(Date.UTC(y, m - 1, d) / 864e5);
};

const isDay = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);
const num = (v: unknown, lo: number, hi: number, or: number) =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : or;
const listOf = <T extends string>(all: readonly T[], v: unknown): T[] =>
  Array.isArray(v) ? [...new Set(v.filter((x): x is T => (all as readonly string[]).includes(x)))] : [];

function blank(now: number): ProgressData {
  return {
    v: 1, points: 0, fresh: per(1), freshAt: now, counts: per(0), hatched: null, lastVisit: null,
    run: 0, bestRun: 0, stamps: {}, tried: { species: [], scene: [], charm: [] },
    seen: { species: 1, scene: 1, charm: 1 }, today: { date: dayKey(now), keys: [] }, sleptAt: null, longSleeps: 0,
  };
}

export function cleanProgress(raw: unknown, now: number): ProgressData {
  const d = blank(now);
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return d;
  const o = raw as Record<string, unknown>;
  d.points = num(o.points, 0, 1e7, 0);
  const fresh = (o.fresh ?? {}) as Record<string, unknown>;
  const counts = (o.counts ?? {}) as Record<string, unknown>;
  for (const e of PET_EVENTS) {
    d.fresh[e] = num(fresh[e], 0, 1, 1);
    d.counts[e] = Math.floor(num(counts[e], 0, 1e9, 0));
  }
  d.freshAt = num(o.freshAt, 0, now, now);
  d.hatched = isDay(o.hatched) ? o.hatched : null;
  d.lastVisit = isDay(o.lastVisit) ? o.lastVisit : null;
  d.run = Math.floor(num(o.run, 0, 1e5, 0));
  d.bestRun = Math.max(d.run, Math.floor(num(o.bestRun, 0, 1e5, 0)));
  const stamps = (o.stamps ?? {}) as Record<string, unknown>;
  for (const s of STAMPS) if (isDay(stamps[s])) d.stamps[s] = stamps[s] as string;
  const tried = (o.tried ?? {}) as Record<string, unknown>;
  d.tried = { species: listOf(SPECIES, tried.species), scene: listOf(SCENES, tried.scene), charm: listOf(CHARMS, tried.charm) };
  const seen = (o.seen ?? {}) as Record<string, unknown>;
  d.seen = {
    species: Math.floor(num(seen.species, 1, MAX_LEVEL, 1)),
    scene: Math.floor(num(seen.scene, 1, MAX_LEVEL, 1)),
    charm: Math.floor(num(seen.charm, 1, MAX_LEVEL, 1)),
  };
  const today = (o.today ?? {}) as Record<string, unknown>;
  if (isDay(today.date)) d.today = { date: today.date, keys: listOf(PET_EVENTS, today.keys) };
  d.sleptAt = typeof o.sleptAt === 'number' && Number.isFinite(o.sleptAt) && o.sleptAt <= now ? o.sleptAt : null;
  d.longSleeps = Math.floor(num(o.longSleeps, 0, 1e9, 0));
  return d;
}

export function levelFor(points: number): number {
  let l = 1;
  while (l < MAX_LEVEL && points >= LEVEL_AT[l + 1]) l++;
  return l;
}

export function nextUnlock(level: number): Unlock | null {
  return UNLOCKS.find((u) => u.level === level + 1) ?? null;
}

export function unlockAt(level: number): Unlock | null {
  return UNLOCKS.find((u) => u.level === level) ?? null;
}

export interface ProgressOptions {
  now?: () => number;
  storage?: StorageLike | null;
}

export class ProgressTracker {
  private d: ProgressData;
  private readonly now: () => number;
  private storage: StorageLike | null;
  private readonly listeners = new Set<(c: ProgressChange) => void>();

  constructor(opts: ProgressOptions = {}) {
    this.now = opts.now ?? (() => Date.now());
    this.storage = opts.storage === undefined ? (globalThis.localStorage ?? null) : opts.storage;
    let raw: unknown = null;
    try { raw = JSON.parse(this.storage?.getItem(PROGRESS_KEY) ?? 'null'); } catch { raw = null; }
    this.d = cleanProgress(raw, this.now());
    this.checkStamps();
    this.save();
  }

  get data(): Readonly<ProgressData> { return this.d; }
  get points() { return this.d.points; }
  get level() { return levelFor(this.d.points); }

  get fraction() {
    const l = this.level;
    if (l >= MAX_LEVEL) return 1;
    return Math.min(1, Math.max(0, (this.d.points - LEVEL_AT[l]) / (LEVEL_AT[l + 1] - LEVEL_AT[l])));
  }

  get toNext() {
    const l = this.level;
    return l >= MAX_LEVEL ? { have: 0, need: 0 } : { have: Math.floor(this.d.points - LEVEL_AT[l]), need: LEVEL_AT[l + 1] - LEVEL_AT[l] };
  }

  get day() {
    if (!this.d.hatched) return 0;
    return dayNumber(dayKey(this.now())) - dayNumber(this.d.hatched) + 1;
  }

  isOpen(kind: UnlockKind, id: string) { return unlockLevel(kind, id) <= this.level; }

  isNew(kind: UnlockKind, id: string) {
    const at = unlockLevel(kind, id);
    return at > this.d.seen[kind] && at <= this.level;
  }

  subscribe(fn: (c: ProgressChange) => void) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  visit(): ProgressChange {
    return this.commit(this.roll(this.now()), 'visit');
  }

  event(e: PetEvent): ProgressChange {
    const now = this.now();
    const d = this.d;
    let gained = this.roll(now);
    this.refill(now);
    d.counts[e]++;
    const T = TUNING;
    if (e === 'hatch') {
      if (!d.hatched) { d.hatched = dayKey(now); gained += T.base.hatch; }
    } else if (e === 'wake') {
      const mins = d.sleptAt === null ? 0 : (now - d.sleptAt) / 6e4;
      gained += T.base.wake * Math.min(1, mins / T.sleepFullMin);
      if (mins >= T.sleepFullMin) d.longSleeps++;
      d.sleptAt = null;
    } else {
      if (e === 'sleep') d.sleptAt = now;
      gained += T.base[e] * d.fresh[e];
      d.fresh[e] = Math.max(0, d.fresh[e] - T.spend[e]);
      if (d.counts[e] === 1) gained += T.discovery;
    }
    if (!d.hatched) d.hatched = dayKey(now);
    if (CARE_KEYS.includes(e) && !d.today.keys.includes(e)) d.today.keys.push(e);
    return this.commit(gained, e);
  }

  noteChoice(kind: UnlockKind, id: string): ProgressChange {
    const t = this.d.tried;
    let changed = false;
    if (kind === 'species' && (SPECIES as readonly string[]).includes(id) && !t.species.includes(id as SpeciesId)) { t.species.push(id as SpeciesId); changed = true; }
    if (kind === 'scene' && (SCENES as readonly string[]).includes(id) && !t.scene.includes(id as SceneId)) { t.scene.push(id as SceneId); changed = true; }
    if (kind === 'charm' && (CHARMS as readonly string[]).includes(id) && !t.charm.includes(id as CharmId)) { t.charm.push(id as CharmId); changed = true; }
    return changed ? this.commit(0, 'choice') : { gained: 0, levels: [], stamps: [], event: 'choice' };
  }

  markSeen(kind: UnlockKind) {
    if (this.d.seen[kind] === this.level) return;
    this.d.seen[kind] = this.level;
    this.save();
  }

  devSetLevel(level: number) {
    const l = Math.max(1, Math.min(MAX_LEVEL, Math.floor(level)));
    const part = l < MAX_LEVEL ? Math.min(0.999, level - l) : 0;
    this.storage = null;
    this.d.points = LEVEL_AT[l] + (part > 0 ? Math.floor(part * (LEVEL_AT[l + 1] - LEVEL_AT[l])) : 0);
    this.d.seen = { species: l, scene: l, charm: l };
    this.checkStamps();
  }

  private roll(now: number): number {
    const d = this.d;
    const today = dayKey(now);
    if (d.today.date !== today) d.today = { date: today, keys: [] };
    if (d.lastVisit === today) return 0;
    const consecutive = d.lastVisit !== null && dayNumber(today) - dayNumber(d.lastVisit) === 1;
    d.run = consecutive ? d.run + 1 : 1;
    d.bestRun = Math.max(d.bestRun, d.run);
    d.lastVisit = today;
    return TUNING.dailyBase + TUNING.dailyPerRun * Math.min(d.run - 1, TUNING.dailyRunCap);
  }

  private refill(now: number) {
    const d = this.d;
    const mins = Math.max(0, (now - d.freshAt) / 6e4);
    for (const e of PET_EVENTS) d.fresh[e] = Math.min(1, d.fresh[e] + mins / TUNING.refillMin[e]);
    d.freshAt = now;
  }

  private commit(gained: number, event: ProgressChange['event']): ProgressChange {
    const before = this.level;
    this.d.points += Math.max(0, gained);
    const after = this.level;
    const levels: number[] = [];
    for (let l = before + 1; l <= after; l++) levels.push(l);
    const stamps = this.checkStamps();
    this.save();
    const change: ProgressChange = { gained, levels, stamps, event };
    if (gained > 0 || levels.length || stamps.length || event === 'choice' || event === 'seen') {
      for (const fn of [...this.listeners]) fn(change);
    }
    return change;
  }

  private checkStamps(): StampId[] {
    const d = this.d, c = d.counts, lvl = this.level;
    const rules: Record<StampId, boolean> = {
      firstMeal: c.feed >= 1,
      firstBath: c.wash >= 1,
      firstNight: d.longSleeps >= 1,
      ballGames: c.play >= 10,
      happyFeet: c.dance >= 10,
      showOff: c.trick >= 10,
      fullHouse: CARE_KEYS.every((k) => d.today.keys.includes(k)),
      photoAlbum: c.photo >= 5,
      bestFriends: c.pet >= 100,
      threeDays: d.bestRun >= 3,
      oneWeek: this.day >= 7,
      collector: d.tried.charm.length >= CHARMS.length / 2,
      explorer: d.tried.scene.length >= SCENES.length,
      wholeFamily: d.tried.species.length >= SPECIES.length,
      level10: lvl >= 10,
      level20: lvl >= MAX_LEVEL,
    };
    const fresh: StampId[] = [];
    const today = dayKey(this.now());
    for (const s of STAMPS) if (rules[s] && !d.stamps[s]) { d.stamps[s] = today; fresh.push(s); }
    return fresh;
  }

  private save() {
    try { this.storage?.setItem(PROGRESS_KEY, JSON.stringify(this.d)); } catch { return; }
  }
}
