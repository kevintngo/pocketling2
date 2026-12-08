import type { LangId } from '../../contract';
import { en, type Dict } from './en';
import { es } from './es';
import { fr } from './fr';
import { de } from './de';
import { pt } from './pt';
import { ja } from './ja';
import { ko } from './ko';
import { zh } from './zh';

export type { Dict };

export const DICTS: Record<LangId, Dict> = { en, es, fr, de, pt, ja, ko, zh };

export const LANG_NAMES: Record<LangId, string> = {
  en: 'English', es: 'Español', fr: 'Français', de: 'Deutsch',
  pt: 'Português', ja: '日本語', ko: '한국어', zh: '中文',
};

export const LANG_TAGS: Record<LangId, string> = {
  en: 'en', es: 'es', fr: 'fr', de: 'de', pt: 'pt-BR', ja: 'ja', ko: 'ko', zh: 'zh-Hans',
};

export const LANG_SEARCH: Record<LangId, string[]> = {
  en: ['english'], es: ['espanol', 'spanish'], fr: ['francais', 'french'], de: ['deutsch', 'german'],
  pt: ['portugues', 'portuguese'], ja: ['nihongo', 'japanese'], ko: ['hangugeo', 'korean'], zh: ['zhongwen', 'chinese'],
};

export const fmt = (s: string, vars: Record<string, string | number>) =>
  s.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m));
