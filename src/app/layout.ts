import type { Insets, Rect as ToyRect } from '../contract';

export interface Rect { l: number; t: number; r: number; b: number }

export const ZERO: Insets = { top: 0, right: 0, bottom: 0, left: 0 };

export function rectOf(e: Element): Rect | null {
  const r = e.getBoundingClientRect();
  if (!r.width || !r.height) return null;
  return { l: r.left, t: r.top, r: r.right, b: r.bottom };
}

export const fromToy = (r: ToyRect): Rect => ({ l: r.left, t: r.top, r: r.right, b: r.bottom });

export function safeArea(): Insets {
  const cs = getComputedStyle(document.documentElement);
  const v = (n: string) => parseFloat(cs.getPropertyValue(n)) || 0;
  return { top: v('--sat'), right: v('--sar'), bottom: v('--sab'), left: v('--sal') };
}

export const maxIns = (a: Insets, b: Partial<Insets>): Insets => ({
  top: Math.max(a.top, b.top ?? 0), right: Math.max(a.right, b.right ?? 0),
  bottom: Math.max(a.bottom, b.bottom ?? 0), left: Math.max(a.left, b.left ?? 0),
});

export const regionOf = (w: number, h: number, ins: Insets): Rect =>
  ({ l: ins.left, t: ins.top, r: w - ins.right, b: h - ins.bottom });

export const spread = (a: Rect, b: Rect, w: number, h: number): Rect => ({
  l: Math.max(0, Math.min(a.l, b.l)), t: Math.max(0, Math.min(a.t, b.t)),
  r: Math.min(w, Math.max(a.r, b.r)), b: Math.min(h, Math.max(a.b, b.b)),
});

export const hits = (a: Rect, b: Rect, pad = 6) => a.l < b.r + pad && b.l - pad < a.r && a.t < b.b + pad && b.t - pad < a.b;

export interface Candidate { ins: Insets; clear: boolean }

export function candidates(w: number, h: number, base: Insets, obstacles: Rect[]): Candidate[] {
  const b0 = maxIns(safeArea(), base);
  const inside = (ins: Insets) => obstacles.filter((o) => hits(regionOf(w, h, ins), o, 0));
  const obs = inside(b0);
  if (!obs.length) return [{ ins: b0, clear: true }];
  const strip = Math.max(...obs.map((o) => o.b)) + 8;
  const leftObs = obs.filter((o) => (o.l + o.r) / 2 < w / 2);
  const rightObs = obs.filter((o) => (o.l + o.r) / 2 >= w / 2);
  const leftCol = leftObs.length ? Math.max(...leftObs.map((o) => o.r)) + 8 : 0;
  const rightCol = rightObs.length ? w - Math.min(...rightObs.map((o) => o.l)) + 8 : 0;
  const side = Math.max(leftCol, rightCol);
  const list = [
    b0,
    maxIns(b0, { left: leftCol && side, right: rightCol && side }),
    maxIns(b0, { left: leftCol, right: rightCol }),
    maxIns(b0, { top: strip }),
  ];
  return list.map((ins) => ({ ins, clear: !inside(ins).length }));
}

export interface Spot { x: number; y: number; ok: boolean }

export function captionSpot(w: number, ins: Insets, toy: Rect, top: number, floor: number, cw: number, ch: number): Spot {
  const clampX = (x: number) => Math.max(ins.left + 10, Math.min(w - ins.right - 10 - cw, x));
  const cx = (toy.l + toy.r) / 2;
  if (floor - (toy.b + 8) >= ch) return { x: clampX(cx - cw / 2), y: toy.b + 8 + (floor - toy.b - 8 - ch) * 0.55, ok: true };
  const leftRoom = toy.l - 10 - (ins.left + 12);
  const low = Math.min(floor - ch, toy.t + (toy.b - toy.t) * 0.74 - ch / 2);
  if (low < top) return toy.t - 8 - top >= ch ? { x: clampX(cx - cw / 2), y: toy.t - 8 - ch, ok: true } : { x: clampX(cx - cw / 2), y: floor - ch, ok: false };
  if (leftRoom >= cw) return { x: ins.left + 12 + (leftRoom - cw) / 2, y: low, ok: true };
  const rightRoom = w - ins.right - 12 - (toy.r + 10);
  if (rightRoom >= cw) return { x: toy.r + 10 + (rightRoom - cw) / 2, y: low, ok: true };
  if (toy.t - 8 - top >= ch) return { x: clampX(cx - cw / 2), y: toy.t - 8 - ch, ok: true };
  return { x: clampX(cx - cw / 2), y: floor - ch, ok: false };
}
