import '@fontsource-variable/fredoka';
import './style.css';
import { FONT, type Insets, type KeyId, type MenuKey, type PetScreen, type Settings, type Toy, type ToyFocus } from '../contract';
import { LevelBadge } from './badge';
import { Caption } from './caption';
import { Binder, el, type Lang } from './dom';
import { DICTS, LANG_TAGS } from './i18n';
import { KeyButtons } from './keys';
import { LangSelect } from './lang-select';
import { candidates, captionSpot, fromToy, hits, maxIns, rectOf, regionOf, safeArea, spread, ZERO, type Rect } from './layout';
import { LevelUpCards } from './levelup';
import { PanelHost, type PanelKind } from './panel';
import { charmsPanel } from './panels/charms';
import type { PanelCtx } from './panels/ctx';
import { monsterPanel } from './panels/monster';
import { scenePanel } from './panels/scene';
import { statsPanel } from './panels/stats';
import { PhotoPrint } from './photo';
import { ProgressTracker, type ProgressChange } from './progress';
import { Store } from './store';
import { Thumbs } from './thumbs';

const FAMILY = "'Fredoka Variable'";
const SHORTCUTS: Record<string, MenuKey> = { z: 'monster', x: 'scene', c: 'charms', v: 'photo' };

export class App {
  readonly store: Store;
  readonly progress: ProgressTracker;
  private lang: Lang;
  private readonly binders: Binder[] = [];
  private readonly texts: Binder;
  private readonly ui: HTMLDivElement;
  private readonly selector: LangSelect;
  private readonly badge: LevelBadge;
  private readonly caption: Caption;
  private readonly levelups: LevelUpCards;
  private readonly photo: PhotoPrint;
  private readonly thumbs = new Thumbs();
  private panels: PanelHost | null = null;
  private keys: KeyButtons | null = null;
  private toy: Toy | null = null;
  private pet: PetScreen | null = null;
  private insets: Insets = { ...ZERO };
  private capIns: Insets = { ...ZERO };
  private floor = 0;
  private focus: ToyFocus = 'toy';
  private pointer = 'mouse';
  private shooting = false;

  constructor() {
    document.documentElement.style.setProperty('--font', FONT);
    this.progress = new ProgressTracker();
    this.store = new Store((kind, id) => this.progress.isOpen(kind, id));
    const s = this.store.get();
    this.lang = { lang: s.lang, dict: DICTS[s.lang] };
    document.documentElement.lang = LANG_TAGS[s.lang];
    this.texts = this.binder();

    this.selector = new LangSelect(this.texts, () => this.lang.lang, (l) => this.store.set({ lang: l }));
    this.badge = new LevelBadge(this.binder(), this.progress, () => this.panels?.toggle('stats'));
    this.caption = new Caption((cw, ch) => captionSpot(innerWidth, this.capIns, this.occupied(this.insets), this.topLine(), this.floor, cw, ch));
    this.levelups = new LevelUpCards(() => this.lang, this.thumbs, (k, id) => this.panels?.open(k, id));
    this.levelups.onChange = () => this.relayout();
    this.photo = new PhotoPrint(this.texts, () => this.lang, () => (this.toy ? fromToy(this.toy.bounds()) : null));
    this.photo.onToggle = (open) => this.setInert(open);

    this.ui = el('div', 'ui', { id: 'ui' }, this.badge.root, this.selector.root, this.levelups.root, this.caption.root,
      this.caption.live, this.levelups.live, this.photo.root);
    document.body.append(this.ui);

    const stage = document.getElementById('stage');
    if (stage) {
      stage.setAttribute('role', 'img');
      this.texts.attr(stage, 'aria-label', (d) => d.ui.toy);
    }

    this.store.subscribe((st, changed) => this.onSettings(st, changed));
    document.fonts.addEventListener('loadingdone', () => this.relayout());
    for (const t of ['pointerdown', 'pointermove']) addEventListener(t, (e) => { this.pointer = (e as PointerEvent).pointerType; }, true);
    addEventListener('resize', () => this.relayout());
    window.visualViewport?.addEventListener('resize', () => this.relayout());
    addEventListener('keydown', (e) => this.onKey(e));
    requestAnimationFrame(() => this.relayout());
    for (const link of document.querySelectorAll<HTMLLinkElement>('link[as="style"]')) {
      link.addEventListener('load', () => requestAnimationFrame(() => this.relayout()));
    }
  }

