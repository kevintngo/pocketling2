export type Mood = 'happy' | 'content' | 'hungry' | 'tired' | 'neglected' | 'asleep';

const RATES = {
  awake: { food: -0.21, joy: -0.17, energy: -0.155, clean: -0.075 },
  asleep: { food: -0.08, joy: -0.04, energy: +0.5, clean: -0.03 },
  miseryFactor: 1.6,
};

export const THRESH = {
  hungry: 0.3,
  tired: 0.25,
  neglected: 0.18,
  happy: 0.62,
  full: 0.85,
  exhausted: 0.15,
  grubby: 0.4,
  stinky: 0.22,
};

export const GAINS = {
  feed: { food: +0.3, joy: +0.04 },
  play: { joy: +0.24, energy: -0.07, food: -0.03, clean: -0.05 },
  pet: { joy: +0.06 },
  treat: { food: +0.08, joy: +0.08 },
  wash: { joy: +0.05 },
  bubbles: { joy: +0.18, energy: -0.05, food: -0.02 },
  dance: { joy: +0.14, energy: -0.05, food: -0.02 },
  trick: { joy: +0.16, energy: -0.06, food: -0.02, clean: -0.02 },
};

export const GREET_AFTER_H = 0.33;
export const MAX_AWAY_H = 48;

const KEY = 'pocketling2.pet.v1';

type Need = 'food' | 'joy' | 'energy' | 'clean';

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const num = (v: unknown, or: number) => (typeof v === 'number' && Number.isFinite(v) ? clamp01(v) : or);

export class Care {
  food = 0.75;
  joy = 0.7;
  energy = 0.85;
  clean = 0.9;
  lights = true;
  hatched = false;
  awayHours = 0;
  fresh = true;

  advance(hours: number) {
    if (!Number.isFinite(hours) || hours <= 0) return;
    hours = Math.min(hours, MAX_AWAY_H);
    while (hours > 0) {
      const h = Math.min(hours, 0.05);
      hours -= h;
      const r = this.lights ? RATES.awake : RATES.asleep;
      const misery = this.lights && (this.food < 0.12 || this.energy < 0.08) ? RATES.miseryFactor : 1;
      this.food = clamp01(this.food + r.food * h);
      this.joy = clamp01(this.joy + r.joy * h * misery);
      this.energy = clamp01(this.energy + r.energy * h);
      this.clean = clamp01(this.clean + r.clean * h);
    }
  }

  mood(): Mood {
    if (!this.lights) return 'asleep';
    if (this.joy < THRESH.neglected) return 'neglected';
    if (this.food < THRESH.hungry) return 'hungry';
    if (this.energy < THRESH.tired) return 'tired';
    if (this.joy > THRESH.happy) return 'happy';
    return 'content';
  }

  dirt(): number { return clamp01((THRESH.grubby - this.clean) / (THRESH.grubby - 0.04)); }
  stinky(): boolean { return this.clean < THRESH.stinky; }

  add(d: Partial<Record<Need, number>>) {
    this.food = clamp01(this.food + (d.food ?? 0));
    this.joy = clamp01(this.joy + (d.joy ?? 0));
    this.energy = clamp01(this.energy + (d.energy ?? 0));
    this.clean = clamp01(this.clean + (d.clean ?? 0));
  }

  set(d: Partial<Record<Need, number>>) {
    this.food = num(d.food, this.food);
    this.joy = num(d.joy, this.joy);
    this.energy = num(d.energy, this.energy);
    this.clean = num(d.clean, this.clean);
  }

  load() {
    const now = Date.now();
    let s: Record<string, unknown> | null = null;
    try { s = JSON.parse(localStorage.getItem(KEY) ?? 'null'); } catch { s = null; }
    if (!s || typeof s !== 'object' || typeof s.t !== 'number' || !Number.isFinite(s.t)) { this.fresh = true; return; }
    this.fresh = false;
    this.food = num(s.food, this.food);
    this.joy = num(s.joy, this.joy);
    this.energy = num(s.energy, this.energy);
    this.clean = num(s.clean, this.clean);
    this.lights = s.lights !== false;
    this.hatched = s.hatched === true;
    this.awayHours = Math.min(MAX_AWAY_H, Math.max(0, (now - s.t) / 3.6e6));
    if (this.hatched) this.advance(this.awayHours);
  }

  save() {
    const s = { food: this.food, joy: this.joy, energy: this.energy, clean: this.clean, lights: this.lights, t: Date.now(), hatched: this.hatched };
    try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { return; }
  }
}
