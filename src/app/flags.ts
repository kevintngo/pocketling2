import type { LangId } from '../contract';
import { el, nextId, svg } from './dom';

export type FlagId = 'us' | 'es' | 'fr' | 'de' | 'br' | 'jp' | 'kr' | 'cn';

export const LANG_FLAG: Record<LangId, FlagId> = {
  en: 'us',
  es: 'es',
  fr: 'fr',
  de: 'de',
  pt: 'br',
  ja: 'jp',
  ko: 'kr',
  zh: 'cn',
};

const r2 = (n: number) => +n.toFixed(2);
const BANDS = 'shape-rendering="crispEdges"';

function star(cx: number, cy: number, r: number, towards?: [number, number]) {
  const a0 = towards ? Math.atan2(towards[1] - cy, towards[0] - cx) : -Math.PI / 2;
  const pts: string[] = [];
  for (let i = 0; i < 10; i++) {
    const a = a0 + (i * Math.PI) / 5;
    const rr = i % 2 ? r * 0.382 : r;
    pts.push(`${r2(cx + rr * Math.cos(a))},${r2(cy + rr * Math.sin(a))}`);
  }
  return `<polygon points="${pts.join(' ')}"/>`;
}

function trigram(cx: number, cy: number, angle: number, lines: readonly boolean[]) {
  const len = 10, bar = 2, gap = 1, cut = 1.3;
  const total = 3 * bar + 2 * gap;
  const half = (len - cut) / 2;
  const rows = lines.map((solid, i) => {
    const y = r2(-total / 2 + i * (bar + gap));
    return solid
      ? `<rect x="${-len / 2}" y="${y}" width="${len}" height="${bar}"/>`
      : `<rect x="${-len / 2}" y="${y}" width="${r2(half)}" height="${bar}"/><rect x="${r2(cut / 2)}" y="${y}" width="${r2(half)}" height="${bar}"/>`;
  });
  return `<g transform="translate(${r2(cx)} ${r2(cy)}) rotate(${r2(angle)})">${rows.join('')}</g>`;
}

function korea() {
  const ux = 60 / Math.hypot(60, 40), uy = 40 / Math.hypot(60, 40);
  const ax = r2(30 - 10 * ux), ay = r2(20 - 10 * uy), bx = r2(30 + 10 * ux), by = r2(20 + 10 * uy);
  const d = 19, tilt = (Math.atan2(40, 60) * 180) / Math.PI;
  return `<rect width="60" height="40" fill="#fff"/>`
    + `<circle cx="30" cy="20" r="10" fill="#0047A0"/>`
    + `<path d="M${ax} ${ay}A10 10 0 0 1 ${bx} ${by}A5 5 0 0 0 30 20A5 5 0 0 1 ${ax} ${ay}Z" fill="#CD2E3A"/>`
    + `<g fill="#000">`
    + trigram(30 - d * ux, 20 - d * uy, tilt - 90, [true, true, true])
    + trigram(30 + d * ux, 20 - d * uy, 90 - tilt, [false, true, false])
    + trigram(30 - d * ux, 20 + d * uy, 90 - tilt, [true, false, true])
    + trigram(30 + d * ux, 20 + d * uy, tilt - 90, [false, false, false])
    + `</g>`;
}

function usa() {
  const band = 40 / 13, canton = 7 * band, width = 26, rows = [4, 3, 4, 3, 4];
  let red = '';
  for (let i = 0; i < 13; i += 2) red += `M0 ${r2(i * band)}h60v${r2(band)}H0Z`;
  const ex = width / 8, ey = canton / (rows.length + 1);
  const stars = rows.map((n, j) => Array.from({ length: n }, (_, i) => star(ex * ((n === 4 ? 1 : 2) + 2 * i), ey * (j + 1), 1.5)).join('')).join('');
  return `<rect width="60" height="40" fill="#fff"/><path d="${red}" fill="#B22234"/>`
    + `<rect width="${width}" height="${r2(canton)}" fill="#3C3B6E"/><g fill="#fff">${stars}</g>`;
}

