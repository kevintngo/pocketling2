import { KEYS, type KeyId } from '../contract';
import { Binder, el } from './dom';
import type { Caption } from './caption';
import { LANG_TAGS } from './i18n';
import type { Lang } from './dom';

export class KeyButtons {
  readonly root: HTMLDivElement;
  readonly buttons = new Map<KeyId, HTMLButtonElement>();

  constructor(texts: Binder, cur: () => Lang, caption: Caption, press: (id: KeyId) => void) {
    this.root = el('div', 'sr-only keys', { role: 'group' });
    texts.attr(this.root, 'aria-label', (d) => d.ui.toyKeys);
    for (const id of KEYS) {
      const b = el('button', 'key-btn', { type: 'button', 'data-key': id });
      texts.text(b, (d) => d.keys[id]);
      b.addEventListener('click', () => press(id));
      b.addEventListener('focus', () => {
        if (!b.matches(':focus-visible')) return;
        const c = cur();
        caption.focusKey(id, c.dict.keys[id], c.dict.ui.pressHint, LANG_TAGS[c.lang]);
      });
      b.addEventListener('blur', () => caption.blurKey());
      this.buttons.set(id, b);
      this.root.append(b);
    }
    texts.run((d, lang) => {
      const id = KEYS.find((k) => this.buttons.get(k) === document.activeElement && this.buttons.get(k)!.matches(':focus-visible'));
      if (id) caption.focusKey(id, d.keys[id], d.ui.pressHint, LANG_TAGS[lang]);
    });
  }
}
