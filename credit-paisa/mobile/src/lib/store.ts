import Constants from 'expo-constants';
import * as Crypto from 'expo-crypto';
import * as Device from 'expo-device';
import { getLocales } from 'expo-localization';
import { Platform } from 'react-native';
import { create } from 'zustand';

import { api, setAuthToken, setUnauthorizedHandler } from './api';
import { prefs, secure } from './storage';
import type { AppConfig, Application, Customer, LangCode, Session } from './types';

const SUPPORTED: LangCode[] = ['en', 'hi', 'bn', 'mr', 'te', 'ta', 'gu', 'kn', 'ml', 'pa', 'or'];
const OPEN_STATUSES = ['draft', 'in_progress', 'offers_ready', 'no_offers'];

function deviceLanguage(): LangCode {
  try {
    const code = getLocales()[0]?.languageCode as LangCode | undefined;
    if (code && SUPPORTED.includes(code) && code !== 'en') return code;
  } catch {
    // ignore
  }
  return 'hi';
}

interface AppState {
  ready: boolean;
  language: LangCode;
  languageChosen: boolean;
  onboarded: boolean;
  deviceId: string;
  token: string | null;
  customer: Customer | null;
  config: AppConfig | null;
  /** The application the home screen, voice and form journeys continue. */
  activeApp: Application | null;
  pendingResume: string | null;
  handsFree: boolean;

  hydrate: () => Promise<void>;
  setLanguage: (lang: LangCode) => Promise<void>;
  markOnboarded: () => Promise<void>;
  setSession: (s: Session) => Promise<void>;
  setCustomer: (c: Customer) => void;
  logout: () => Promise<void>;
  loadConfig: () => Promise<void>;
  setActiveApp: (a: Application | null) => void;
  refreshActiveApp: () => Promise<Application | null>;
  setPendingResume: (token: string | null) => void;
  setHandsFree: (v: boolean) => Promise<void>;
}

export const useApp = create<AppState>((set, get) => ({
  ready: false,
  language: 'hi',
  languageChosen: false,
  onboarded: false,
  deviceId: '',
  token: null,
  customer: null,
  config: null,
  activeApp: null,
  pendingResume: null,
  handsFree: true,

  async hydrate() {
    const [lang, chosen, onboarded, deviceId, token, customer, config, handsFree] = await Promise.all([
      prefs.get<LangCode | null>('cp.language', null),
      prefs.get<boolean>('cp.languageChosen', false),
      prefs.get<boolean>('cp.onboarded', false),
      prefs.get<string | null>('cp.deviceId', null),
      secure.get('cp.token'),
      prefs.get<Customer | null>('cp.customer', null),
      prefs.get<AppConfig | null>('cp.config', null),
      prefs.get<boolean>('cp.handsFree', true),
    ]);
    const id = deviceId ?? Crypto.randomUUID();
    if (!deviceId) await prefs.set('cp.deviceId', id);
    setAuthToken(token);
    setUnauthorizedHandler(() => {
      void get().logout();
    });
    set({
      language: lang ?? deviceLanguage(),
      languageChosen: chosen,
      onboarded,
      deviceId: id,
      token,
      customer,
      config,
      handsFree,
      ready: true,
    });
    void get().loadConfig();
    void api
      .install({
        device_id: id,
        platform: Platform.OS === 'ios' ? 'ios' : Platform.OS === 'web' ? 'web' : 'android',
        app_version: Constants.expoConfig?.version ?? '1.0.0',
        os_version: Device.osVersion ?? undefined,
        device_model: Device.modelName ?? undefined,
        language: lang ?? deviceLanguage(),
      })
      .catch(() => undefined);
    if (token) {
      api
        .me()
        .then(({ customer: c }) => get().setCustomer(c))
        .catch(() => undefined);
      void get().refreshActiveApp();
    }
  },

  async setLanguage(lang) {
    set({ language: lang, languageChosen: true });
    await Promise.all([prefs.set('cp.language', lang), prefs.set('cp.languageChosen', true)]);
    if (get().token) api.updateMe({ language: lang }).catch(() => undefined);
  },

  async markOnboarded() {
    set({ onboarded: true });
    await prefs.set('cp.onboarded', true);
  },

  async setSession({ token, customer }) {
    setAuthToken(token);
    set({ token, customer });
    await Promise.all([secure.set('cp.token', token), prefs.set('cp.customer', customer)]);
    void get().refreshActiveApp();
  },

  setCustomer(customer) {
    set({ customer });
    void prefs.set('cp.customer', customer);
  },

  async logout() {
    setAuthToken(null);
    set({ token: null, customer: null, activeApp: null });
    await Promise.all([secure.set('cp.token', null), prefs.set('cp.customer', null)]);
  },

  async loadConfig() {
    try {
      const config = await api.config();
      set({ config });
      await prefs.set('cp.config', config);
    } catch {
      // keep the cached copy
    }
  },

  setActiveApp(activeApp) {
    set({ activeApp });
  },

  async refreshActiveApp() {
    if (!get().token) return null;
    try {
      const { applications } = await api.applications();
      const active = applications.find((a) => OPEN_STATUSES.includes(a.status)) ?? null;
      set({ activeApp: active });
      return active;
    } catch {
      return get().activeApp;
    }
  },

  setPendingResume(pendingResume) {
    set({ pendingResume });
  },

  async setHandsFree(v) {
    set({ handsFree: v });
    await prefs.set('cp.handsFree', v);
  },
}));
