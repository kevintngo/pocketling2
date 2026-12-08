import type { EyesId, PatternId, SceneId } from '../contract';
import { nextId } from './dom';

const INK = '#24232e';

export const ICON = {
  chevron: `<svg viewBox="0 0 12 8" width="12" height="8" fill="none" stroke="${INK}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M1.5 1.8 6 6.2l4.5-4.4"/></svg>`,
  check: `<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M3.2 8.4 6.6 11.6 12.8 4.6"/></svg>`,
  cross: `<svg viewBox="0 0 14 14" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round"><path d="M3.5 3.5l7 7M10.5 3.5l-7 7"/></svg>`,
  ring: `<svg viewBox="0 0 32 32" width="32" height="32" fill="none" stroke="${INK}" stroke-width="2" stroke-linecap="round"><path d="M16 5.5a10.5 10.5 0 1 1-9.6 6.2"/><path d="M16 9a7 7 0 1 1-6.4 4.1" stroke-width="1.4" opacity=".55"/></svg>`,
  lock: `<svg viewBox="0 0 14 16" width="12" height="14" fill="none" stroke="${INK}" stroke-width="1.9" stroke-linecap="round"><path d="M4.2 7.2V5.1a2.8 2.8 0 0 1 5.6 0v2.1"/><rect x="2" y="7.2" width="10" height="7.6" rx="1.4" fill="${INK}" stroke="none"/><circle cx="7" cy="10.6" r="1.1" fill="#f7eed8" stroke="none"/></svg>`,
  save: `<svg viewBox="0 0 20 20" width="20" height="20" fill="none" stroke="${INK}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10 3v9.5M6 8.8l4 4 4-4M3.5 13.5v3h13v-3"/></svg>`,
  share: `<svg viewBox="0 0 20 20" width="20" height="20" fill="none" stroke="${INK}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10 12.5V3M6.2 6.6 10 2.8l3.8 3.8M6.5 9.5H4v7.5h12V9.5h-2.5"/></svg>`,
};

const BODY_PATH = 'M9 33C7 18 19 7.5 32 7.5S57 18 55 33c-.8 6-8 8.5-23 8.5S9.8 39 9 33Z';

export function patternArt(pattern: PatternId, body: string, accent: string): string {
  const id = nextId('pc');
  let marks = '';
  if (pattern === 'belly') marks = `<ellipse cx="32" cy="34" rx="13.5" ry="9" fill="#fbf0d6" stroke="${INK}" stroke-width="1.3"/>`;
  else if (pattern === 'spots') {
    marks = [[18, 25, 3.4], [44, 17, 2.8], [48, 31, 3.6], [24, 36, 2.6], [36, 30, 2.2]]
      .map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${accent}" stroke="${INK}" stroke-width="1.1"/>`).join('');
  } else if (pattern === 'stripes') {
    marks = ['M10 22Q32 10 54 22', 'M8 31Q32 18 56 31', 'M9 40Q32 28 55 40']
      .map((d) => `<path d="${d}" fill="none" stroke="${accent}" stroke-width="4.2"/>`).join('');
  }
  return `<svg viewBox="0 0 64 48" width="64" height="48">
    <defs><clipPath id="${id}"><path d="${BODY_PATH}"/></clipPath></defs>
    <ellipse cx="21" cy="42.5" rx="6.5" ry="3.6" fill="${body}" stroke="${INK}" stroke-width="1.8"/>
    <ellipse cx="43" cy="42.5" rx="6.5" ry="3.6" fill="${body}" stroke="${INK}" stroke-width="1.8"/>
    <path d="${BODY_PATH}" fill="${body}"/>
    <g clip-path="url(#${id})">${marks}</g>
    <path d="${BODY_PATH}" fill="none" stroke="${INK}" stroke-width="2"/>
    <ellipse cx="26.5" cy="21" rx="2.1" ry="2.9" fill="${INK}"/>
    <ellipse cx="37.5" cy="21" rx="2.1" ry="2.9" fill="${INK}"/>
  </svg>`;
}

