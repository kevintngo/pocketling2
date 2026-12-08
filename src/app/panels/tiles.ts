import { Binder, el, nextId, reducedMotion, svg } from '../dom';
import { fmt, type Dict } from '../i18n';
import { ICON } from '../ink';
import { unlockLevel } from '../../catalog';

export interface Tile {
  el: HTMLButtonElement;
  pic: HTMLSpanElement;
  name: HTMLSpanElement;
  setState(open: boolean, fresh: boolean): void;
  readonly locked: boolean;
}

export function makeTile(cls: string, binder: Binder, name: (d: Dict) => string, unlockAt: number): Tile {
  const pic = el('span', 'tile-pic');
  const nameEl = el('span', 'tile-name');
  binder.text(nameEl, name);
  const lockText = el('span');
  binder.text(lockText, (d) => fmt(d.level.n, { n: unlockAt }));
  const lock = el('span', 'tile-lock', { 'aria-hidden': 'true' }, svg(ICON.lock, 'ink lock-ico'), lockText);
  const fresh = el('span', 'tile-new', { 'aria-hidden': 'true' });
  binder.text(fresh, (d) => d.level.new);
  const descId = nextId('desc');
  const desc = el('span', 'sr-only', { id: descId });
  const check = el('span', 'tile-check', { 'aria-hidden': 'true' }, svg(ICON.check, 'tick'));
  const b = el('button', `tile ${cls}`, null, pic, nameEl, lock, fresh, check, desc);
  let locked = false;
  let isNew = false;
  binder.run((d) => { desc.textContent = locked ? fmt(d.level.locked, { n: unlockAt }) : isNew ? d.level.new : ''; });
  const t: Tile = {
    el: b, pic, name: nameEl,
    get locked() { return locked; },
    setState(open, nw) {
      locked = !open;
      isNew = open && nw;
      b.classList.toggle('locked', locked);
      b.classList.toggle('is-new', isNew);
      lock.hidden = !locked;
      fresh.hidden = !isNew;
      if (locked) b.setAttribute('aria-disabled', 'true'); else b.removeAttribute('aria-disabled');
      if (locked || isNew) b.setAttribute('aria-describedby', descId); else b.removeAttribute('aria-describedby');
      binder.apply();
    },
  };
  return t;
}

export function nudge(e: HTMLElement) {
  if (reducedMotion()) return;
  e.classList.remove('nudge');
  void e.offsetWidth;
  e.classList.add('nudge');
}

export function section(binder: Binder, title: (d: Dict) => string, ...kids: Node[]) {
  const id = nextId('sec');
  const txt = el('span', 'sec-text');
  binder.text(txt, title);
  const h = el('h3', 'sec-title', { id }, txt);
  return { id, h, el: el('section', 'sec', { 'aria-labelledby': id }, h, ...kids) };
}

export function quiet<S extends { h: HTMLElement; el: HTMLElement }>(sec: S): S {
  sec.h.classList.add('sr-only');
  sec.el.classList.add('sec-quiet');
  return sec;
}

export function byUnlock<T extends string>(kind: 'species' | 'scene' | 'charm', ids: readonly T[]): T[] {
  return ids.map((id, i) => ({ id, i, lv: unlockLevel(kind, id) })).sort((a, b) => a.lv - b.lv || a.i - b.i).map((x) => x.id);
}

export function loadImg(img: HTMLImageElement, url: string) {
  img.decoding = 'async';
  img.draggable = false;
  img.alt = '';
  img.src = url;
}
