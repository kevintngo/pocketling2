import { ACTION_KEYS, type KeyId } from '../contract';
import { el, reducedMotion } from './dom';

const cluster = (id: KeyId) => {
  const i = (ACTION_KEYS as readonly string[]).indexOf(id);
  return i < 0 ? 'grape' : i < 4 ? 'coral' : 'mustard';
};

interface Quiet { id: KeyId; word: string; hint: string; lang: string }

export class Caption {
  readonly root: HTMLDivElement;
  readonly live: HTMLDivElement;
  private readonly chip: HTMLSpanElement;
  private readonly word: HTMLSpanElement;
  private readonly hint: HTMLSpanElement;
  private focused: Quiet | null = null;
  private hovered: Quiet | null = null;
  private lead: 'focus' | 'hover' = 'focus';
  private pressTimer = 0;
  private hideTimer = 0;
  private liveTimer = 0;

  constructor(private readonly place: (cw: number, ch: number) => { x: number; y: number }) {
    this.chip = el('span', 'caption-chip');
    this.word = el('span', 'caption-word');
    this.hint = el('span', 'caption-hint');
    this.root = el('div', 'caption', { 'aria-hidden': 'true', hidden: true }, this.chip, el('span', 'caption-text', null, this.word, this.hint));
    this.live = el('div', 'sr-only', { 'aria-live': 'polite', 'aria-atomic': 'true' });
  }

  get hovering() { return this.hovered?.id ?? null; }

  focusKey(id: KeyId, word: string, hint: string, lang: string) {
    this.focused = { id, word, hint, lang };
    this.lead = 'focus';
    this.quiet();
  }

  blurKey() {
    this.focused = null;
    this.quiet();
  }

  hoverKey(id: KeyId, word: string, lang: string) {
    this.hovered = { id, word, hint: '', lang };
    this.lead = 'hover';
    this.quiet();
  }

  unhover() {
    if (!this.hovered) return;
    this.hovered = null;
    this.quiet();
  }

  pressed(id: KeyId, word: string, lang: string) {
    clearTimeout(this.pressTimer);
    this.render({ id, word, hint: '', lang }, 'press');
    this.pressTimer = window.setTimeout(() => {
      this.pressTimer = 0;
      this.quiet();
    }, 1200);
    clearTimeout(this.liveTimer);
    this.live.textContent = '';
    this.live.lang = lang;
    this.liveTimer = window.setTimeout(() => { this.live.textContent = word; }, 60);
  }

  relayout() {
    if (this.root.hidden) return;
    const { x, y } = this.place(this.root.offsetWidth, this.root.offsetHeight);
    this.root.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
  }

  private quiet() {
    if (this.pressTimer) return;
    const q = this.lead === 'hover' ? this.hovered ?? this.focused : this.focused ?? this.hovered;
    if (q) this.render(q, 'quiet');
    else this.hide();
  }

  private render(q: Quiet, mode: 'quiet' | 'press') {
    clearTimeout(this.hideTimer);
    this.chip.dataset.cluster = cluster(q.id);
    this.word.textContent = q.word;
    this.word.lang = q.lang;
    this.hint.textContent = q.hint;
    this.hint.hidden = !q.hint;
    this.root.dataset.mode = mode;
    const fresh = this.root.hidden || !this.root.classList.contains('shown');
    this.root.hidden = false;
    this.relayout();
    if (fresh || mode === 'press') {
      this.root.classList.remove('shown');
      void this.root.offsetWidth;
    }
    this.root.classList.add('shown');
  }

  private hide() {
    this.root.classList.remove('shown');
    clearTimeout(this.hideTimer);
    this.hideTimer = window.setTimeout(() => { this.root.hidden = true; }, reducedMotion() ? 120 : 220);
  }
}