function eye(kind: EyesId, x: number, y: number): string {
  if (kind === 'round') return `<ellipse cx="${x}" cy="${y}" rx="4.2" ry="5.6" fill="${INK}"/><circle cx="${x - 1.4}" cy="${y - 2.2}" r="1.6" fill="#fff"/>`;
  if (kind === 'sparkle') {
    const sx = x - 1.2, sy = y - 1.8;
    return `<ellipse cx="${x}" cy="${y}" rx="4.6" ry="6" fill="${INK}"/>`
      + `<path d="M${sx} ${sy - 2.8}Q${sx + 0.5} ${sy - 0.5} ${sx + 2.8} ${sy}Q${sx + 0.5} ${sy + 0.5} ${sx} ${sy + 2.8}Q${sx - 0.5} ${sy + 0.5} ${sx - 2.8} ${sy}Q${sx - 0.5} ${sy - 0.5} ${sx} ${sy - 2.8}Z" fill="#fff"/>`
      + `<circle cx="${x + 1.8}" cy="${y + 2.6}" r="0.95" fill="#fff"/>`;
  }
  if (kind === 'sleepy') return `<path d="M${x - 4.6} ${y}A4.6 4.2 0 0 0 ${x + 4.6} ${y}Z" fill="${INK}"/><path d="M${x - 5.6} ${y - 0.4}Q${x} ${y + 0.9} ${x + 5.6} ${y - 0.4}" fill="none" stroke="${INK}" stroke-width="2" stroke-linecap="round"/>`;
  return `<circle cx="${x}" cy="${y}" r="2.5" fill="${INK}"/>`;
}

export function eyesArt(kind: EyesId, body: string): string {
  return `<svg viewBox="0 0 64 44" width="64" height="44">
    <path d="M4 44C4 19 17 5 32 5s28 14 28 39" fill="${body}" stroke="${INK}" stroke-width="2"/>
    <ellipse cx="14" cy="32" rx="4.6" ry="2.6" fill="#f39a9a" opacity=".85"/>
    <ellipse cx="50" cy="32" rx="4.6" ry="2.6" fill="#f39a9a" opacity=".85"/>
    ${eye(kind, 23.5, 24)}${eye(kind, 40.5, 24)}
    <path d="M29.5 33.5q2.5 1.6 5 0" fill="none" stroke="${INK}" stroke-width="1.6" stroke-linecap="round"/>
  </svg>`;
}

const S = `fill="none" stroke="${INK}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"`;

export const SCENE_ART: Record<SceneId, string> = {
  meadow: `<svg viewBox="0 0 120 60"><path ${S} d="M2 46Q30 26 58 40T118 34"/><path ${S} d="M2 56Q40 44 70 52T118 48"/><path ${S} d="M86 36V22"/><circle ${S} cx="86" cy="16" r="9"/><path ${S} d="M22 50l2-6 2 6M44 54l2-5 2 5"/></svg>`,
  toadstools: `<svg viewBox="0 0 120 60"><path ${S} d="M36 30Q36 12 56 12T76 30Z"/><path ${S} d="M50 30v18q6 3 12 0V30"/><circle cx="48" cy="21" r="2.6" fill="${INK}"/><circle cx="62" cy="18" r="2.2" fill="${INK}"/><path ${S} d="M84 40q0-9 9-9t9 9Z"/><path ${S} d="M90 40v10h6V40"/><path ${S} d="M8 54h104"/></svg>`,
  cove: `<svg viewBox="0 0 120 60"><path ${S} d="M2 30q8-6 16 0t16 0 16 0 16 0"/><path ${S} d="M2 40q8-6 16 0t16 0 16 0"/><path ${S} d="M48 56Q76 30 118 36"/><path ${S} d="M90 40l2 4M100 38l2 4"/></svg>`,
  cavern: `<svg viewBox="0 0 120 60"><path ${S} d="M4 56Q10 8 60 8t56 48"/><path ${S} d="M40 54l6-22 6 22M50 54l8-30 8 30M64 54l5-16 5 16"/></svg>`,
  canyon: `<svg viewBox="0 0 120 60"><path ${S} d="M2 54h20V30h14l4 8h10v16"/><path ${S} d="M70 54V22h16l2 10h14l2 22h12"/><circle ${S} cx="58" cy="14" r="6"/></svg>`,
  playroom: `<svg viewBox="0 0 120 60"><rect ${S} x="22" y="32" width="20" height="20"/><rect ${S} x="44" y="32" width="20" height="20"/><rect ${S} x="33" y="12" width="20" height="20"/><circle ${S} cx="88" cy="42" r="10"/><path ${S} d="M79 38q9 5 18 0"/><path ${S} d="M6 54h108"/></svg>`,
};
