import type { KeyId } from '../contract';

export interface Icon { line: string[]; solid?: string[]; size?: number }

export interface IconBox { x0: number; y0: number; x1: number; y1: number }

export const ICON_BOX = 100;
export const ICON_SPAN = 0.55;
export const ICON_STROKE = 0.053;

export function placeIcon(id: KeyId, box: IconBox, key: number) {
  const span = Math.max(box.x1 - box.x0, box.y1 - box.y0, 1);
  const k = ((ICON_SPAN * (ICONS[id].size ?? 1) - ICON_STROKE) * key) / span;
  return {
    k,
    x: key / 2 - ((box.x0 + box.x1) / 2) * k,
    y: key / 2 - ((box.y0 + box.y1) / 2) * k,
    line: (ICON_STROKE * key) / k,
  };
}

const circle = (cx: number, cy: number, r: number) => `M${cx - r} ${cy}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0Z`;

function star(cx: number, cy: number, ro: number, ri: number) {
  let d = '';
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5, r = i % 2 ? ri : ro;
    d += `${i ? 'L' : 'M'}${(cx + r * Math.cos(a)).toFixed(2)} ${(cy + r * Math.sin(a)).toFixed(2)}`;
  }
  return d + 'Z';
}

const sparkle = (cx: number, cy: number, r: number) => {
  const k = r * 0.2;
  return `M${cx} ${cy - r}Q${cx + k} ${cy - k} ${cx + r} ${cy}Q${cx + k} ${cy + k} ${cx} ${cy + r}Q${cx - k} ${cy + k} ${cx - r} ${cy}Q${cx - k} ${cy - k} ${cx} ${cy - r}Z`;
};

export const ICONS: Record<KeyId, Icon> = {
  feed: {
    line: [
      'M50 85C32 82 21 66 22 52C23 41 33 36 50 40C67 36 77 41 78 52C79 66 68 82 50 85Z',
      'M50 39C49 31 46 25 42 21',
      'M51 35C56 24 66 19 77 20C74 31 64 37 51 35Z',
    ],
    solid: [circle(39, 54, 3.4), circle(60, 54, 3.4), circle(50, 66, 3.4), circle(39, 70, 3), circle(61, 70, 3)],
  },
  treat: {
    line: [
      circle(50, 38, 23),
      'M50 38a5.5 5.5 0 0 1 11 0a11 11 0 0 1 -22 0a16.5 16.5 0 0 1 33 0',
      'M50 61L50 89',
    ],
  },
  wash: {
    line: [
      'M42 20C51 35 63 46 63 61A21 21 0 0 1 21 61C21 46 33 35 42 20Z',
    ],
    solid: [sparkle(74, 30, 13)],
  },
  sleep: {
    line: ['M56 16A35 35 0 1 0 84 66A28 28 0 0 1 56 16Z'],
  },
  play: {
    line: [
      circle(50, 52, 30),
      'M35 26C30 44 34 66 50 82',
      'M35 26C52 30 70 42 79 60',
    ],
  },
  bubbles: {
    line: [circle(40, 60, 21), circle(71, 34, 12), circle(76, 69, 7.5), 'M29 55A12 12 0 0 1 37 47'],
  },
  dance: {
    line: ['M36 71L36 27L72 19L72 63'],
    solid: [
      'M36 27L72 19L72 30L36 38Z',
      'M22 76a12 9 -20 1 0 24 -6a12 9 -20 1 0 -24 6Z',
      'M58 68a12 9 -20 1 0 24 -6a12 9 -20 1 0 -24 6Z',
    ],
  },
  trick: {
    line: [star(50, 54, 36, 18.5)],
  },
  monster: {
    line: [
      'M50 37C67 37 79 48 79 61C79 75 67 85 50 85C33 85 21 75 21 61C21 48 33 37 50 37Z',
      'M42.5 70.5Q50 74.5 57.5 70.5',
    ],
    solid: [
      'M31 43.5C30 39 30 34 31 30.4Q32 28.2 33.6 30C36.2 32.8 38.6 36 40 39.5Z',
      'M69 43.5C70 39 70 34 69 30.4Q68 28.2 66.4 30C63.8 32.8 61.4 36 60 39.5Z',
      'M35.5 59a4.5 6 0 1 0 9 0a4.5 6 0 1 0 -9 0Z',
      'M55.5 59a4.5 6 0 1 0 9 0a4.5 6 0 1 0 -9 0Z',
    ],
  },
  scene: {
    line: [
      'M26 20L74 20Q84 20 84 30L84 70Q84 80 74 80L26 80Q16 80 16 70L16 30Q16 20 26 20Z',
      'M17 70C26 54 40 50 52 62',
      'M38 77C50 56 68 52 83 64',
      circle(62, 39, 7),
    ],
  },
  charms: {
    line: [
      circle(50, 21, 9),
      'M50 30L50 40',
      'M50 86C38 78 22 66 22 53C22 44 28 39 35 39C42 39 47 43 50 49C53 43 58 39 65 39C72 39 78 44 78 53C78 66 62 78 50 86Z',
    ],
  },
  photo: {
    line: [
      'M26 33L36 33L40 25L60 25L64 33L74 33Q84 33 84 43L84 70Q84 80 74 80L26 80Q16 80 16 70L16 43Q16 33 26 33Z',
      circle(50, 56, 13),
    ],
    solid: [circle(73, 44, 3.4)],
  },
};
