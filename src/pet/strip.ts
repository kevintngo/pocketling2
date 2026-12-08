import { MAX_LEVEL } from '../contract';
import type { Needs } from '../contract';

const lv = (h: string): [number, number, number] => {
  const n = parseInt(h.slice(1), 16);
  const q = (v: number) => Math.round(v / 17) * 17;
  return [q((n >> 16) & 255), q((n >> 8) & 255), q(n & 255)];
};

const C: Record<string, [number, number, number]> = {
  k: lv('#221d2a'), s: lv('#0e0c12'), w: lv('#ffffff'), d: lv('#3c3346'),
  b: lv('#6e66ee'), B: lv('#4433aa'), g: lv('#77cc44'), G: lv('#449933'),
  p: lv('#ff6677'), P: lv('#cc3355'), m: lv('#88eeaa'), M: lv('#44bb88'),
  u: lv('#aaddff'), U: lv('#6699dd'), c: lv('#fff4dd'), v: lv('#9977dd'), V: lv('#664499'),
  y: lv('#ffcc44'), Y: lv('#dd9922'), o: lv('#ff7755'), e: lv('#55dd99'),
};

const ICONS: Record<keyof Needs, string[]> = {
  food: [
    '.....kkk...',
    '....kgggk..',
    '...kgGkk...',
    '..kkkkkkk..',
    '.kbbbbbbbk.',
    'kbwwbbbbbBk',
    'kbwbbbbbbBk',
    'kbbbbbbbBBk',
    '.kbbbbbBBk.',
    '..kBBBBBk..',
    '...kkkkk...',
  ],
  joy: [
    '...........',
    '.kkk...kkk.',
    'kpppk.kpppk',
    'kpwwpkppppk',
    'kpwpppppPPk',
    'kppppppppPk',
    '.kpppppPPk.',
    '..kppppPk..',
    '...kppPk...',
    '....kPk....',
    '.....k.....',
  ],
  energy: [
    '...........',
    '...........',
    'kkkkkkkkkk.',
    'kmmkmmkddkk',
    'kmmkmmkddkk',
    'kMMkMMkddkk',
    'kMMkMMkddkk',
    'kkkkkkkkkk.',
    '...........',
    '...........',
    '...........',
  ],
  clean: [
    '.....kkkk..',
    '....kuuuuk.',
    '...kuwwuuUk',
    '...kuwuuuUk',
    '..kkkuuuUUk',
    '.kuuukUUUk.',
    'kuwwuukkk..',
    'kuwuuuUk...',
    'kuuuuuUk...',
    '.kuuUUk....',
    '..kkkk.....',
  ],
};

const DIGITS: string[][] = [
  ['.###.', '##.##', '##.##', '##.##', '##.##', '##.##', '.###.'],
  ['..##.', '.###.', '..##.', '..##.', '..##.', '..##.', '.####'],
  ['.###.', '##.##', '...##', '..##.', '.##..', '##...', '#####'],
  ['####.', '...##', '..##.', '...##', '...##', '##.##', '.###.'],
  ['...##', '..###', '.#.##', '##.##', '#####', '...##', '...##'],
  ['#####', '##...', '####.', '...##', '...##', '##.##', '.###.'],
  ['.###.', '##...', '####.', '##.##', '##.##', '##.##', '.###.'],
  ['#####', '...##', '..##.', '..##.', '.##..', '.##..', '.##..'],
  ['.###.', '##.##', '##.##', '.###.', '##.##', '##.##', '.###.'],
  ['.###.', '##.##', '##.##', '.####', '...##', '...##', '.###.'],
];

export const NEED_ORDER: (keyof Needs)[] = ['food', 'joy', 'energy', 'clean'];
export const LOW = 0.25;
const SEGS = 5;
const INSET_X = 12;
const INSET_Y = 3;

export interface StripState {
  needs: Needs;
  level: number;
  fraction: number;
  shownLevel: number;
  tick: number;
  blink: boolean;
}

export class Strip {
  readonly w: number;
  readonly h: number;
  readonly data: Uint8Array;
  private key = '';

  constructor(w: number, h: number, data: Uint8Array) {
    this.w = w; this.h = h; this.data = data;
  }

  render(s: StripState): boolean {
    const segs = NEED_ORDER.map((k) => segments(s.needs[k]));
    const low = NEED_ORDER.map((k) => s.needs[k] < LOW);
    const blinkOff = low.map((l) => l && s.blink);
    const key = `${segs.join()}|${blinkOff.join()}|${s.level}|${s.shownLevel}|${s.tick}|${Math.round(s.fraction * 40)}`;
    if (key === this.key) return false;
    this.key = key;
    const { w, h } = this;
    const ink = new Int8Array(w * h).fill(-1);
    const cols: [number, number, number][] = [];
    const put = (x: number, y: number, c: [number, number, number]) => {
      if (x < 0 || y < 0 || x >= w || y >= h) return;
      let i = cols.indexOf(c);
      if (i < 0) { cols.push(c); i = cols.length - 1; }
      ink[y * w + x] = i;
    };
    const sprite = (rows: string[], x: number, y: number, map: Record<string, [number, number, number]> = C, clip?: [number, number]) => {
      rows.forEach((row, j) => {
        if (clip && (y + j < clip[0] || y + j > clip[1])) return;
        for (let i = 0; i < row.length; i++) {
          const ch = row[i];
          if (ch !== '.') put(x + i, y + j, map[ch] ?? C.k);
        }
      });
    };
    const box = (x0: number, y0: number, x1: number, y1: number, c: [number, number, number]) => {
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) put(x, y, c);
    };

