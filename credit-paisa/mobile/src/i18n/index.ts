import { useCallback } from 'react';

import { useApp } from '@/lib/store';
import type { LangCode, Language } from '@/lib/types';

import en, { type StringKey } from './en';
import hi from './hi';
import { bn, gu, kn, ml, mr, or, pa, ta, te } from './regional';

const DICTS: Record<LangCode, Partial<Record<StringKey, string>>> = { en, hi, bn, mr, te, ta, gu, kn, ml, pa, or };

/** Same list as the backend (app/i18n.py), so the picker works before the first network call. */
export const LANGUAGES: Language[] = [
  { code: 'hi', name: 'Hindi', native: 'हिन्दी', speech: 'hi-IN' },
  { code: 'en', name: 'English', native: 'English', speech: 'en-IN' },
  { code: 'bn', name: 'Bengali', native: 'বাংলা', speech: 'bn-IN' },
  { code: 'mr', name: 'Marathi', native: 'मराठी', speech: 'mr-IN' },
  { code: 'te', name: 'Telugu', native: 'తెలుగు', speech: 'te-IN' },
  { code: 'ta', name: 'Tamil', native: 'தமிழ்', speech: 'ta-IN' },
  { code: 'gu', name: 'Gujarati', native: 'ગુજરાતી', speech: 'gu-IN' },
  { code: 'kn', name: 'Kannada', native: 'ಕನ್ನಡ', speech: 'kn-IN' },
  { code: 'ml', name: 'Malayalam', native: 'മലയാളം', speech: 'ml-IN' },
  { code: 'pa', name: 'Punjabi', native: 'ਪੰਜਾਬੀ', speech: 'pa-IN' },
  { code: 'or', name: 'Odia', native: 'ଓଡ଼ିଆ', speech: 'or-IN' },
];

export function speechLocale(lang: LangCode): string {
  return LANGUAGES.find((l) => l.code === lang)?.speech ?? 'hi-IN';
}

export type TFunc = (key: StringKey | string, vars?: Record<string, string | number>) => string;

export function translate(lang: LangCode, key: string, vars?: Record<string, string | number>): string {
  const k = key as StringKey;
  let s = DICTS[lang]?.[k] ?? en[k] ?? key;
  if (vars) for (const [name, value] of Object.entries(vars)) s = s.split(`{${name}}`).join(String(value));
  return s;
}

/** Label for an answer option, e.g. optionLabel('hi', 'loan_purpose', 'agriculture') -> "खेती-किसानी". */
export function optionLabel(lang: LangCode, field: string, value: string): string {
  const key = `opt.${field}.${value}`;
  const s = translate(lang, key);
  return s === key ? value.replace(/_/g, ' ') : s;
}

export function useT(): TFunc {
  const lang = useApp((s) => s.language);
  return useCallback((key, vars) => translate(lang, key, vars), [lang]);
}

export function useLang(): LangCode {
  return useApp((s) => s.language);
}
