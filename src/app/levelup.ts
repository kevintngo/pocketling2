import { unlockLevel, type Unlock } from '../catalog';
import { afterTransition, el, reducedMotion, svg, type Lang } from './dom';
import { fmt } from './i18n';
import { ICON } from './ink';
import type { PanelKind } from './panel';
import { unlockAt } from './progress';
import { stampArt } from './stamps-art';
import type { Thumbs } from './thumbs';
import { unlockName, unlockPic } from './unlock-pic';

const PANEL_FOR: Record<Unlock['kind'], PanelKind> = { species: 'monster', scene: 'scene', charm: 'charms' };

export class LevelUpCards {
  readonly root: HTMLDivElement;
  readonly live: HTMLDivElement;
  private readonly queue: number[] = [];
  private current: number | null = null;
  private card: HTMLDivElement | null = null;
  private timer = 0;
  private held = false;
  private paused = false;
  onChange: (() => void) | null = null;

  constructor(private readonly cur: () => Lang, private readonly thumbs: Thumbs, private readonly open: (k: PanelKind, id?: string) => void) {
    this.root = el('div', 'lvcards');
    this.live = el('div', 'sr-only', { role: 'status', 'aria-live': 'polite', 'aria-atomic': 'true' });
  }

  push(level: number) {
    this.queue.push(level);
    if (this.current === null) this.next();
  }

  get shown(): HTMLDivElement | null { return this.card; }

  pause(on: boolean) {
    if (this.paused === on) return;
    this.paused = on;
    if (on) this.dismiss();
    else if (this.current === null) this.next();
  }

  applyLang() {
    if (this.current !== null && this.card) this.paint(this.card, this.current);
  }

  private next() {
    const level = this.paused ? undefined : this.queue.shift();
    if (level === undefined) { this.current = null; this.onChange?.(); return; }
    this.current = level;
    const card = this.build(level);
    this.card = card;
    this.root.append(card);
    this.onChange?.();
    void card.offsetWidth;
    card.classList.add('shown');
    const { dict: d } = this.cur();
    const u = unlockAt(level);
    this.live.textContent = '';
    window.setTimeout(() => {
      this.live.textContent = `${fmt(d.level.up, { n: level })} ${u ? fmt(d.level.unlocked, { name: unlockName(u, d) }) : d.level.top}`;
    }, 80);
    this.arm();
  }

  private arm() {
    clearTimeout(this.timer);
    this.timer = window.setTimeout(() => { if (!this.held) this.dismiss(); else this.arm(); }, this.queue.length ? 3200 : 5600);
  }

  private dismiss() {
    const card = this.card;
    if (!card) return;
    clearTimeout(this.timer);
    const hadFocus = card.contains(document.activeElement);
    this.card = null;
    card.classList.remove('shown');
    if (hadFocus) (document.activeElement as HTMLElement).blur();
    this.onChange?.();
    afterTransition(card, reducedMotion() ? 160 : 300).then(() => {
      card.remove();
      this.held = false;
      this.next();
    });
  }

  private build(level: number) {
    const main = el('button', 'lvcard-main', { type: 'button' });
    const close = el('button', 'lvcard-close', { type: 'button' }, svg(ICON.cross, 'x'));
    const card = el('div', 'lvcard', { role: 'group' }, main, close);
    const u = unlockAt(level);
    main.addEventListener('click', () => {
      if (u) this.open(PANEL_FOR[u.kind], u.id); else this.open('stats');
      this.dismiss();
    });
    close.addEventListener('click', () => this.dismiss());
    card.addEventListener('pointerenter', () => { this.held = true; });
    card.addEventListener('pointerleave', () => { this.held = false; });
    card.addEventListener('focusin', () => { this.held = true; });
    card.addEventListener('focusout', () => { this.held = false; });
    this.paint(card, level);
    return card;
  }

  private paint(card: HTMLDivElement, level: number) {
    const { dict: d } = this.cur();
    const u = unlockAt(level);
    const main = card.querySelector('.lvcard-main') as HTMLButtonElement;
    const close = card.querySelector('.lvcard-close') as HTMLButtonElement;
    const pic = main.querySelector('.unlock-pic, .lv-trophy');
    const head = el('span', 'lvcard-head', null, fmt(d.level.up, { n: level }));
    const text = el('span', 'lvcard-text', null, u ? fmt(d.level.unlocked, { name: unlockName(u, d) }) : d.level.top);
    const show = el('span', 'lvcard-show', null, d.level.show);
    const newPic = pic ?? (u && unlockLevel(u.kind, u.id) === level ? unlockPic(u, this.thumbs, 64) : svg(stampArt('level20'), 'lv-trophy'));
    main.replaceChildren(newPic, el('span', 'lvcard-words', null, head, text, show));
    close.setAttribute('aria-label', d.level.close);
  }
}