    let x = INSET_X;
    NEED_ORDER.forEach((k, n) => {
      sprite(ICONS[k], x, INSET_Y + 1);
      const mx = x + 13, my = INSET_Y + 3;
      box(mx, my, mx + SEGS * 4, my + 7, C.k);
      for (let i = 0; i < SEGS; i++) {
        const on = i < segs[n] && !blinkOff[n];
        const fillC = !on ? C.d : segs[n] <= 1 || low[n] ? C.o : segs[n] <= 2 ? C.y : C.e;
        const hiC = !on ? C.d : segs[n] <= 1 || low[n] ? C.p : segs[n] <= 2 ? lv('#ffee88') : C.m;
        box(mx + 1 + i * 4, my + 1, mx + 3 + i * 4, my + 6, fillC);
        box(mx + 1 + i * 4, my + 1, mx + 3 + i * 4, my + 2, hiC);
      }
      x = mx + SEGS * 4 + 9;
    });

    const level = Math.max(1, Math.min(MAX_LEVEL, Math.round(s.level)));
    const shown = Math.max(1, Math.min(MAX_LEVEL, Math.round(s.shownLevel)));
    const digitsW = (n: number) => String(n).length * 6 - 1;
    const bw = Math.max(digitsW(level), digitsW(shown)) + 6;
    const bx1 = w - INSET_X - 2, bx0 = bx1 - bw, by0 = INSET_Y + 1, by1 = by0 + 11;
    const bump = s.tick >= 0 && s.tick < 4 ? -1 : 0;
    const flash = s.tick >= 6 && s.tick < 8;
    const face = flash ? C.w : C.v;
    box(bx0 + 1, by0 + bump, bx1 - 1, by1 + bump, C.k);
    box(bx0, by0 + 1 + bump, bx1, by1 - 1 + bump, C.k);
    box(bx0 + 1, by0 + 1 + bump, bx1 - 1, by1 - 1 + bump, face);
    box(bx0 + 1, by1 - 2 + bump, bx1 - 1, by1 - 1 + bump, flash ? C.w : C.V);
    const drawNum = (n: number, dy: number) => {
      const str = String(n);
      const nx = bx0 + 1 + Math.floor((bw - 1 - digitsW(n)) / 2);
      for (let i = 0; i < str.length; i++) {
        const rows = DIGITS[Number(str[i])];
        sprite(rows, nx + i * 6, by0 + 3 + bump + dy, { '#': flash ? C.V : C.c }, [by0 + 2 + bump, by1 - 2 + bump]);
      }
    };
    if (s.tick >= 0 && s.tick < 6 && shown !== level) {
      const k = Math.min(1, s.tick / 5);
      const off = Math.round(k * 9);
      drawNum(shown, -off);
      drawNum(level, 9 - off);
    } else drawNum(level, 0);

    const barW = 40, barX1 = bx0 - 4, barX0 = barX1 - barW, barY = INSET_Y + 4;
    box(barX0, barY, barX1, barY + 4, C.k);
    box(barX0 + 1, barY + 1, barX1 - 1, barY + 3, C.d);
    const frac = level >= MAX_LEVEL ? 1 : Math.max(0, Math.min(1, s.fraction));
    const fill = Math.round(frac * (barW - 1));
    if (fill > 0) {
      box(barX0 + 1, barY + 1, barX0 + fill, barY + 3, C.Y);
      box(barX0 + 1, barY + 1, barX0 + fill, barY + 1, C.y);
    }

    const d = this.data;
    d.fill(0);
    for (let y = h - 1; y >= 0; y--) for (let x2 = w - 1; x2 >= 0; x2--) {
      const i = ink[y * w + x2];
      if (i >= 0) continue;
      if (x2 > 0 && y > 0 && ink[(y - 1) * w + x2 - 1] >= 0) {
        const o = (y * w + x2) * 4;
        d[o] = C.s[0]; d[o + 1] = C.s[1]; d[o + 2] = C.s[2]; d[o + 3] = 255;
      }
    }
    for (let p = 0; p < w * h; p++) {
      const i = ink[p];
      if (i < 0) continue;
      const c = cols[i], o = p * 4;
      d[o] = c[0]; d[o + 1] = c[1]; d[o + 2] = c[2]; d[o + 3] = 255;
    }
    return true;
  }
}

function segments(v: number): number {
  if (!(v > 0.01)) return 0;
  return Math.max(1, Math.min(SEGS, Math.ceil(v * SEGS - 0.15)));
}
