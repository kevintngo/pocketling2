import type { LangId } from '../contract';
import type { Dict } from './i18n';

type Attrs = Record<string, string | number | boolean | null | undefined>;

export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K, cls?: string | null, attrs?: Attrs | null, ...kids: (Node | string | null | undefined)[]
): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (attrs) setAttrs(e, attrs);
  for (const k of kids) if (k != null) e.append(k);
  return e;
}

export function setAttrs(e: Element, attrs: Attrs) {
  for (const [k, v] of Object.entries(attrs)) {
    if (v === null || v === undefined || v === false) e.removeAttribute(k);
    else e.setAttribute(k, v === true ? '' : String(v));
  }
}

export function svg(markup: string, cls = 'ink'): SVGSVGElement {
  const t = document.createElement('template');
  t.innerHTML = markup.trim();
  const s = t.content.firstElementChild as SVGSVGElement;
  s.setAttribute('aria-hidden', 'true');
  s.setAttribute('focusable', 'false');
  s.classList.add(...cls.split(' '));
  return s;
}

export interface Lang { lang: LangId; dict: Dict }

export class Binder {
  private readonly fns: ((d: Dict, lang: LangId) => void)[] = [];
  constructor(private readonly cur: () => Lang) {}

  run(fn: (d: Dict, lang: LangId) => void) {
    this.fns.push(fn);
    const c = this.cur();
    fn(c.dict, c.lang);
  }

  text(e: Element, f: (d: Dict) => string) {
    this.run((d) => { const v = f(d); if (e.textContent !== v) e.textContent = v; });
  }

  attr(e: Element, name: string, f: (d: Dict) => string) {
    this.run((d) => e.setAttribute(name, f(d)));
  }

  apply() {
    const c = this.cur();
    for (const f of this.fns) f(c.dict, c.lang);
  }
}

let uid = 0;
export const nextId = (p: string) => `${p}-${++uid}`;

export const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

export function wait(ms: number) {
  return new Promise<void>((r) => setTimeout(r, ms));
}

export function afterTransition(e: HTMLElement, fallbackMs: number) {
  return new Promise<void>((resolve) => {
    let done = false;
    const end = (ev?: Event) => {
      if (ev && ev.target !== e) return;
      if (done) return;
      done = true;
      e.removeEventListener('transitionend', end);
      resolve();
    };
    e.addEventListener('transitionend', end);
    setTimeout(end, fallbackMs);
  });
}
