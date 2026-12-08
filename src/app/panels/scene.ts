import { SCENES, type SceneId, type Settings } from '../../contract';
import { unlockLevel } from '../../catalog';
import { Choices } from '../choices';
import { Binder, el, svg } from '../dom';
import { SCENE_ART } from '../ink';
import type { PanelContent } from '../panel';
import type { PanelCtx } from './ctx';
import { byUnlock, makeTile, nudge, quiet, section, type Tile } from './tiles';

export function scenePanel(ctx: PanelCtx, binder: Binder): PanelContent {
  const { store, progress, thumbs } = ctx;
  const grid = el('div', 'grid grid-scenes');
  const tiles = new Map<SceneId, Tile>();
  const choices = new Choices<SceneId>(grid, {
    mode: 'radio',
    onPick: (id, item) => {
      if (tiles.get(id)?.locked) { nudge(item.el); return; }
      store.set({ scene: id });
    },
  });
  for (const id of byUnlock('scene', SCENES)) {
    const t = makeTile('tile-scene', binder, (d) => d.scenes[id], unlockLevel('scene', id));
    t.el.dataset.scene = id;
    const art = svg(SCENE_ART[id], 'scene-art');
    const img = el('img', 'pic-img');
    img.alt = '';
    img.draggable = false;
    img.decoding = 'async';
    img.addEventListener('load', () => t.el.classList.add('has-pic'));
    img.addEventListener('error', () => { t.el.classList.add('no-pic'); img.remove(); });
    img.src = thumbs.scene(id);
    t.pic.append(art, img);
    tiles.set(id, t);
    choices.add(id, t.el);
  }
  const sec = quiet(section(binder, (d) => d.sections.scene, grid));
  grid.setAttribute('aria-labelledby', sec.id);
  const body = el('div', 'pbody', null, sec.el);

  const freshAtOpen = new Set(SCENES.filter((id) => progress.isNew('scene', id)));
  const refreshLocks = () => {
    for (const id of SCENES) tiles.get(id)!.setState(progress.isOpen('scene', id), freshAtOpen.has(id) || progress.isNew('scene', id));
  };
  const sync = (s: Settings) => choices.mark((v) => v === s.scene);
  refreshLocks();
  sync(store.get());
  progress.markSeen('scene');

  return {
    body, binder,
    title: (d) => d.keys.scene,
    focus: () => choices.focusCurrent(),
    reveal: (id) => { if (!choices.focusValue(id as SceneId)) choices.focusCurrent(); },
    sync,
    progress: refreshLocks,
    destroy: () => undefined,
  };
}
