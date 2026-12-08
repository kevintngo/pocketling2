import { LANGS, type LangId } from '../contract';
import { LANG_NAMES, LANG_SEARCH, LANG_TAGS, fmt } from './i18n';
import { Binder, afterTransition, el, nextId, reducedMotion, svg } from './dom';
import { ICON } from './ink';
import { flag } from './flags';

const fold = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

export class LangSelect {
  readonly root: HTMLDivElement;
  private readonly button: HTMLButtonElement;
  private readonly name: HTMLSpanElement;
  private readonly flagSlot: HTMLSpanElement;
  private readonly pop: HTMLDivElement;
  private readonly list: HTMLUListElement;
  private readonly options = new Map<LangId, HTMLLIElement>();
  private active: LangId;
  private open = false;
  private typed = '';
  private typedAt = 0;
  private closing: Promise<void> | null = null;

  constructor(private readonly texts: Binder, private current: () => LangId, private readonly choose: (l: LangId) => void) {
    this.active = current();
    const listId = nextId('lang-list');
    this.name = el('span', 'lang-name');
    this.flagSlot = el('span', 'lang-flag', { 'aria-hidden': 'true' });
    this.button = el('button', 'lang-btn', {
      type: 'button', 'aria-haspopup': 'listbox', 'aria-expanded': 'false', 'aria-controls': listId,
    }, this.flagSlot, this.name, svg(ICON.chevron, 'ink lang-chev'));
    texts.attr(this.button, 'aria-label', (d) => fmt(d.ui.languageButton, { name: LANG_NAMES[this.current()] }));

    this.list = el('ul', 'lang-list', { role: 'listbox', id: listId, tabindex: '-1' });
    texts.attr(this.list, 'aria-label', (d) => d.ui.language);
    for (const l of LANGS) {
      const opt = el('li', 'lang-opt', { role: 'option', id: `${listId}-${l}`, lang: LANG_TAGS[l], 'data-lang': l, 'aria-selected': 'false' },
        flag(l), el('span', 'lang-opt-name', null, LANG_NAMES[l]), svg(ICON.check, 'ink lang-check'));
      opt.addEventListener('pointermove', () => this.setActive(l, false));
      opt.addEventListener('click', () => this.pick(l));
      this.options.set(l, opt);
      this.list.append(opt);
    }
    const head = el('div', 'lang-head', { 'aria-hidden': 'true' });
    texts.text(head, (d) => d.ui.language);
    this.pop = el('div', 'lang-pop', { hidden: true }, head, this.list);
    this.root = el('div', 'lang', null, this.button, this.pop);

    this.button.addEventListener('click', () => (this.open ? this.close(true) : this.show()));
    this.button.addEventListener('keydown', (e) => this.onButtonKey(e));
    this.list.addEventListener('keydown', (e) => this.onListKey(e));
    this.list.addEventListener('focusout', (e) => {
      const to = e.relatedTarget as Node | null;
      if (this.open && (!to || !this.root.contains(to))) this.close(false);
    });
    document.addEventListener('pointerdown', (e) => {
      if (this.open && !this.root.contains(e.target as Node)) this.close(false);
    }, true);
    this.sync();
  }

  get isOpen() { return this.open; }

  sync() {
    const l = this.current();
    this.name.textContent = LANG_NAMES[l];
    this.name.lang = LANG_TAGS[l];
    if (this.flagSlot.dataset.lang !== l) {
      this.flagSlot.dataset.lang = l;
      this.flagSlot.replaceChildren(flag(l));
    }
    for (const [id, opt] of this.options) opt.setAttribute('aria-selected', id === l ? 'true' : 'false');
  }

  show() {
    if (this.open) return;
    this.open = true;
    this.closing = null;
    this.setActive(this.current(), true);
    this.pop.hidden = false;
    this.pop.classList.remove('shown');
    void this.pop.offsetWidth;
    this.pop.classList.add('shown');
    this.button.setAttribute('aria-expanded', 'true');
    this.list.focus({ preventScroll: true });
  }

  close(refocus: boolean) {
    if (!this.open) return;
    this.open = false;
    this.button.setAttribute('aria-expanded', 'false');
    this.pop.classList.remove('shown');
    if (refocus) this.button.focus({ preventScroll: true });
    const p = (this.closing = afterTransition(this.pop, reducedMotion() ? 120 : 200).then(() => {
      if (this.closing === p && !this.open) this.pop.hidden = true;
    }));
  }

  private pick(l: LangId) {
    this.close(true);
    if (l !== this.current()) this.choose(l);
  }

  private setActive(l: LangId, scroll: boolean) {
    this.active = l;
    for (const [id, opt] of this.options) opt.classList.toggle('active', id === l);
    const opt = this.options.get(l)!;
    this.list.setAttribute('aria-activedescendant', opt.id);
    if (scroll) opt.scrollIntoView({ block: 'nearest' });
  }

  private onButtonKey(e: KeyboardEvent) {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      e.stopPropagation();
      this.show();
      if (e.key === 'ArrowUp') this.setActive(LANGS[LANGS.length - 1], true);
    }
  }

  private onListKey(e: KeyboardEvent) {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const i = LANGS.indexOf(this.active);
    const n = LANGS.length;
    const go = (j: number) => this.setActive(LANGS[Math.max(0, Math.min(n - 1, j))], true);
    let handled = true;
    switch (e.key) {
      case 'ArrowDown': go(i + 1); break;
      case 'ArrowUp': go(i - 1); break;
      case 'Home': case 'PageUp': go(0); break;
      case 'End': case 'PageDown': go(n - 1); break;
      case 'Enter': case ' ':
        if (e.key === ' ' && this.typed && performance.now() - this.typedAt < 700) { this.typeahead(' '); break; }
        this.pick(this.active); break;
      case 'Escape': this.close(true); break;
      case 'Tab': handled = false; this.close(false); break;
      default:
        if (e.key.length === 1 && /\S/u.test(e.key)) this.typeahead(e.key);
        else handled = false;
    }
    if (handled) { e.preventDefault(); e.stopPropagation(); }
  }

  private typeahead(ch: string) {
    const now = performance.now();
    this.typed = now - this.typedAt > 700 ? ch : this.typed + ch;
    this.typedAt = now;
    const q = fold(this.typed);
    const start = LANGS.indexOf(this.active);
    const same = q.length > 1 && [...q].every((c) => c === q[0]);
    const order = [...LANGS.slice(start + (q.length === 1 || same ? 1 : 0)), ...LANGS.slice(0, start + (q.length === 1 || same ? 1 : 0))];
    const needle = same ? q[0] : q;
    const hit = order.find((l) => [LANG_NAMES[l], ...LANG_SEARCH[l], l].some((s) => fold(s).startsWith(needle)));
    if (hit) this.setActive(hit, true);
  }
}
