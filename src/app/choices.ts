export interface ChoiceItem<T> { value: T; el: HTMLButtonElement }

export interface ChoiceOptions<T> {
  mode: 'radio' | 'toggle';
  onPick: (value: T, item: ChoiceItem<T>) => void;
}

export class Choices<T> {
  readonly items: ChoiceItem<T>[] = [];
  private current = 0;

  constructor(readonly root: HTMLElement, private readonly opts: ChoiceOptions<T>) {
    if (opts.mode === 'radio') root.setAttribute('role', 'radiogroup');
    else root.setAttribute('role', 'group');
    root.addEventListener('keydown', (e) => this.onKey(e));
  }

  add(value: T, el: HTMLButtonElement) {
    const item = { value, el };
    const index = this.items.length;
    this.items.push(item);
    el.type = 'button';
    el.tabIndex = index === 0 ? 0 : -1;
    if (this.opts.mode === 'radio') { el.setAttribute('role', 'radio'); el.setAttribute('aria-checked', 'false'); }
    else el.setAttribute('aria-pressed', 'false');
    el.addEventListener('click', () => { this.rove(index); this.opts.onPick(value, item); });
    el.addEventListener('focus', () => this.rove(index));
    if (!el.parentNode) this.root.append(el);
    return item;
  }

  mark(pred: (v: T) => boolean) {
    let first = -1;
    this.items.forEach((it, i) => {
      const on = pred(it.value);
      it.el.setAttribute(this.opts.mode === 'radio' ? 'aria-checked' : 'aria-pressed', on ? 'true' : 'false');
      if (on && first < 0) first = i;
    });
    if (this.opts.mode === 'radio' && first >= 0 && !this.root.contains(document.activeElement)) this.rove(first);
  }

  focusCurrent() {
    this.items[this.current]?.el.focus();
  }

  focusValue(v: T) {
    const i = this.items.findIndex((it) => it.value === v);
    if (i < 0) return false;
    this.rove(i);
    this.items[i].el.focus({ preventScroll: true });
    this.items[i].el.scrollIntoView({ block: 'center', behavior: 'instant' });
    return true;
  }

  private rove(i: number) {
    this.current = i;
    this.items.forEach((it, j) => { it.el.tabIndex = j === i ? 0 : -1; });
  }

  private onKey(e: KeyboardEvent) {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    const n = this.items.length;
    if (!n) return;
    const from = this.items.findIndex((it) => it.el === document.activeElement);
    if (from < 0) return;
    let to = -1;
    const rtl = getComputedStyle(this.root).direction === 'rtl';
    switch (e.key) {
      case 'ArrowRight': to = rtl ? from - 1 : from + 1; break;
      case 'ArrowLeft': to = rtl ? from + 1 : from - 1; break;
      case 'ArrowDown': to = this.vertical(from, 1); break;
      case 'ArrowUp': to = this.vertical(from, -1); break;
      case 'Home': to = 0; break;
      case 'End': to = n - 1; break;
      default: return;
    }
    e.preventDefault();
    e.stopPropagation();
    if (this.opts.mode === 'radio') to = (to + n) % n;
    else to = Math.max(0, Math.min(n - 1, to));
    if (to === from) return;
    const it = this.items[to];
    this.rove(to);
    it.el.focus();
    if (this.opts.mode === 'radio') this.opts.onPick(it.value, it);
  }

  private vertical(from: number, dir: 1 | -1) {
    const r0 = this.items[from].el.getBoundingClientRect();
    const cx = r0.left + r0.width / 2;
    let best = -1, bestRow = Infinity, bestDx = Infinity;
    this.items.forEach((it, i) => {
      if (i === from) return;
      const r = it.el.getBoundingClientRect();
      const dy = (r.top - r0.top) * dir;
      if (dy < r0.height / 2) return;
      const dx = Math.abs(r.left + r.width / 2 - cx);
      if (dy < bestRow - 2 || (Math.abs(dy - bestRow) <= 2 && dx < bestDx)) { best = i; bestRow = dy; bestDx = dx; }
    });
    return best < 0 ? from : best;
  }
}
