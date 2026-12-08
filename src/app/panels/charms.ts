import { CHARMS, CHARM_SLOTS, type CharmId, type CharmSet, type Settings } from '../../contract';
import { unlockLevel } from '../../catalog';
import { Choices } from '../choices';
import { Binder, el, svg } from '../dom';
import { fmt } from '../i18n';
import { ICON } from '../ink';
import type { PanelContent } from '../panel';
import { thumbPx } from '../thumbs';
import type { PanelCtx } from './ctx';
import { byUnlock, loadImg, makeTile, nudge, section, type Tile } from './tiles';

export function charmsPanel(ctx: PanelCtx, binder: Binder): PanelContent {
  const { store, progress, thumbs } = ctx;
  const cur = () => store.get().charms;
  const firstEmpty = (cs: CharmSet) => cs.findIndex((c) => c === null);
  let selected = Math.max(0, firstEmpty(cur()));
  let gen = 0;

  const slotRow = el('div', 'slots');
  const slotChoices = new Choices<number>(slotRow, {
    mode: 'radio',
    onPick: (i) => { selected = i; render(store.get()); },
  });
  const slots = Array.from({ length: CHARM_SLOTS }, (_, i) => {
    const img = el('img', 'pic-img');
    const empty = svg(ICON.ring, 'ink slot-ring');
    const num = el('span', 'slot-num', { 'aria-hidden': 'true' }, String(i + 1));
    const btn = el('button', 'slot', null, el('span', 'slot-pic', null, empty, img), num);
    const remove = el('button', 'slot-remove', { type: 'button' }, svg(ICON.cross, 'x'));
    remove.addEventListener('click', () => {
      const cs = cur();
      cs[i] = null;
      selected = i;
      store.set({ charms: cs });
      btn.focus();
    });
    const wrap = el('div', 'slot-wrap', null, btn, remove);
    slotRow.append(wrap);
    slotChoices.add(i, btn);
    return { btn, remove, img, empty, shown: '' as string };
  });
  const hint = el('p', 'hint');
  binder.text(hint, (d) => d.ring.hint);
  const s1 = section(binder, (d) => d.ring.title, slotRow, hint);
  slotRow.setAttribute('aria-labelledby', s1.id);

  const grid = el('div', 'grid grid-charms');
  const tiles = new Map<CharmId, Tile & { img: HTMLImageElement; badge: HTMLSpanElement }>();
  const choices = new Choices<CharmId>(grid, {
    mode: 'toggle',
    onPick: (id, item) => {
      if (tiles.get(id)?.locked) { nudge(item.el); return; }
      const cs = cur();
      const at = cs.indexOf(id);
      if (at >= 0) { cs[at] = null; selected = at; }
      else {
        cs[selected] = id;
        const next = firstEmpty(cs);
        if (next >= 0) selected = next;
      }
      store.set({ charms: cs });
    },
  });
  const px = thumbPx(60);
  for (const id of byUnlock('charm', CHARMS)) {
    const t = makeTile('tile-charm', binder, (d) => d.charms[id], unlockLevel('charm', id));
    const img = el('img', 'pic-img');
    const badge = el('span', 'tile-slot', { 'aria-hidden': 'true' });
    t.pic.append(img);
    t.el.append(badge);
    tiles.set(id, Object.assign(t, { img, badge }));
    choices.add(id, t.el);
    thumbs.charm(id, px).then((url) => loadImg(img, url), () => undefined);
  }
  const s2 = section(binder, (d) => d.sections.charms, grid);
  grid.setAttribute('aria-labelledby', s2.id);

  const body = el('div', 'pbody', null, s1.el, s2.el);

  const render = (s: Settings) => {
    const cs = s.charms;
    const g = gen;
    slotChoices.mark((i) => i === selected);
    slots.forEach((slot, i) => {
      const c = cs[i];
      slot.btn.classList.toggle('filled', !!c);
      slot.remove.hidden = !c;
      if (c && slot.shown !== c) {
        slot.shown = c;
        thumbs.charm(c, thumbPx(64)).then((url) => { if (g === gen && slot.shown === c) loadImg(slot.img, url); }, () => undefined);
      } else if (!c) {
        slot.shown = '';
        slot.img.removeAttribute('src');
      }
    });
    choices.mark((id) => cs.includes(id));
    for (const [id, t] of tiles) {
      const at = cs.indexOf(id);
      t.badge.textContent = at >= 0 ? String(at + 1) : '';
      t.badge.hidden = at < 0;
    }
    binder.apply();
  };

  slots.forEach((slot, i) => {
    binder.attr(slot.btn, 'aria-label', (d) => {
      const c = cur()[i];
      return c ? fmt(d.ring.slot, { n: i + 1, name: d.charms[c] }) : fmt(d.ring.slotEmpty, { n: i + 1 });
    });
    binder.attr(slot.remove, 'aria-label', (d) => {
      const c = cur()[i];
      return fmt(d.ring.takeOff, { name: c ? d.charms[c] : '' });
    });
  });

  const freshAtOpen = new Set(CHARMS.filter((id) => progress.isNew('charm', id)));
  const refreshLocks = () => {
    for (const id of CHARMS) tiles.get(id)!.setState(progress.isOpen('charm', id), freshAtOpen.has(id) || progress.isNew('charm', id));
  };
  refreshLocks();
  render(store.get());
  progress.markSeen('charm');

  return {
    body, binder,
    title: (d) => d.keys.charms,
    focus: () => slotChoices.focusCurrent(),
    reveal: (id) => { if (!choices.focusValue(id as CharmId)) slotChoices.focusCurrent(); },
    sync: (s) => {
      if (s.charms[selected] !== null && firstEmpty(s.charms) >= 0 && !slotRow.contains(document.activeElement)) {
        selected = firstEmpty(s.charms);
      }
      render(s);
    },
    progress: refreshLocks,
    destroy: () => { gen++; },
  };
}
