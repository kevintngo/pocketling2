import type { Settings } from '../contract';
import { Binder, afterTransition, el, nextId, reducedMotion, type Lang } from './dom';
import type { Dict } from './i18n';

export type PanelKind = 'monster' | 'scene' | 'charms' | 'stats';

export interface PanelContent {
  readonly body: HTMLElement;
  readonly binder: Binder;
  title(d: Dict): string;
  focus(): void;
  reveal?(id: string): void;
  sync(s: Settings): void;
  progress?(): void;
  destroy(): void;
}

export type PanelBuilder = (kind: PanelKind, binder: Binder) => PanelContent;

export class PanelHost {
  readonly root: HTMLElement;
  private readonly title: HTMLHeadingElement;
  private readonly done: HTMLButtonElement;
  private readonly scroller: HTMLDivElement;
  private content: PanelContent | null = null;
  private kindNow: PanelKind | null = null;
  private returnTo: HTMLElement | null = null;
  private hideToken = 0;
  onChange: ((kind: PanelKind | null) => void) | null = null;

  constructor(texts: Binder, private readonly cur: () => Lang, private readonly build: PanelBuilder) {
    const titleId = nextId('panel-title');
    this.title = el('h2', 'panel-title', { id: titleId, tabindex: '-1' });
    this.done = el('button', 'btn panel-done', { type: 'button' });
    texts.text(this.done, (d) => d.ui.done);
    this.done.addEventListener('click', () => this.close());
    this.scroller = el('div', 'panel-body');
    this.root = el('section', 'panel', { role: 'dialog', 'aria-modal': 'false', 'aria-labelledby': titleId, hidden: true },
      el('header', 'panel-head', null, el('span', 'panel-tab', { 'aria-hidden': 'true' }), this.title, this.done),
      this.scroller);
    this.root.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !e.defaultPrevented) { e.preventDefault(); e.stopPropagation(); this.close(); }
    });
    texts.run((d) => { if (this.content) this.title.textContent = this.content.title(d); });
  }

  get kind() { return this.kindNow; }

  toggle(kind: PanelKind) {
    if (this.kindNow === kind) this.close();
    else this.open(kind);
  }

  open(kind: PanelKind, reveal?: string) {
    const show = (c: PanelContent) => { if (reveal && c.reveal) c.reveal(reveal); else c.focus(); };
    if (this.kindNow === kind && this.content) { show(this.content); return; }
    const active = document.activeElement as HTMLElement | null;
    if (!this.kindNow) this.returnTo = active && active !== document.body && !this.root.contains(active) ? active : null;
    this.content?.destroy();
    const binder = new Binder(this.cur);
    const content = this.build(kind, binder);
    this.content = content;
    this.kindNow = kind;
    this.root.dataset.kind = kind;
    this.title.textContent = content.title(this.cur().dict);
    this.scroller.replaceChildren(content.body);
    this.hideToken++;
    const wasHidden = this.root.hidden || !this.root.classList.contains('shown');
    this.root.hidden = false;
    this.scroller.scrollTop = 0;
    if (wasHidden) {
      this.root.classList.remove('shown');
      void this.root.offsetWidth;
      this.root.classList.add('shown');
    } else {
      content.body.classList.add('swap');
      requestAnimationFrame(() => content.body.classList.remove('swap'));
    }
    this.onChange?.(kind);
    requestAnimationFrame(() => { if (this.content === content) show(content); });
  }

  close() {
    if (!this.kindNow) return;
    const content = this.content;
    const panelHadFocus = this.root.contains(document.activeElement);
    this.kindNow = null;
    this.content = null;
    content?.destroy();
    this.root.classList.remove('shown');
    this.onChange?.(null);
    const back = this.returnTo;
    this.returnTo = null;
    if (panelHadFocus) {
      if (back && back.isConnected) back.focus({ preventScroll: true });
      else (document.activeElement as HTMLElement | null)?.blur();
    }
    const token = ++this.hideToken;
    afterTransition(this.root, reducedMotion() ? 160 : 260).then(() => {
      if (token !== this.hideToken) return;
      this.root.hidden = true;
      this.scroller.replaceChildren();
    });
  }

  applyLang() {
    this.content?.binder.apply();
    if (this.content) this.title.textContent = this.content.title(this.cur().dict);
  }

  sync(s: Settings) { this.content?.sync(s); }

  progress() { this.content?.progress?.(); }
}
