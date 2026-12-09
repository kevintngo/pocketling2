import { MAX_LEVEL } from '../contract';
import { Binder, el, reducedMotion } from './dom';
import { fmt } from './i18n';
import type { ProgressTracker } from './progress';

export class LevelBadge {
  readonly root: HTMLButtonElement;
  private readonly num: HTMLSpanElement;
  private readonly fill: HTMLSpanElement;
  private flashTimer = 0;
  private held = false;
  private owed = false;

  constructor(private readonly texts: Binder, private readonly progress: ProgressTracker, onOpen: () => void) {
    const word = el('span', 'badge-word');
    texts.text(word, (d) => d.level.word);
    this.num = el('span', 'badge-num');
    this.fill = el('span', 'badge-fill');
    this.root = el('button', 'badge', { type: 'button', 'aria-haspopup': 'dialog', 'aria-expanded': 'false' },
      el('span', 'badge-row', null, word, this.num),
      el('span', 'badge-bar', { 'aria-hidden': 'true' }, this.fill));
    texts.attr(this.root, 'aria-label', (d) => {
      const l = this.progress.level;
      return l >= MAX_LEVEL ? fmt(d.level.badgeMax, { n: l })
        : fmt(d.level.badge, { n: l, next: l + 1, p: Math.floor(this.progress.fraction * 100) });
    });
    this.root.addEventListener('click', onOpen);
    this.update(false);
  }

  setExpanded(on: boolean) { this.root.setAttribute('aria-expanded', on ? 'true' : 'false'); }

  hold() { this.held = true; }

  release() {
    if (!this.held) return;
    this.held = false;
    const owed = this.owed;
    this.owed = false;
    this.update(owed);
  }

  update(gained: boolean) {
    this.num.textContent = String(this.progress.level);
    this.texts.apply();
    if (this.held) { this.owed ||= gained; return; }
    this.fill.style.transform = `scaleX(${this.progress.fraction.toFixed(4)})`;
    if (!gained || reducedMotion()) return;
    this.root.classList.remove('flash');
    void this.root.offsetWidth;
    this.root.classList.add('flash');
    clearTimeout(this.flashTimer);
    this.flashTimer = window.setTimeout(() => this.root.classList.remove('flash'), 700);
  }
}
