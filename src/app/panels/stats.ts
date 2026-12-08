import { MAX_LEVEL, type Needs } from '../../contract';
import { Binder, el, nextId, svg } from '../dom';
import { fmt, LANG_TAGS, type Dict } from '../i18n';
import type { PanelContent } from '../panel';
import { nextUnlock, STAMPS, type StampId } from '../progress';
import { stampArt } from '../stamps-art';
import { unlockName, unlockPic } from '../unlock-pic';
import type { PanelCtx } from './ctx';
import { section } from './tiles';

const NEEDS: (keyof Needs)[] = ['food', 'joy', 'energy', 'clean'];
const SEGMENTS = 10;
const INKS = ['coral', 'teal', 'grape'];

const tier = (v: number) => (v < 0.3 ? 'low' : v < 0.66 ? 'mid' : 'high') as 'low' | 'mid' | 'high';

function dateText(day: string, lang: string) {
  const [y, m, d] = day.split('-').map(Number);
  try { return new Intl.DateTimeFormat(lang, { dateStyle: 'medium' }).format(new Date(y, m - 1, d)); } catch { return day; }
}

function stat(binder: Binder, label: (d: Dict) => string) {
  const value = el('span', 'stat-num');
  const lab = el('span', 'stat-label');
  binder.text(lab, label);
  return { value, el: el('div', 'stat', null, value, lab) };
}