  get settings(): Settings { return this.store.get(); }

  attach(toy: Toy, pet: PetScreen) {
    this.toy = toy;
    this.pet = pet;
    this.thumbs.attach(toy, pet);
    const s = this.store.get();

    const ctx: PanelCtx = {
      store: this.store, progress: this.progress, thumbs: this.thumbs, cur: () => this.lang, pet, toy,
      openPanel: (k) => this.panels?.open(k),
    };
    const panels = new PanelHost(this.texts, () => this.lang, (kind, binder) => {
      if (kind === 'monster') return monsterPanel(ctx, binder);
      if (kind === 'scene') return scenePanel(ctx, binder);
      if (kind === 'charms') return charmsPanel(ctx, binder);
      return statsPanel(ctx, binder);
    });
    panels.onChange = (kind) => this.onPanel(kind);
    this.panels = panels;

    this.keys = new KeyButtons(this.texts, () => this.lang, this.caption, (id) => toy.press(id));
    this.ui.insertBefore(this.keys.root, this.levelups.root);
    this.ui.insertBefore(panels.root, this.levelups.root);

    toy.onPress = (id) => this.onPress(id);
    toy.onHover = (id) => this.onHover(id);
    toy.onMenuKey = (id) => {
      if (id === 'photo') void this.takePhoto();
      else panels.toggle(id);
    };
    toy.setCharms(s.charms);
    this.watchFirstDraw(pet);

    this.noteChoices(s);
    this.progress.subscribe((c) => this.onProgress(c));
    pet.onEvent = (e) => this.progress.event(e);
    pet.setProgress({ level: this.progress.level, fraction: this.progress.fraction });
    this.progress.visit();
    if (import.meta.env.DEV) Object.assign(window, { __toy: toy, __app: this });
    this.relayout();
  }

  private binder() {
    const b = new Binder(() => this.lang);
    this.binders.push(b);
    return b;
  }

  private onSettings(s: Settings, changed: ReadonlySet<keyof Settings>) {
    if (changed.has('lang')) {
      this.lang = { lang: s.lang, dict: DICTS[s.lang] };
      document.documentElement.lang = LANG_TAGS[s.lang];
      for (const b of this.binders) b.apply();
      this.selector.sync();
      this.panels?.applyLang();
      this.levelups.applyLang();
      const h = this.caption.hovering;
      if (h) this.caption.hoverKey(h, this.lang.dict.keys[h], LANG_TAGS[this.lang.lang]);
      requestAnimationFrame(() => this.relayout());
    }
    if (changed.has('look')) this.pet?.setLook(s.look);
    if (changed.has('scene')) this.pet?.setScene(s.scene);
    if (changed.has('charms')) this.toy?.setCharms(s.charms);
    if (this.pet) this.noteChoices(s);
    this.panels?.sync(s);
  }

  private noteChoices(s: Settings) {
    this.progress.noteChoice('species', s.look.species);
    this.progress.noteChoice('scene', s.scene);
    for (const c of s.charms) if (c) this.progress.noteChoice('charm', c);
  }

  private onProgress(c: ProgressChange) {
    this.badge.update(c.gained > 0);
    this.pet?.setProgress({ level: this.progress.level, fraction: this.progress.fraction });
    for (const l of c.levels) {
      this.pet?.celebrate();
      this.levelups.push(l);
    }
    this.panels?.progress();
  }

  private onPress(id: KeyId) {
    this.caption.pressed(id, this.lang.dict.keys[id], LANG_TAGS[this.lang.lang]);
  }