const ART: Record<FlagId, (id: string) => string> = {
  us: () => usa(),
  es: () => `<g ${BANDS}><rect width="60" height="40" fill="#AA151B"/><rect y="10" width="60" height="20" fill="#F1BF00"/></g>`
    + `<path d="M16.3 13.1 16.8 11.4 18.3 12.4 20 10.9 21.7 12.4 23.2 11.4 23.7 13.1V14.3H16.3Z" fill="#B8862A" stroke="#6E4B14" stroke-width=".5" stroke-linejoin="round"/>`
    + `<rect x="15.5" y="14.5" width="4.5" height="4.5" fill="#AA151B"/>`
    + `<rect x="16.6" y="15.6" width="2.3" height="2.3" fill="#F1BF00"/>`
    + `<rect x="20" y="14.5" width="4.5" height="4.5" fill="#F4F1EA"/>`
    + `<circle cx="22.25" cy="16.75" r="1.05" fill="#7B2D8E"/>`
    + `<path d="M15.5 19H20V26.5A4.5 4.5 0 0 1 15.5 22Z" fill="#F1BF00"/>`
    + `<path d="M16.6 19h.8v5.8h-.8zM18.2 19h.8v6.9h-.8z" fill="#AA151B"/>`
    + `<path d="M20 19H24.5V22A4.5 4.5 0 0 1 20 26.5Z" fill="#AA151B"/>`
    + `<path d="M15.5 14.5H24.5V22A4.5 4.5 0 0 1 15.5 22Z" fill="none" stroke="#6E4B14" stroke-width=".7"/>`,
  fr: () => `<g ${BANDS}><rect width="20" height="40" fill="#0055A4"/><rect x="20" width="20" height="40" fill="#fff"/><rect x="40" width="20" height="40" fill="#EF4135"/></g>`,
  de: () => `<g ${BANDS}><rect width="60" height="13.34" fill="#000"/><rect y="13.33" width="60" height="13.34" fill="#DD0000"/><rect y="26.66" width="60" height="13.34" fill="#FFCE00"/></g>`,
  br: (id) => `<rect width="60" height="40" fill="#009C3B"/>`
    + `<path d="M5.1 20 30 4.86 54.9 20 30 35.14Z" fill="#FFDF00"/>`
    + `<circle cx="30" cy="20" r="10" fill="#002776"/>`
    + `<clipPath id="${id}"><circle cx="30" cy="20" r="10"/></clipPath>`
    + `<circle cx="24.29" cy="40" r="23.57" fill="none" stroke="#fff" stroke-width="2.2" clip-path="url(#${id})"/>`
    + `<g fill="#fff"><circle cx="30.6" cy="14.2" r=".7"/><circle cx="31.6" cy="23.6" r=".7"/><circle cx="31.3" cy="28.6" r=".75"/>`
    + `<circle cx="29.4" cy="26.2" r=".6"/><circle cx="33.6" cy="25.8" r=".6"/><circle cx="25.4" cy="25.2" r=".7"/><circle cx="36.4" cy="23.2" r=".55"/></g>`,
  jp: () => `<rect width="60" height="40" fill="#fff"/><circle cx="30" cy="20" r="12" fill="#BC002D"/>`,
  kr: () => korea(),
  cn: () => `<rect width="60" height="40" fill="#EE1C25"/><g fill="#FFDE00">`
    + star(10, 10, 6)
    + star(20, 4, 2, [10, 10]) + star(24, 8, 2, [10, 10]) + star(24, 14, 2, [10, 10]) + star(20, 18, 2, [10, 10])
    + `</g>`,
};

export function flagMarkup(id: FlagId) {
  return `<svg viewBox="0 0 60 40" width="24" height="16" preserveAspectRatio="none">${ART[id](nextId(`flag-${id}`))}</svg>`;
}

export function flag(lang: LangId, cls = '') {
  const id = LANG_FLAG[lang];
  return el('span', `flag${cls ? ` ${cls}` : ''}`, { 'aria-hidden': 'true', 'data-flag': id }, svg(flagMarkup(id), 'flag-art'));
}