export function statsPanel(ctx: PanelCtx, binder: Binder): PanelContent {
  const { progress, pet, thumbs, cur } = ctx;

  const lvNum = el('span', 'lv-num');
  const lvWord = el('span', 'lv-word');
  binder.text(lvWord, (d) => d.level.word);
  const barFill = el('span', 'meter-fill');
  const bar = el('div', 'lv-bar', { role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': '100' }, barFill);
  const barText = el('p', 'lv-text');
  const nextHead = el('p', 'next-head');
  const nextName = el('p', 'next-name');
  const nextPic = el('span', 'next-pic-slot');
  const next = el('div', 'next', null, nextPic, el('div', 'next-words', null, nextHead, nextName));
  const lvBox = el('div', 'lv', null, el('div', 'lv-stamp', null, lvWord, lvNum), el('div', 'lv-side', null, bar, barText));
  binder.attr(bar, 'aria-label', (d) => d.stats.title);
  const s1 = section(binder, (d) => d.stats.next, lvBox, next);

  const needRows = NEEDS.map((k) => {
    const labId = nextId('need');
    const label = el('span', 'need-label', { id: labId });
    binder.text(label, (d) => d.needs[k]);
    const segs = Array.from({ length: SEGMENTS }, () => el('span', 'seg'));
    const meter = el('span', 'need-meter', { role: 'meter', 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-labelledby': labId }, ...segs);
    const word = el('span', 'need-word', { 'aria-hidden': 'true' });
    return { k, segs, meter, word, el: el('div', 'need', null, label, meter, word) };
  });
  const s2 = section(binder, (d) => d.stats.needs, el('div', 'needs', null, ...needRows.map((r) => r.el)));

  const day = stat(binder, (d) => d.stats.day);
  const run = stat(binder, (d) => d.stats.run);
  const best = stat(binder, (d) => d.stats.bestRun);
  const egg = el('p', 'egg-note');
  binder.text(egg, (d) => d.stats.egg);
  const meals = stat(binder, (d) => d.stats.meals);
  const washes = stat(binder, (d) => d.stats.washes);
  const games = stat(binder, (d) => d.stats.games);
  const photos = stat(binder, (d) => d.stats.photos);
  const s3 = section(binder, (d) => d.stats.together,
    el('div', 'stats-row', null, day.el, run.el, best.el), egg,
    el('div', 'stats-row stats-row-4', null, meals.el, washes.el, games.el, photos.el));

  const stampGrid = el('div', 'stamps', { role: 'list' });
  const detailName = el('span', 'detail-name');
  const detailHow = el('span', 'detail-how');
  const detailWhen = el('span', 'detail-when');
  const detail = el('p', 'stamp-detail', { 'aria-hidden': 'true' }, detailName, detailHow, detailWhen);
  let shown: StampId = STAMPS[0];
  const stampEls = STAMPS.map((id, i) => {
    const name = el('span', 'stamp-name');
    binder.text(name, (d) => d.stampNames[id]);
    const descId = nextId('stamp');
    const desc = el('span', 'sr-only', { id: descId });
    const b = el('button', 'stamp', { type: 'button', 'aria-describedby': descId, 'data-ink': INKS[i % 3], 'data-stamp': id },
      el('span', 'stamp-art', { style: `--tilt:${((i * 37) % 11) - 5}deg` }, svg(stampArt(id), 'stamp-svg')), name, desc);
    const showMe = () => { shown = id; paintDetail(); };
    b.addEventListener('focus', showMe);
    b.addEventListener('click', showMe);
    b.addEventListener('pointerenter', showMe);
    stampGrid.append(el('div', 'stamp-cell', { role: 'listitem' }, b));
    return { id, b, desc };
  });
  const count = el('span', 'sec-count');
  const s4 = section(binder, (d) => d.stats.stamps, stampGrid, detail);
  s4.el.querySelector('.sec-title')!.append(count);

  const paintDetail = () => {
    const { dict, lang } = cur();
    const when = progress.data.stamps[shown];
    detailName.textContent = dict.stampNames[shown];
    detailHow.textContent = dict.stampHow[shown];
    detailWhen.textContent = when ? fmt(dict.stats.earned, { date: dateText(when, LANG_TAGS[lang]) }) : dict.stats.notYet;
    detail.classList.toggle('earned', !!when);
  };

  const paintNeeds = () => {
    const n = pet.needs;
    const d = cur().dict;
    for (const r of needRows) {
      const v = Math.max(0, Math.min(1, Number.isFinite(n[r.k]) ? n[r.k] : 0));
      const lit = Math.round(v * SEGMENTS);
      r.segs.forEach((s, i) => s.classList.toggle('on', i < lit));
      const t = tier(v);
      r.el.dataset.tier = t;
      const word = d.needStates[r.k][t];
      r.word.textContent = word;
      r.meter.setAttribute('aria-valuenow', String(Math.round(v * 100)));
      r.meter.setAttribute('aria-valuetext', word);
    }
  };

  const paint = () => {
    const { dict: d, lang } = cur();
    const lv = progress.level;
    lvNum.textContent = String(lv);
    const f = progress.fraction;
    barFill.style.transform = `scaleX(${f.toFixed(4)})`;
    bar.setAttribute('aria-valuenow', String(Math.round(f * 100)));
    const tn = progress.toNext;
    const text = lv >= MAX_LEVEL ? d.stats.maxed : fmt(d.stats.toNext, { have: tn.have, need: tn.need });
    barText.textContent = text;
    bar.setAttribute('aria-valuetext', text);
    const u = nextUnlock(lv);
    if (u) {
      next.hidden = false;
      nextHead.textContent = fmt(d.stats.nextBrings, { n: u.level });
      nextName.textContent = unlockName(u, d);
      if (nextPic.dataset.key !== `${u.kind}:${u.id}`) {
        nextPic.dataset.key = `${u.kind}:${u.id}`;
        nextPic.replaceChildren(unlockPic(u, thumbs, 56));
      }
    } else next.hidden = true;
    const data = progress.data;
    const dn = progress.day;
    day.value.textContent = dn > 0 ? String(dn) : '0';
    day.el.hidden = dn <= 0;
    egg.hidden = dn > 0;
    run.value.textContent = String(data.run);
    best.value.textContent = String(data.bestRun);
    meals.value.textContent = String(data.counts.feed);
    washes.value.textContent = String(data.counts.wash);
    games.value.textContent = String(data.counts.play);
    photos.value.textContent = String(data.counts.photo);
    let earned = 0;
    for (const s of stampEls) {
      const when = data.stamps[s.id];
      if (when) earned++;
      s.b.classList.toggle('earned', !!when);
      s.desc.textContent = `${d.stampHow[s.id]} ${when ? fmt(d.stats.earned, { date: dateText(when, LANG_TAGS[lang]) }) : d.stats.notYet}`;
    }
    count.textContent = fmt(d.stats.count, { n: earned, total: STAMPS.length });
    paintDetail();
    paintNeeds();
  };

  binder.run(() => paint());
  const timer = window.setInterval(paintNeeds, 1000);
  const body = el('div', 'pbody pbody-stats', null, s1.el, s2.el, s3.el, s4.el);

  return {
    body, binder,
    title: (d) => d.stats.title,
    focus: () => body.closest('.panel')?.querySelector<HTMLElement>('.panel-title')?.focus({ preventScroll: true }),
    sync: () => undefined,
    progress: paint,
    destroy: () => clearInterval(timer),
  };
}
