import { DEFAULT_LOOKS, type Unlock } from '../catalog';
import type { SceneId } from '../contract';
import { el, svg, type Lang } from './dom';
import { SCENE_ART } from './ink';
import { thumbPx, type Thumbs } from './thumbs';

export function unlockName(u: Unlock, d: Lang['dict']): string {
  if (u.kind === 'species') return d.species[u.id];
  if (u.kind === 'scene') return d.scenes[u.id];
  return d.charms[u.id];
}

export function unlockPic(u: Unlock, thumbs: Thumbs, css: number): HTMLSpanElement {
  const box = el('span', `unlock-pic kind-${u.kind}`, { 'aria-hidden': 'true' });
  const img = el('img', 'pic-img', { alt: '', draggable: 'false' });
  img.decoding = 'async';
  if (u.kind === 'scene') {
    box.dataset.scene = u.id;
    box.append(svg(SCENE_ART[u.id as SceneId], 'scene-art'));
    img.addEventListener('load', () => box.classList.add('has-pic'));
    img.addEventListener('error', () => img.remove());
    img.src = thumbs.scene(u.id);
    box.append(img);
    return box;
  }
  box.append(img);
  const p = u.kind === 'species' ? thumbs.monster(DEFAULT_LOOKS[u.id], thumbPx(css)) : thumbs.charm(u.id, thumbPx(css));
  p.then((url) => { img.src = url; }, () => undefined);
  return box;
}
