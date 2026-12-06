/**
 * Voice I/O for Saathi.
 *
 * Listening: on-device speech recognition (Android SpeechRecognizer, iOS
 * SFSpeechRecognizer, Chrome Web Speech) through expo-speech-recognition.
 * When a phone has no recognizer for the language, we record the answer and
 * send it to the server (/api/v1/voice/stt), if server speech is configured.
 * Speaking: the phone's text-to-speech voice, or server speech when the phone
 * has no voice for that language.
 */
import {
  createAudioPlayer,
  RecordingPresets,
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
  useAudioRecorder,
} from 'expo-audio';
import * as Speech from 'expo-speech';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Platform } from 'react-native';

import { speechLocale } from '@/i18n';

import { api } from './api';
import { useApp } from './store';
import type { LangCode } from './types';

type SRModule = typeof import('expo-speech-recognition');
let SR: SRModule | null = null;
try {
  // Not in Expo Go: it needs a development build. Everything still works by typing.
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- optional native module, loaded only if present
  SR = require('expo-speech-recognition') as SRModule;
} catch {
  SR = null;
}

export type VoiceError = 'no-speech' | 'not-allowed' | 'unavailable' | 'network' | 'language-not-supported' | 'other';
export type VoiceMode = 'native' | 'server' | 'none';

interface Handlers {
  onPartial?: (text: string) => void;
  onFinal: (text: string) => void;
  onError?: (code: VoiceError) => void;
  onListening?: (on: boolean) => void;
}

interface Session {
  handlers: Handlers;
  finalText: string;
  partial: string;
  error: string | null;
  closed: boolean;
}

let session: Session | null = null;
let endWaiter: (() => void) | null = null;
let listenersReady = false;

export function nativeRecognitionAvailable(): boolean {
  if (!SR) return false;
  try {
    return SR.ExpoSpeechRecognitionModule.isRecognitionAvailable();
  } catch {
    return false;
  }
}

function mapError(code: string | null): VoiceError {
  switch (code) {
    case 'no-speech':
    case 'speech-timeout':
    case 'nomatch':
      return 'no-speech';
    case 'not-allowed':
    case 'service-not-allowed':
      return 'not-allowed';
    case 'network':
      return 'network';
    case 'language-not-supported':
      return 'language-not-supported';
    default:
      return 'other';
  }
}

function joined(...parts: string[]): string {
  return parts.filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();
}

function finishSession() {
  const s = session;
  session = null;
  endWaiter?.();
  endWaiter = null;
  if (!s || s.closed) return;
  s.closed = true;
  s.handlers.onListening?.(false);
  const text = joined(s.finalText, s.partial);
  if (text) s.handlers.onFinal(text);
  else s.handlers.onError?.(s.error ? mapError(s.error) : 'no-speech');
}

function ensureListeners() {
  if (listenersReady || !SR) return;
  listenersReady = true;
  const M = SR.ExpoSpeechRecognitionModule;
  M.addListener('start', () => session?.handlers.onListening?.(true));
  M.addListener('result', (e) => {
    const s = session;
    if (!s || s.closed) return;
    const text = e.results[0]?.transcript?.trim() ?? '';
    if (e.isFinal) {
      s.finalText = joined(s.finalText, text);
      s.partial = '';
      s.handlers.onPartial?.(s.finalText);
    } else {
      s.partial = text;
      s.handlers.onPartial?.(joined(s.finalText, text));
    }
  });
  M.addListener('error', (e) => {
    if (session) session.error = e.error;
  });
  M.addListener('end', finishSession);
}

async function abortNative(): Promise<void> {
  if (!SR || !session) return;
  session.closed = true;
  const ended = new Promise<void>((resolve) => {
    endWaiter = resolve;
    setTimeout(resolve, 500);
  });
  try {
    SR.ExpoSpeechRecognitionModule.abort();
  } catch {
    // ignore
  }
  await ended;
  session = null;
}

async function startNative(lang: LangCode, handlers: Handlers): Promise<boolean> {
  if (!SR) return false;
  ensureListeners();
  const M = SR.ExpoSpeechRecognitionModule;
  const perm = await M.requestPermissionsAsync();
  if (!perm.granted) {
    handlers.onError?.('not-allowed');
    return false;
  }
  if (session) await abortNative();
  session = { handlers, finalText: '', partial: '', error: null, closed: false };
  try {
    M.start({
      lang: speechLocale(lang),
      interimResults: true,
      continuous: false,
      maxAlternatives: 1,
      // Words people say while applying, so the recognizer spells them the way we parse them.
      contextualStrings: ['lakh', 'hazaar', 'crore', 'EMI', 'CIBIL', 'PAN', 'Credit Paisa', 'Saathi', 'kirana'],
    });
  } catch {
    session = null;
    handlers.onError?.('unavailable');
    return false;
  }
  return true;
}

/**
 * Speech input for a screen. `start()` listens once and calls onFinal with what
 * was said; tap again (`stop()`) to finish early.
 */
