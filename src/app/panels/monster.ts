import { EYES, PATTERNS, SPECIES, type Look, type Settings, type SpeciesId } from '../../contract';
import { ACCENT_COLOURS, BODY_COLOURS, DEFAULT_LOOKS, unlockLevel } from '../../catalog';
import { Choices } from '../choices';
import { colourName } from '../colours';
import { Binder, el, svg } from '../dom';
import { eyesArt, patternArt, ICON } from '../ink';
import type { PanelContent } from '../panel';
import { thumbPx } from '../thumbs';
import type { PanelCtx } from './ctx';
import { loadImg, makeTile, nudge, section, type Tile, byUnlock, quiet } from './tiles';

const lum = (hex: string) => {
  const n = parseInt(hex.slice(1), 16);
  const c = [n >> 16, (n >> 8) & 255, n & 255].map((v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
};

function swatches(binder: Binder, list: readonly string[], set: 'body' | 'accent', pick: (hex: string) => void) {
  const row = el('div', 'swatches');
  const choices = new Choices<string>(row, { mode: 'radio', onPick: (hex) => pick(hex) });
  list.forEach((hex, i) => {
    const b = el('button', 'swatch', null,
      el('span', `dot${lum(hex) < 0.2 ? ' dark' : ''}`, { style: `--c:${hex}` }, svg(ICON.check, 'tick')));
    const name = colourName(hex, set);
    binder.attr(b, 'aria-label', (d) => (name ? d.colours[name] : `${i + 1}`));
    choices.add(hex, b);
  });
  return { row, choices };
}

export function monsterPanel(ctx: PanelCtx, binder: Binder): PanelContent {
  const { store, progress, thumbs } = ctx;
  const body = el('div', 'pbody');
  const setLook = (patch: Partial<Look>) => store.set({ look: { ...store.get().look, ...patch } });

  const grid = el('div', 'grid grid-monsters');
  const tiles = new Map<SpeciesId, Tile & { img: HTMLImageElement; shown: string }>();
  const species = new Choices<SpeciesId>(grid, {
    mode: 'radio',
    onPick: (sp, item) => {
      if (tiles.get(sp)?.locked) { nudge(item.el); return; }
      if (store.get().look.species !== sp) store.set({ look: { ...DEFAULT_LOOKS[sp] } });
    },
  });
  for (const sp of byUnlock('species', SPECIES)) {
    const t = makeTile('tile-monster', binder, (d) => d.species[sp], unlockLevel('species', sp));
    const img = el('img', 'pic-img');
    t.pic.append(img);
    tiles.set(sp, Object.assign(t, { img, shown: '' }));
    species.add(sp, t.el);
  }
  const s1 = quiet(section(binder, (d) => d.sections.monster, grid));
  grid.setAttribute('aria-labelledby', s1.id);

  const bodyRow = swatches(binder, BODY_COLOURS, 'body', (hex) => setLook({ body: hex }));
  const s2 = section(binder, (d) => d.sections.colour, bodyRow.row);
  bodyRow.row.setAttribute('aria-labelledby', s2.id);

  const accRow = swatches(binder, ACCENT_COLOURS, 'accent', (hex) => setLook({ accent: hex }));
  const s3 = section(binder, (d) => d.sections.accent, accRow.row);
  accRow.row.setAttribute('aria-labelledby', s3.id);

  const patGrid = el('div', 'grid grid-small');
  const patterns = new Choices(patGrid, { mode: 'radio', onPick: (p: Look['pattern']) => setLook({ pattern: p }) });
  const patTiles = PATTERNS.map((p) => {
    const t = makeTile('tile-art', binder, (d) => d.patterns[p], 1);
    t.setState(true, false);
    patterns.add(p, t.el);
    return { p, t };
  });
  const s4 = section(binder, (d) => d.sections.pattern, patGrid);
  patGrid.setAttribute('aria-labelledby', s4.id);

  const eyeGrid = el('div', 'grid grid-small');
  const eyes = new Choices(eyeGrid, { mode: 'radio', onPick: (e: Look['eyes']) => setLook({ eyes: e }) });
  const eyeTiles = EYES.map((e) => {
    const t = makeTile('tile-art', binder, (d) => d.eyes[e], 1);
    t.setState(true, false);
    eyes.add(e, t.el);
    return { e, t };
  });
  const s5 = section(binder, (d) => d.sections.eyes, eyeGrid);
  eyeGrid.setAttribute('aria-labelledby', s5.id);

  body.append(s1.el, s2.el, s3.el, s4.el, s5.el);

  let gen = 0;
  let timer = 0;
  let artKey = '';
  const px = thumbPx(68);

  const refreshPics = () => {
    const look = store.get().look;
    const g = ++gen;
    for (const sp of SPECIES) {
      const t = tiles.get(sp)!;
      const want: Look = sp === look.species ? look : DEFAULT_LOOKS[sp];
      const key = JSON.stringify(want);
      if (t.shown === key) continue;
      thumbs.monster(want, px).then((url) => {
        if (g !== gen) return;
        t.shown = key;
        loadImg(t.img, url);
      }, () => undefined);
    }
  };

  const freshAtOpen = new Set(SPECIES.filter((sp) => progress.isNew('species', sp)));
  const refreshLocks = () => {
    for (const sp of SPECIES) tiles.get(sp)!.setState(progress.isOpen('species', sp), freshAtOpen.has(sp) || progress.isNew('species', sp));
  };

  const sync = (s: Settings) => {
    const look = s.look;
    species.mark((v) => v === look.species);
    bodyRow.choices.mark((v) => v === look.body);
    accRow.choices.mark((v) => v === look.accent);
    patterns.mark((v) => v === look.pattern);
    eyes.mark((v) => v === look.eyes);
    const ak = `${look.body}${look.accent}`;
    if (ak !== artKey) {
      artKey = ak;
      for (const { p, t } of patTiles) t.pic.replaceChildren(svg(patternArt(p, look.body, look.accent), 'art'));
      for (const { e, t } of eyeTiles) t.pic.replaceChildren(svg(eyesArt(e, look.body), 'art'));
    }
    clearTimeout(timer);
    timer = window.setTimeout(refreshPics, 160);
  };

  refreshLocks();
  sync(store.get());
  clearTimeout(timer);
  refreshPics();
  progress.markSeen('species');

  return {
    body, binder,
    title: (d) => d.keys.monster,
    focus: () => species.focusCurrent(),
    reveal: (id) => { if (!species.focusValue(id as SpeciesId)) species.focusCurrent(); },
    sync,
    progress: refreshLocks,
    destroy: () => { gen++; clearTimeout(timer); },
  };
}
