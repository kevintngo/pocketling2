import type { PetScreen, Toy } from '../../contract';
import type { Lang } from '../dom';
import type { PanelKind } from '../panel';
import type { ProgressTracker } from '../progress';
import type { Store } from '../store';
import type { Thumbs } from '../thumbs';

export interface PanelCtx {
  store: Store;
  progress: ProgressTracker;
  thumbs: Thumbs;
  cur: () => Lang;
  pet: PetScreen;
  toy: Toy;
  openPanel(kind: PanelKind): void;
}