export function useVoiceInput() {
  const config = useApp((s) => s.config);
  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const [listening, setListening] = useState(false);
  const [partial, setPartial] = useState('');
  const [busy, setBusy] = useState(false);
  const serverRef = useRef<{ handlers: Handlers; lang: LangCode; timer?: ReturnType<typeof setTimeout> } | null>(null);
  const ownsNative = useRef(false);

  const mode: VoiceMode = nativeRecognitionAvailable()
    ? 'native'
    : config?.voice?.server_stt && Platform.OS !== 'web'
      ? 'server'
      : 'none';

  const finishServer = useCallback(async () => {
    const s = serverRef.current;
    if (!s) return;
    serverRef.current = null;
    if (s.timer) clearTimeout(s.timer);
    setListening(false);
    setBusy(true);
    try {
      await recorder.stop();
      const uri = recorder.uri;
      if (!uri) throw new Error('no audio');
      const form = new FormData();
      form.append('audio', { uri, name: 'speech.m4a', type: 'audio/mp4' } as unknown as Blob);
      form.append('language', s.lang);
      const { text } = await api.stt(form);
      if (text?.trim()) s.handlers.onFinal(text.trim());
      else s.handlers.onError?.('no-speech');
    } catch {
      s.handlers.onError?.('network');
    } finally {
      setBusy(false);
      void setAudioModeAsync({ allowsRecording: false });
    }
  }, [recorder]);

  const start = useCallback(
    async (lang: LangCode, handlers: Handlers) => {
      stopSpeaking();
      setPartial('');
      const wrapped: Handlers = {
        onPartial: (t) => {
          setPartial(t);
          handlers.onPartial?.(t);
        },
        onFinal: (t) => {
          ownsNative.current = false;
          setPartial(t);
          handlers.onFinal(t);
        },
        onError: (c) => {
          ownsNative.current = false;
          handlers.onError?.(c);
        },
        onListening: (on) => {
          setListening(on);
          handlers.onListening?.(on);
        },
      };
      if (mode === 'native') {
        ownsNative.current = true;
        const ok = await startNative(lang, wrapped);
        if (ok) setListening(true);
        return ok;
      }
      if (mode === 'server') {
        const perm = await requestRecordingPermissionsAsync();
        if (!perm.granted) {
          handlers.onError?.('not-allowed');
          return false;
        }
        await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
        await recorder.prepareToRecordAsync();
        recorder.record();
        serverRef.current = { handlers: wrapped, lang, timer: setTimeout(() => void finishServer(), 12000) };
        setListening(true);
        return true;
      }
      handlers.onError?.('unavailable');
      return false;
    },
    [mode, recorder, finishServer],
  );

  const stop = useCallback(() => {
    if (serverRef.current) {
      void finishServer();
      return;
    }
    if (SR && session && ownsNative.current) {
      try {
        SR.ExpoSpeechRecognitionModule.stop();
      } catch {
        finishSession();
      }
    }
  }, [finishServer]);

  const cancel = useCallback(() => {
    if (serverRef.current) {
      const s = serverRef.current;
      serverRef.current = null;
      if (s.timer) clearTimeout(s.timer);
      void recorder.stop().catch(() => undefined);
    }
    if (ownsNative.current) {
      ownsNative.current = false;
      void abortNative();
    }
    setListening(false);
  }, [recorder]);

  useEffect(() => () => cancel(), [cancel]);

  return { mode, listening, partial, busy, start, stop, cancel };
}

// ---------------------------------------------------------------- speaking

const voiceCache: Partial<Record<LangCode, boolean>> = {};
let player: ReturnType<typeof createAudioPlayer> | null = null;

async function hasDeviceVoice(lang: LangCode): Promise<boolean> {
  if (voiceCache[lang] !== undefined) return voiceCache[lang]!;
  try {
    const voices = await Speech.getAvailableVoicesAsync();
    const prefix = lang === 'or' ? ['or', 'od'] : [lang];
    // Some platforms return no list at all; then just try speaking.
    const ok = voices.length === 0 || voices.some((v) => prefix.some((p) => v.language?.toLowerCase().startsWith(p)));
    voiceCache[lang] = ok;
    return ok;
  } catch {
    return true;
  }
}

export function stopSpeaking() {
  void Speech.stop();
  if (player) {
    try {
      player.pause();
      player.remove();
    } catch {
      // ignore
    }
    player = null;
  }
}

/** Speak Saathi's reply. Resolves when speech ends (or fails, or is stopped). */
export async function speak(text: string, lang: LangCode, opts: { serverTts?: boolean } = {}): Promise<void> {
  stopSpeaking();
  const clean = text.replace(/[*_#>`]/g, '').replace(/₹/g, ' ₹').trim();
  if (!clean) return;
  const local = await hasDeviceVoice(lang);
  if (!local && opts.serverTts && Platform.OS !== 'ios') {
    try {
      const { audio_base64, mime } = await api.tts(clean.slice(0, 1400), lang);
      await new Promise<void>((resolve) => {
        const p = createAudioPlayer({ uri: `data:${mime};base64,${audio_base64}` });
        player = p;
        const sub = p.addListener('playbackStatusUpdate', (status) => {
          if (status.didJustFinish) {
            sub.remove();
            resolve();
          }
        });
        p.play();
        setTimeout(resolve, 60000);
      });
      return;
    } catch {
      // fall through to the device voice
    }
  }
  await new Promise<void>((resolve) => {
    Speech.speak(clean, {
      language: speechLocale(lang),
      rate: 0.95,
      onDone: () => resolve(),
      onStopped: () => resolve(),
      onError: () => resolve(),
    });
    // Safety net: some engines never fire a callback.
    setTimeout(resolve, Math.min(45000, 3000 + clean.length * 90));
  });
}