  private onHover(id: KeyId | null) {
    if (!id || this.pointer === 'touch' || this.photo.isOpen) { this.caption.unhover(); return; }
    this.caption.hoverKey(id, this.lang.dict.keys[id], LANG_TAGS[this.lang.lang]);
  }

  private onPanel(kind: PanelKind | null) {
    this.badge.setExpanded(kind === 'stats');
    this.ui.classList.toggle('has-panel', !!kind);
    this.levelups.pause(!!kind);
    this.relayout();
  }

  private async takePhoto() {
    const pet = this.pet;
    if (!pet || this.shooting) return;
    this.shooting = true;
    try {
      this.panels?.close();
      const blob = await pet.photo();
      await this.photo.show(blob);
    } catch {
      this.photo.close();
    } finally {
      this.shooting = false;
    }
  }

  private setInert(on: boolean) {
    if (on) this.caption.unhover();
    for (const e of [this.badge.root, this.selector.root, this.keys?.root, this.panels?.root, this.levelups.root, document.getElementById('stage')]) {
      if (!e) continue;
      if (on) e.setAttribute('inert', ''); else e.removeAttribute('inert');
    }
  }

  private topLine() {
    const r = [rectOf(this.badge.root), rectOf(this.selector.root)].filter((x) => !!x);
    return r.length ? Math.max(...r.map((x) => x!.b)) + 8 : 0;
  }

  private occupied(ins: Insets): Rect {
    const toy = this.toy;
    const region = regionOf(innerWidth, innerHeight, maxIns(safeArea(), ins));
    if (!toy) return region;
    const body = fromToy(toy.bounds());
    return this.focus === 'charms' ? spread(region, body, innerWidth, innerHeight) : body;
  }

  private relayout() {
    const w = innerWidth, h = innerHeight, safe = safeArea();
    this.capPx = Math.round(Math.min(40, Math.max(31, 0.02 * Math.min(w, h) + 22)));
    this.ui.style.setProperty('--cap-word', `${this.capPx}px`);
    const base = { ...ZERO };
    const p = this.panels;
    let floor = h - safe.bottom - 14;
    if (p?.kind) {
      const r = p.root;
      if (matchMedia('(max-aspect-ratio: 1/1)').matches) {
        floor = r.offsetTop - 8;
        base.bottom = Math.max(0, h - r.offsetTop);
      } else base.right = Math.max(0, w - r.offsetLeft + 8);
    }
    this.floor = floor;
    this.focus = p?.kind === 'charms' && !this.levelups.shown ? 'charms' : 'toy';
    const toy = this.toy;
    if (!toy) {
      this.insets = this.capIns = maxIns(safe, base);
      this.caption.relayout();
      return;
    }
    const probe = (ins: Insets, focus: ToyFocus = 'toy') => { toy.setFocus(focus); toy.setInsets(ins); return fromToy(toy.bounds()); };
    const size = (r: Rect) => r.b - r.t;
    const obstacles = [rectOf(this.badge.root), rectOf(this.selector.root)].filter((x) => !!x) as Rect[];
    const cands = candidates(w, h, base, obstacles);
    const fits = cands.map((c) => ({ ...c, r: probe(c.ins) })).filter((c) => !obstacles.some((o) => hits(c.r, o)));
    const biggest = <T extends { r: Rect }>(xs: T[]) => xs.reduce((a, b) => (size(b.r) > size(a.r) + 0.5 ? b : a));
    const clear = fits.filter((c) => c.clear);
    let pick = clear.length ? biggest(clear) : null;
    const any = fits.length ? biggest(fits) : null;
    if (any && (!pick || size(any.r) > size(pick.r) * 1.04)) pick = any;
    let ins = maxIns(safe, pick ? pick.ins : cands[cands.length - 1].ins);
    ins = this.centered(ins, h, probe);

    const top = this.topLine();
    const cap = this.captionSize();
    const occ = (x: Insets) => (this.focus === 'charms' ? spread(regionOf(w, h, x), probe(x, 'charms'), w, h) : probe(x));
    const edges = maxIns(safe, base);
    if (!captionSpot(w, edges, occ(ins), top, floor, cap.w, cap.h).ok) {
      const band = h - floor + cap.h + 6;
      ins = maxIns(ins, { bottom: band });
      edges.bottom = Math.max(edges.bottom, band);
    }
    this.capIns = edges;

    const card = this.levelups.shown;
    const lv = this.levelups.root.style;
    lv.setProperty('--card-w', '');
    if (card) {
      const left = safe.left + 12, cardTop = safe.top + 72;
      const full = Math.min(340, w - safe.left - safe.right - 30), narrow = Math.min(full, 220);
      const o = occ(ins);
      const room = Math.floor(o.l - left - 12);
      let width = full;
      lv.setProperty('--card-w', `${full}px`);
      const tall = card.offsetHeight;
      if (room >= 200) width = Math.min(full, room);
      else if (hits(o, { l: left, t: cardTop, r: left + full, b: cardTop + tall }, 8)) {
        const below = maxIns(ins, { top: cardTop + tall + 12 });
        const beside = maxIns(ins, { left: left + narrow + 12 });
        if (size(probe(beside)) > size(probe(below))) { ins = beside; width = narrow; } else ins = below;
      }
      lv.setProperty('--card-w', `${width}px`);
    }

    toy.setFocus(this.focus);
    const round = (x: number) => Math.round(x);
    this.insets = { top: round(ins.top), right: round(ins.right), bottom: round(ins.bottom), left: round(ins.left) };
    toy.setInsets(this.insets);
    this.caption.relayout();
    this.noteBounds(toy);
  }

