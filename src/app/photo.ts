import { FONT } from '../contract';
import { Binder, afterTransition, el, nextId, reducedMotion, svg, type Lang } from './dom';
import { LANG_TAGS } from './i18n';
import { ICON } from './ink';
import { safeArea, type Rect } from './layout';

const WHITE = '#fefefb';
const SIDE = 0.045;
const TOP = 0.055;
const FOOT = 0.17;

const stamp = (t = new Date()) =>
  `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`;

export class PhotoPrint {
  readonly root: HTMLDivElement;
  private readonly dialog: HTMLDivElement;
  private readonly print: HTMLElement;
  private readonly img: HTMLImageElement;
  private readonly date: HTMLSpanElement;
  private readonly share: HTMLButtonElement;
  private readonly save: HTMLButtonElement;
  private url = '';
  private file: File | null = null;
  private returnTo: HTMLElement | null = null;
  private when = new Date();
  private aspect = 1;
  private token = 0;
  onToggle: ((open: boolean) => void) | null = null;

  constructor(texts: Binder, private readonly cur: () => Lang, private readonly toyRect: () => Rect | null) {
    const titleId = nextId('photo-title');
    const title = el('h2', 'sr-only', { id: titleId });
    texts.text(title, (d) => d.photo.title);
    this.img = el('img', 'print-img', { draggable: 'false' });
    texts.attr(this.img, 'alt', (d) => d.photo.alt);
    this.date = el('span', 'print-date');
    this.print = el('figure', 'print', null,
      el('span', 'print-pic', null, this.img),
      el('figcaption', 'print-cap', { 'aria-hidden': 'true' }, el('span', 'print-brand', null, 'Pocketling'), this.date));
    const label = (b: HTMLButtonElement, f: (d: Lang['dict']) => string) => {
      const s = el('span');
      texts.text(s, f);
      b.append(s);
      return b;
    };
    this.save = label(el('button', 'btn btn-primary', { type: 'button' }, svg(ICON.save, 'ink')), (d) => d.photo.save);
    this.share = label(el('button', 'btn', { type: 'button', hidden: true }, svg(ICON.share, 'ink')), (d) => d.photo.share);
    const done = label(el('button', 'btn', { type: 'button' }), (d) => d.photo.done);
    this.save.addEventListener('click', () => this.download());
    this.share.addEventListener('click', () => this.doShare());
    done.addEventListener('click', () => this.close());
    this.dialog = el('div', 'photo-dialog', { role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': titleId },
      title, this.print, el('div', 'photo-actions', null, this.save, this.share, done));
    const scrim = el('div', 'photo-scrim');
    scrim.addEventListener('click', () => this.close());
    this.root = el('div', 'photo-layer', { hidden: true }, scrim, this.dialog);
    this.root.addEventListener('keydown', (e) => this.onKey(e));
    texts.run((_d, lang) => { this.date.textContent = this.dateText(lang); });
    addEventListener('resize', () => { if (this.isOpen) this.fit(); });
  }

  get isOpen() { return !this.root.hidden && this.root.classList.contains('shown'); }

  async show(blob: Blob) {
    const token = ++this.token;
    const active = document.activeElement as HTMLElement | null;
    if (!this.isOpen) this.returnTo = active && active !== document.body ? active : null;
    if (this.url) URL.revokeObjectURL(this.url);
    this.url = URL.createObjectURL(blob);
    this.when = new Date();
    this.date.textContent = this.dateText(this.cur().lang);
    this.file = null;
    this.share.hidden = true;
    const ready = new Promise<void>((res) => { this.img.onload = () => res(); this.img.onerror = () => res(); });
    this.img.src = this.url;
    await ready;
    if (token !== this.token) return;
    this.aspect = this.img.naturalWidth && this.img.naturalHeight ? this.img.naturalWidth / this.img.naturalHeight : 1;
    this.root.hidden = false;
    this.fit();
    this.launch();
    this.print.classList.remove('develop');
    this.root.classList.remove('shown');
    void this.root.offsetWidth;
    this.root.classList.add('shown');
    if (!reducedMotion()) this.print.classList.add('develop');
    this.onToggle?.(true);
    this.save.focus({ preventScroll: true });
    this.compose().then((b) => {
      if (token !== this.token || !b) return;
      const file = new File([b], this.fileName(), { type: 'image/png' });
      this.file = file;
      try { this.share.hidden = !(navigator.canShare?.({ files: [file] }) ?? false); } catch { this.share.hidden = true; }
    });
  }

  close() {
    if (this.root.hidden) return;
    this.token++;
    this.root.classList.remove('shown');
    this.onToggle?.(false);
    const back = this.returnTo;
    this.returnTo = null;
    if (back?.isConnected) back.focus({ preventScroll: true });
    else (document.activeElement as HTMLElement | null)?.blur();
    const t = this.token;
    afterTransition(this.root, reducedMotion() ? 160 : 260).then(() => {
      if (t !== this.token) return;
      this.root.hidden = true;
    });
  }

  private dateText(lang: Lang['lang']) {
    try { return new Intl.DateTimeFormat(LANG_TAGS[lang], { dateStyle: 'medium' }).format(this.when); } catch { return stamp(this.when); }
  }

  private fileName() { return `pocketling-${stamp(this.when)}.png`; }

  private fit() {
    const s = safeArea();
    const vw = innerWidth - s.left - s.right - 32, vh = innerHeight - s.top - s.bottom - 32;
    const side = vw > vh * 1.25;
    this.dialog.classList.toggle('side', side);
    const aw = side ? vw - 200 : vw, ah = side ? vh : vh - 84;
    const hPerW = TOP + (1 - 2 * SIDE) / this.aspect + FOOT;
    const pw = Math.max(160, Math.min(aw * 0.92, 560, (ah * 0.94) / hPerW));
    this.print.style.setProperty('--pw', `${Math.floor(pw)}px`);
    this.print.style.setProperty('--ar', String(this.aspect));
  }

  private launch() {
    const t = this.toyRect();
    const s = this.print.style;
    if (!t || t.r <= t.l) { s.removeProperty('--fx'); s.removeProperty('--fy'); return; }
    const d = this.dialog.getBoundingClientRect();
    const x = d.left + this.print.offsetLeft + this.print.offsetWidth / 2;
    const y = d.top + this.print.offsetTop + this.print.offsetHeight / 2;
    s.setProperty('--fx', `${Math.round((t.l + t.r) / 2 - x)}px`);
    s.setProperty('--fy', `${Math.round((t.t + t.b) / 2 - y)}px`);
  }

  private async compose(): Promise<Blob | null> {
    const img = this.img;
    const nw = img.naturalWidth, nh = img.naturalHeight;
    if (!nw || !nh) return null;
    const k = Math.max(1, Math.floor(1200 / nw));
    const pw = nw * k, ph = nh * k;
    const W = Math.round(pw / (1 - 2 * SIDE));
    const pad = Math.round((W - pw) / 2), top = Math.round(W * TOP), foot = Math.round(W * FOOT);
    const H = top + ph + foot;
    const c = document.createElement('canvas');
    c.width = W; c.height = H;
    const g = c.getContext('2d');
    if (!g) return null;
    g.fillStyle = WHITE;
    g.fillRect(0, 0, W, H);
    g.imageSmoothingEnabled = false;
    g.drawImage(img, pad, top, pw, ph);
    g.strokeStyle = 'rgba(36,35,46,0.3)';
    g.lineWidth = Math.max(1, W / 600);
    g.strokeRect(pad + 0.5, top + 0.5, pw - 1, ph - 1);
    const fs = Math.round(foot * 0.24);
    g.fillStyle = '#24232e';
    g.textBaseline = 'middle';
    g.font = `600 ${fs}px ${FONT}`;
    g.textAlign = 'left';
    g.fillText('Pocketling', pad, top + ph + foot * 0.5);
    g.fillStyle = '#4b4857';
    g.font = `500 ${Math.round(fs * 0.86)}px ${FONT}`;
    g.textAlign = 'right';
    g.fillText(this.date.textContent ?? '', W - pad, top + ph + foot * 0.5);
    return new Promise((res) => c.toBlob((b) => res(b), 'image/png'));
  }

  private async download() {
    const b = this.file ?? (await this.compose());
    if (!b) return;
    const url = URL.createObjectURL(b);
    const a = el('a', null, { href: url, download: this.fileName() });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  }

  private async doShare() {
    const file = this.file;
    if (!file) return;
    try { await navigator.share({ files: [file], title: this.cur().dict.photo.shareTitle }); } catch { return; }
  }

  private onKey(e: KeyboardEvent) {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); this.close(); return; }
    if (e.key !== 'Tab') return;
    const items = [...this.dialog.querySelectorAll<HTMLElement>('button:not([hidden])')];
    if (!items.length) return;
    const i = items.indexOf(document.activeElement as HTMLElement);
    const j = e.shiftKey ? (i <= 0 ? items.length - 1 : i - 1) : (i < 0 || i === items.length - 1 ? 0 : i + 1);
    e.preventDefault();
    items[j].focus();
  }
}
