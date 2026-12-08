import type { StampId } from './progress';

const S = 'fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"';
const F = 'fill="currentColor"';

const MOTIF: Record<StampId, string> = {
  firstMeal: `<path ${S} d="M24 35c-6 0-9.5-5-9.5-9.5 0-4.6 4-7.5 9.5-7.5s9.5 2.9 9.5 7.5c0 4.5-3.5 9.5-9.5 9.5Z"/><path ${S} d="M24 18c-1.8-2.6-4.6-3.2-7-2.2M24 18c1.8-2.6 4.6-3.2 7-2.2M24 18v-4"/><circle ${F} cx="20" cy="24" r="1.1"/><circle ${F} cx="27" cy="23.5" r="1.1"/><circle ${F} cx="23.5" cy="29" r="1.1"/><circle ${F} cx="29" cy="29" r="1.1"/>`,
  firstBath: `<rect ${S} x="13" y="24" width="19" height="11" rx="3"/><path ${S} d="M16 28h8"/><circle ${S} cx="31" cy="17" r="3.4"/><circle ${S} cx="24" cy="15" r="2.2"/><circle ${S} cx="36" cy="25" r="1.8"/>`,
  firstNight: `<path ${S} d="M26 13.5a10.5 10.5 0 1 0 8.5 16.6A8.6 8.6 0 0 1 26 13.5Z"/><path ${S} d="M30 15h4.5L30 20h4.5"/>`,
  ballGames: `<circle ${S} cx="24" cy="24" r="10"/><path ${S} d="M15 20.5c6 2.5 12 2.5 18 0M15.5 28.5c5.5-2.5 11.5-2.5 17 0"/><path ${S} d="M24 14v20"/>`,
  happyFeet: `<ellipse ${S} cx="18.5" cy="28" rx="3.6" ry="5.4"/><circle ${F} cx="16" cy="20.4" r="1.2"/><circle ${F} cx="18.6" cy="19.6" r="1.2"/><circle ${F} cx="21.2" cy="20.4" r="1.2"/><ellipse ${S} cx="29.5" cy="23" rx="3.6" ry="5.4"/><circle ${F} cx="27" cy="15.4" r="1.2"/><circle ${F} cx="29.6" cy="14.6" r="1.2"/><circle ${F} cx="32.2" cy="15.4" r="1.2"/>`,
  showOff: `<path ${S} d="M14 32c4 0 6-2 7-6 1.5-6 4.5-10 9-10 3.2 0 5 2.4 5 5 0 3.6-3.4 6-7 6-4 0-6-3-5.5-6"/><path ${S} d="M30 33h5"/><path ${S} d="M33 30l3 3-3 3"/>`,
  fullHouse: `<rect ${S} x="14" y="14" width="9" height="9" rx="2.4"/><rect ${S} x="25" y="14" width="9" height="9" rx="2.4"/><rect ${S} x="14" y="25" width="9" height="9" rx="2.4"/><rect ${S} x="25" y="25" width="9" height="9" rx="2.4"/><circle ${F} cx="24" cy="24" r="1.2"/>`,
  photoAlbum: `<path ${S} d="M15 13.5h18v21H15Z"/><path ${S} d="M18 16.5h12v12H18Z"/><path ${S} d="M19.5 26l3.5-4 2.5 2.5 2-2 2.5 3.5"/>`,
  bestFriends: `<path ${S} d="M24 34.5S13.5 28 13.5 21.2c0-3.4 2.6-5.7 5.4-5.7 2.3 0 4 1.3 5.1 3.2 1.1-1.9 2.8-3.2 5.1-3.2 2.8 0 5.4 2.3 5.4 5.7C34.5 28 24 34.5 24 34.5Z"/>`,
  threeDays: `<rect ${S} x="13.5" y="15.5" width="21" height="18" rx="2"/><path ${S} d="M13.5 20.5h21M18.5 13v4.5M29.5 13v4.5"/><path ${S} d="M16.5 26.5l1.6 1.6 2.6-3M22.4 26.5l1.6 1.6 2.6-3M28.3 26.5l1.6 1.6 2.6-3"/>`,
  oneWeek: `<rect ${S} x="13.5" y="15.5" width="21" height="18" rx="2"/><path ${S} d="M13.5 20.5h21M18.5 13v4.5M29.5 13v4.5"/><path ${S} d="M20.5 24.5h7l-4 6.5"/>`,
  collector: `<circle ${S} cx="24" cy="15" r="3.6"/><path ${S} d="M21.5 18l-4 5M26.5 18l4 5"/><circle ${S} cx="16.5" cy="27" r="3.8"/><path ${S} d="M31 33.5s-4.8-3-4.8-6.2c0-1.6 1.2-2.6 2.4-2.6 1 0 1.8.6 2.4 1.5.6-.9 1.4-1.5 2.4-1.5 1.2 0 2.4 1 2.4 2.6 0 3.2-4.8 6.2-4.8 6.2Z"/>`,
  explorer: `<path ${S} d="M13 16l7-2.5 8 2.5 7-2.5v18.5l-7 2.5-8-2.5-7 2.5Z"/><path ${S} d="M20 13.5v18.5M28 16v18.5"/><path ${S} stroke-dasharray="1.4 2.6" d="M15.5 29c3-1 4.5-4 7-5s4.5 1 7-3"/><path ${S} d="M30.5 18.5l2.6 2.6M33.1 18.5l-2.6 2.6"/>`,
  wholeFamily: `<path ${S} d="M11.5 33c0-5.5 2.6-9 6-9s6 3.5 6 9Z"/><path ${S} d="M19.5 33c0-7 3.2-11.5 7.5-11.5s7.5 4.5 7.5 11.5Z"/><path ${S} d="M30 33c0-4.5 2-7 4.5-7s4.5 2.5 4.5 7Z"/><circle ${F} cx="16" cy="28.5" r="1"/><circle ${F} cx="19" cy="28.5" r="1"/><circle ${F} cx="25" cy="27" r="1.1"/><circle ${F} cx="29" cy="27" r="1.1"/><circle ${F} cx="33.4" cy="30" r=".9"/><circle ${F} cx="35.8" cy="30" r=".9"/>`,
  level10: `<circle ${S} cx="24" cy="21" r="8.5"/><path ${S} d="M19 28l-3 8 4-1.5 2 3.5 2-6.5M29 28l3 8-4-1.5-2 3.5-2-6.5"/><text x="24" y="24.6" text-anchor="middle" font-size="9.5" font-weight="700" ${F}>10</text>`,
  level20: `<path ${S} d="M16.5 14h15v5.5c0 5-3.4 8.5-7.5 8.5s-7.5-3.5-7.5-8.5Z"/><path ${S} d="M16.5 16.5h-3c0 3.5 1.6 5.5 3.6 6M31.5 16.5h3c0 3.5-1.6 5.5-3.6 6M24 28v4M19 35h10M20.5 32h7"/><text x="24" y="22.6" text-anchor="middle" font-size="7.5" font-weight="700" ${F}>20</text>`,
};

export function stampArt(id: StampId): string {
  return `<svg viewBox="0 0 48 48" width="48" height="48"><circle cx="24" cy="24" r="21.5" fill="none" stroke="currentColor" stroke-width="2.4"/><circle cx="24" cy="24" r="18.6" fill="none" stroke="currentColor" stroke-width="1" stroke-dasharray="1.6 2"/>${MOTIF[id]}</svg>`;
}