  private watchFirstDraw(pet: PetScreen) {
    const lit = () => document.dispatchEvent(new Event('toylit'));
    try {
      const update = pet.update;
      pet.update = (dt: number) => {
        const drew = update.call(pet, dt);
        if (drew) { pet.update = update; lit(); }
        return drew;
      };
    } catch {
      lit();
    }
  }

  private noteBounds(toy: Toy) {
    const b = toy.bounds();
    if (b.right > b.left && b.bottom > b.top) document.dispatchEvent(new CustomEvent('toybounds', { detail: b }));
  }

  private centered(ins: Insets, h: number, probe: (ins: Insets) => Rect) {
    const mid = (ins.top + h - ins.bottom) / 2;
    const out = { ...ins };
    for (let i = 0; i < 3; i++) {
      const r = probe(out);
      const d = mid - (r.t + r.b) / 2;
      if (Math.abs(d) < 1) break;
      if (d > 0) out.top += 2 * d; else out.bottom -= 2 * d;
    }
    return out;
  }

  private capPx = 32;
  private capSize: { key: string; w: number; h: number } | null = null;

  private captionSize() {
    const px = this.capPx, key = `${this.lang.lang} ${px}`;
    if (this.capSize?.key === key) return this.capSize;
    const c = document.createElement('canvas').getContext('2d');
    let wide = 0;
    if (c) {
      c.font = `650 ${px}px ${FONT}`;
      for (const word of Object.values(this.lang.dict.keys)) wide = Math.max(wide, c.measureText(word).width);
    } else wide = px * 5.4;
    const size = { key, w: Math.ceil(wide + px * 1.98 + 10), h: Math.ceil(px * 1.56 + 6) };
    if (document.fonts.check(`650 ${px}px ${FAMILY}`)) this.capSize = size;
    return size;
  }

  private onKey(e: KeyboardEvent) {
    if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === 'Escape') {
      if (this.photo.isOpen) { e.preventDefault(); this.photo.close(); return; }
      if (this.selector.isOpen) return;
      if (this.panels?.kind) { e.preventDefault(); this.panels.close(); }
      return;
    }
    if (e.repeat || this.photo.isOpen || this.selector.isOpen) return;
    const t = e.target as HTMLElement | null;
    if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
    const menu = SHORTCUTS[e.key.toLowerCase()];
    if (menu && this.toy) { e.preventDefault(); this.toy.press(menu); }
  }
}
