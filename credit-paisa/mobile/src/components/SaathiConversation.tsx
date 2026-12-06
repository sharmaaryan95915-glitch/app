import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, TextInput, View, type ScrollViewInstance } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Emblem } from '@/components/Logo';
import { type MicState, MicButton } from '@/components/MicButton';
import { Banner, Button, Chip, Icon, IconButton, ProgressBar, Row, tap, Txt } from '@/components/ui';
import { LANGUAGES, optionLabel, useLang, useT } from '@/i18n';
import { track } from '@/lib/analytics';
import { api, ApiError } from '@/lib/api';
import { inr, inrShort } from '@/lib/format';
import { registerForPush } from '@/lib/push';
import { useApp } from '@/lib/store';
import { colors, fonts, radius, shadow } from '@/lib/theme';
import type { AgentCard, AgentTurnResponse, Application, QuickReply } from '@/lib/types';
import { speak, stopSpeaking, useVoiceInput, type VoiceError } from '@/lib/voice';

type Msg = { id: string; role: 'saathi' | 'user' | 'staff'; text: string; mode?: 'voice' | 'text' | 'tap' };
type Phase = 'booting' | 'idle' | 'listening' | 'thinking' | 'speaking';
type SendBody = {
  text?: string;
  selected?: Record<string, unknown>;
  event?: 'start' | 'resume';
  input_mode: 'voice' | 'text';
  label?: string;
  tapped?: boolean;
};

let msgSeq = 0;
const mid = () => `m${++msgSeq}`;

/**
 * Saathi, the loan assistant. One engine, two faces:
 *  - mode "voice": the customer speaks, Saathi answers aloud and listens again
 *    (hands-free loop: listen -> think -> speak -> listen);
 *  - mode "chat": the same conversation by typing, with a mic for dictation.
 * Saathi fills the application, takes consent, shows offers, raises tickets,
 * and hands over to a Credit Paisa expert when staff take the conversation.
 */
export function SaathiConversation({ mode }: { mode: 'voice' | 'chat' }) {
  const t = useT();
  const lang = useLang();
  const params = useLocalSearchParams<{ purpose?: string }>();
  const config = useApp((s) => s.config);
  const handsFree = useApp((s) => s.handsFree);
  const voice = useVoiceInput();
  const isChat = mode === 'chat';

  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [phase, setPhase] = useState<Phase>('booting');
  const [chips, setChips] = useState<QuickReply[]>([]);
  const [card, setCard] = useState<AgentCard | null>(null);
  const [app, setApp] = useState<Application | null>(useApp.getState().activeApp);
  const [typing, setTyping] = useState(isChat || voice.mode === 'none');
  const [muted, setMuted] = useState(isChat);
  const [draft, setDraft] = useState('');
  const [notice, setNotice] = useState<string | null>(!isChat && voice.mode === 'none' ? t('voice.unavailable') : null);
  const [humanActive, setHumanActive] = useState(false);

  // Async continuations (after speaking, after a network turn) read the latest values from refs.
  const alive = useRef(true);
  const conversationId = useRef<string | null>(null);
  const seenIds = useRef<Set<string>>(new Set());
  const askedPush = useRef(false);
  const scroller = useRef<ScrollViewInstance>(null);
  const live = useRef({ handsFree, typing, muted, humanActive });
  live.current = { handsFree, typing, muted, humanActive };

  const add = (m: Omit<Msg, 'id'>) => setMsgs((list) => [...list, { ...m, id: mid() }]);

  async function listen(dictate = false) {
    if (!alive.current || voice.mode === 'none') {
      if (voice.mode === 'none') setNotice(t('voice.unavailable'));
      return;
    }
    setNotice(null);
    setPhase('listening');
    const ok = await voice.start(lang, {
      onFinal: (text) => {
        if (dictate) {
          setDraft((d) => (d ? `${d} ${text}` : text));
          setPhase('idle');
        } else void send({ text, input_mode: 'voice' });
      },
      onError: (code: VoiceError) => {
        if (!alive.current) return;
        setPhase('idle');
        if (code === 'no-speech') setNotice(t('voice.no_speech'));
        else if (code === 'not-allowed') setNotice(t('voice.permission'));
        else if (code === 'unavailable' || code === 'language-not-supported') {
          setNotice(t('voice.unavailable'));
          setTyping(true);
        } else setNotice(t('common.error_generic'));
      },
    });
    if (!ok && alive.current) setPhase('idle');
  }

  async function handle(res: AgentTurnResponse, silent: boolean) {
    if (!alive.current) return;
    conversationId.current = res.conversation.id;
    setApp(res.application);
    useApp.getState().setActiveApp(res.application);
    const r = res.reply;
    const human = r.human_active || res.conversation.status === 'human';
    setHumanActive(human);
    setChips(r.card?.type === 'consent' ? [] : r.quick_replies);
    setCard(r.card);
    if (r.text) add({ role: 'saathi', text: r.text });
    if (!askedPush.current && res.application.progress_pct >= 20) {
      askedPush.current = true;
      void registerForPush();
    }
    if (silent || !r.speak || live.current.muted) {
      setPhase('idle');
      return;
    }
    setPhase('speaking');
    await speak(r.speak, lang, { serverTts: config?.voice?.server_tts });
    if (!alive.current) return;
    if (live.current.muted) {
      setPhase('idle');
      return;
    }
    const milestone = !!r.card && r.card.type !== 'consent';
    const { handsFree: hf, typing: ty } = live.current;
    if (!isChat && hf && !ty && !milestone && !human) void listen();
    else setPhase('idle');
  }

  async function send(body: SendBody, silent = false): Promise<AgentTurnResponse | null> {
    if (body.text || body.label) add({ role: 'user', text: body.label ?? body.text ?? '', mode: body.tapped ? 'tap' : body.input_mode });
    setChips([]);
    setNotice(null);
    setPhase('thinking');
    try {
      const res = await api.agentTurn({
        conversation_id: conversationId.current,
        application_id: useApp.getState().activeApp?.id ?? null,
        channel: isChat ? 'chat' : 'voice',
        text: body.text,
        selected: body.selected,
        event: body.event,
        input_mode: body.input_mode,
        language: lang,
      });
      track('saathi_turn', { mode, input: body.input_mode, event: body.event ?? null, tapped: !!body.selected });
      await handle(res, silent);
      return res;
    } catch (e) {
      if (!alive.current) return null;
      const err = e as ApiError;
      setPhase('idle');
      setNotice(err.isNetwork ? t('common.error_network') : err.message || t('common.error_generic'));
      return null;
    }
  }

  // Open the conversation: resume an application in progress, or start fresh.
  useEffect(() => {
    alive.current = true;
    const active = useApp.getState().activeApp;
    const resuming = !!active && active.progress_pct > 0 && ['draft', 'in_progress', 'offers_ready', 'no_offers'].includes(active.status);
    (async () => {
      track('saathi_opened', { mode, resuming, purpose: params.purpose ?? null, voice: voice.mode });
      if (params.purpose && !resuming) {
        const first = await send({ event: 'start', input_mode: 'voice' }, true);
        if (first)
          await send({
            selected: { field: 'loan_purpose', value: params.purpose },
            input_mode: 'text',
            label: optionLabel(lang, 'loan_purpose', params.purpose),
            tapped: true,
          });
      } else {
        await send({ event: resuming ? 'resume' : 'start', input_mode: isChat ? 'text' : 'voice' });
      }
    })();
    return () => {
      alive.current = false;
      stopSpeaking();
      voice.cancel();
    };
    // Runs once per screen visit.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // While a Credit Paisa expert has the conversation, poll for their messages.
  useEffect(() => {
    if (!humanActive || !conversationId.current) return;
    let stopped = false;
    const id = conversationId.current;
    const poll = async (initial: boolean) => {
      try {
        const { conversation, messages } = await api.conversation(id);
        if (stopped) return;
        for (const m of messages) {
          if (seenIds.current.has(m.id)) continue;
          seenIds.current.add(m.id);
          if (!initial && m.role === 'staff') {
            add({ role: 'staff', text: m.text });
            if (!live.current.muted) void speak(m.text, lang, { serverTts: config?.voice?.server_tts });
          }
        }
        if (conversation.status === 'bot') setHumanActive(false);
      } catch {
        // try again on the next tick
      }
    };
    void poll(true);
    const timer = setInterval(() => void poll(false), 5000);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [humanActive]);

  useEffect(() => {
    const id = setTimeout(() => scroller.current?.scrollToEnd({ animated: true }), 80);
    return () => clearTimeout(id);
  }, [msgs, card, voice.partial, chips]);

  const onMic = () => {
    if (phase === 'listening') return voice.stop();
    if (phase === 'speaking') {
      stopSpeaking();
      return void listen();
    }
    if (phase === 'idle') return void listen();
  };

  /** Chip text: consent, yes/no, an amount or months, or a translated option. */
  const chipLabel = (q: QuickReply) => {
    if ('action' in q) return t(`opt.consent.${q.value}`);
    if (typeof q.value === 'boolean') return t(q.value ? 'common.yes' : 'common.no');
    if (typeof q.value === 'number') return q.field === 'tenure_months' ? t('common.months', { n: q.value }) : inrShort(q.value).replace('.0K', 'K');
    return optionLabel(lang, q.field, q.value);
  };

  const onChip = (q: QuickReply) => {
    stopSpeaking();
    voice.cancel();
    void send({ selected: q as unknown as Record<string, unknown>, input_mode: 'text', label: chipLabel(q), tapped: true });
  };

  const sendDraft = () => {
    const text = draft.trim();
    if (!text || phase === 'thinking') return;
    setDraft('');
    stopSpeaking();
    void send({ text, input_mode: 'text' });
  };

  const micState: MicState =
    phase === 'booting' || phase === 'thinking' ? 'thinking' : phase === 'listening' ? 'listening' : phase === 'speaking' ? 'speaking' : 'idle';
  const status =
    phase === 'listening'
      ? t('voice.listening')
      : phase === 'thinking' || phase === 'booting'
        ? t('voice.thinking')
        : phase === 'speaking'
          ? t('voice.speaking')
          : t('voice.tap_to_speak');
  const langMeta = LANGUAGES.find((l) => l.code === lang);

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }} edges={['top', 'bottom']}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        {/* Header */}
        <View style={styles.header}>
          <IconButton icon={isChat ? 'arrow-left' : 'close'} label={t('common.close')} onPress={() => (router.canGoBack() ? router.back() : router.replace('/home'))} />
          <View style={{ flex: 1 }}>
            <Txt v="h2" numberOfLines={1}>
              {t(isChat ? 'chat.title' : 'voice.title')}
            </Txt>
            <Row gap={6}>
              <View style={[styles.dot, { backgroundColor: humanActive ? colors.green : colors.saffron }]} />
              <Txt v="caption">{humanActive ? t('chat.staff') : `${langMeta?.native ?? ''} · AI`}</Txt>
            </Row>
          </View>
          <IconButton
            icon={muted ? 'volume-off' : 'volume-high'}
            label={t(muted ? 'voice.unmute' : 'voice.mute')}
            onPress={() => {
              if (!muted) stopSpeaking();
              setMuted((m) => !m);
            }}
          />
          {!isChat ? (
            <IconButton
              icon={typing ? 'microphone-outline' : 'keyboard-outline'}
              label={t('voice.type_instead')}
              onPress={() => {
                voice.cancel();
                stopSpeaking();
                setPhase('idle');
                setTyping((v) => !v || voice.mode === 'none');
              }}
            />
          ) : null}
        </View>
        {app && app.progress_pct > 0 ? (
          <View style={{ paddingHorizontal: 20, paddingBottom: 8 }}>
            <Row style={{ justifyContent: 'space-between', marginBottom: 6 }}>
              <Txt v="caption" style={{ fontFamily: fonts.bodySemi }}>
                {t(`step.${app.current_step}`)}
              </Txt>
              <Txt v="caption">{t('voice.progress', { pct: app.progress_pct })}</Txt>
            </Row>
            <ProgressBar pct={app.progress_pct} height={6} />
          </View>
        ) : null}

        {/* Transcript */}
        <ScrollView ref={scroller} style={{ flex: 1 }} contentContainerStyle={{ padding: 16, gap: 12 }} keyboardShouldPersistTaps="handled">
          {humanActive ? (
            <Banner tone="success" icon="account-tie-voice-outline">
              {t('voice.human_joined')}
            </Banner>
          ) : null}
          {msgs.map((m) => (
            <Bubble key={m.id} msg={m} onReplay={() => void speak(m.text, lang, { serverTts: config?.voice?.server_tts })} />
          ))}
          {phase === 'thinking' || phase === 'booting' ? <TypingDots /> : null}
          {card ? <CardView card={card} app={app} onConsent={(yes) => onChip({ action: 'consent', value: yes ? 'yes' : 'no' })} /> : null}
          {phase === 'listening' && voice.partial ? (
            <View style={[styles.bubble, styles.user, { opacity: 0.7 }]}>
              <Txt v="body" color={colors.ink}>
                {voice.partial}…
              </Txt>
            </View>
          ) : null}
        </ScrollView>

        {/* Controls */}
        <View style={styles.controls}>
          {notice ? (
            <Banner tone="warning" style={{ marginBottom: 10 }}>
              {notice}
            </Banner>
          ) : null}
          {chips.length ? (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 8, paddingBottom: 10 }}>
              {chips.map((q) => (
                <Chip key={'action' in q ? `c-${q.value}` : `${q.field}-${String(q.value)}`} label={chipLabel(q)} onPress={() => onChip(q)} />
              ))}
            </ScrollView>
          ) : null}
          {typing ? (
            <Row gap={8}>
              {isChat && voice.mode !== 'none' ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={t('form.mic_hint')}
                  onPress={() => {
                    tap();
                    if (phase === 'listening') voice.stop();
                    else void listen(true);
                  }}
                  style={[styles.roundBtn, { backgroundColor: phase === 'listening' ? colors.saffron : colors.saffronSoft }]}
                >
                  <Icon name={phase === 'listening' ? 'stop' : 'microphone'} color={phase === 'listening' ? '#fff' : colors.saffronDark} />
                </Pressable>
              ) : null}
              <TextInput
                value={draft}
                onChangeText={setDraft}
                placeholder={phase === 'listening' ? t('voice.listening') : t(isChat ? 'chat.placeholder' : 'voice.type_placeholder')}
                placeholderTextColor={colors.faint}
                onSubmitEditing={sendDraft}
                returnKeyType="send"
                style={styles.textBox}
                accessibilityLabel={t('chat.placeholder')}
              />
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t('common.send')}
                onPress={() => {
                  tap();
                  sendDraft();
                }}
                disabled={phase === 'thinking' || !draft.trim()}
                style={[styles.roundBtn, { backgroundColor: colors.saffron }, (phase === 'thinking' || !draft.trim()) && { opacity: 0.5 }]}
              >
                <Icon name="send" color="#fff" />
              </Pressable>
            </Row>
          ) : (
            <View style={{ alignItems: 'center' }}>
              <Txt v="smallStrong" color={phase === 'listening' ? colors.saffronDark : colors.muted} style={{ marginBottom: -12 }}>
                {status}
              </Txt>
              <MicButton state={micState} onPress={onMic} label={status} size={84} />
              <Pressable
                onPress={() => void useApp.getState().setHandsFree(!handsFree)}
                accessibilityRole="switch"
                accessibilityState={{ checked: handsFree }}
                style={{ marginTop: -14 }}
                hitSlop={8}
              >
                <Row gap={6}>
                  <Icon name={handsFree ? 'checkbox-marked' : 'checkbox-blank-outline'} size={18} color={handsFree ? colors.saffronDark : colors.faint} />
                  <Txt v="caption">{t('voice.hands_free')}</Txt>
                </Row>
              </Pressable>
            </View>
          )}
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

function TypingDots() {
  return (
    <Row gap={8} style={{ alignItems: 'center' }}>
      <Emblem size={32} />
      <View style={[styles.bubble, styles.saathi, { flexDirection: 'row', gap: 5, paddingVertical: 14 }]}>
        {[0.35, 0.6, 0.85].map((o) => (
          <View key={o} style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: colors.ink, opacity: o }} />
        ))}
      </View>
    </Row>
  );
}

function Bubble({ msg, onReplay }: { msg: Msg; onReplay: () => void }) {
  const t = useT();
  if (msg.role === 'user')
    return (
      <View style={[styles.bubble, styles.user]}>
        <Txt v="body" color={colors.ink}>
          {msg.text}
        </Txt>
        <Icon name={msg.mode === 'voice' ? 'microphone' : msg.mode === 'tap' ? 'gesture-tap' : 'keyboard-outline'} size={14} color={colors.saffronDark} style={{ alignSelf: 'flex-end', marginTop: 2 }} />
      </View>
    );
  const staff = msg.role === 'staff';
  return (
    <Row gap={8} style={{ alignItems: 'flex-start', maxWidth: '92%' }}>
      {staff ? (
        <View style={styles.staffAvatar}>
          <Icon name="account-tie-voice-outline" size={18} color="#fff" />
        </View>
      ) : (
        <Emblem size={32} />
      )}
      <View style={[styles.bubble, styles.saathi, staff && { backgroundColor: colors.greenSoft }]}>
        {staff ? (
          <Txt v="caption" color={colors.green} style={{ fontFamily: fonts.bodyBold }}>
            {t('chat.staff')}
          </Txt>
        ) : null}
        <Txt v="body">{msg.text}</Txt>
        {!staff ? (
          <Pressable onPress={onReplay} hitSlop={8} accessibilityRole="button" accessibilityLabel={t('voice.replay')} style={{ alignSelf: 'flex-start', marginTop: 4 }}>
            <Row gap={4}>
              <Icon name="volume-high" size={15} color={colors.saffronDark} />
              <Txt v="caption" color={colors.saffronDark}>
                {t('voice.replay')}
              </Txt>
            </Row>
          </Pressable>
        ) : null}
      </View>
    </Row>
  );
}

function CardView({ card, app, onConsent }: { card: AgentCard; app: Application | null; onConsent: (yes: boolean) => void }) {
  const t = useT();
  if (card.type === 'consent')
    return (
      <View style={[styles.card, { borderColor: colors.ink }]}>
        <Row gap={10}>
          <Icon name="shield-account-outline" size={26} color={colors.ink} />
          <Txt v="h3" style={{ flex: 1 }}>
            {t('voice.consent_card')}
          </Txt>
        </Row>
        <Txt v="small">{t('voice.consent_card_sub')}</Txt>
        <Row gap={10}>
          <Button title={t('voice.consent_agree')} icon="check" size="md" style={{ flex: 1.3 }} onPress={() => onConsent(true)} />
          <Button title={t('voice.consent_decline')} variant="outline" size="md" style={{ flex: 1 }} onPress={() => onConsent(false)} />
        </Row>
      </View>
    );
  if (card.type === 'offers')
    return (
      <View style={[styles.card, { borderColor: colors.green, backgroundColor: colors.greenSoft }]}>
        <Row gap={12}>
          <View style={styles.cardIcon}>
            <Icon name="hand-coin-outline" size={28} color="#fff" />
          </View>
          <View style={{ flex: 1 }}>
            <Txt v="h2" color={colors.green}>
              {t('voice.offers_card', { n: card.count ?? 0 })}
            </Txt>
            <Txt v="small">{t('voice.offers_card_sub', { amount: inr(card.best_amount) })}</Txt>
          </View>
        </Row>
        <Button title={t('voice.view_offers')} iconRight="arrow-right" onPress={() => app && router.replace(`/offers/${app.id}`)} />
      </View>
    );
  if (card.type === 'no_offers')
    return (
      <View style={styles.card}>
        <Txt v="h3">{t('voice.no_offers')}</Txt>
        <Txt v="small">{t('voice.no_offers_sub')}</Txt>
        <Row gap={10}>
          <Button title={t('offers.change_details')} variant="outline" size="md" style={{ flex: 1 }} onPress={() => router.replace('/apply/loan')} />
          <Button title={t('offers.talk_team')} size="md" style={{ flex: 1 }} onPress={() => router.replace('/tickets/new')} />
        </Row>
      </View>
    );
  return (
    <View style={[styles.card, { borderColor: colors.saffron }]}>
      <Row gap={10}>
        <Icon name="clipboard-text-clock-outline" size={24} color={colors.saffronDark} />
        <Txt v="h3">{t('voice.ticket_card')}</Txt>
      </Row>
      {card.ref ? <Txt v="small">{t('voice.ticket_ref', { ref: card.ref })}</Txt> : null}
      <Button title={t('help.my_tickets')} variant="outline" size="md" onPress={() => router.replace('/help')} />
    </View>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 16, paddingVertical: 8 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  bubble: { paddingHorizontal: 14, paddingVertical: 10, borderRadius: 18, maxWidth: '86%' },
  saathi: { backgroundColor: '#fff', borderTopLeftRadius: 6, flexShrink: 1, ...shadow.card },
  user: { alignSelf: 'flex-end', backgroundColor: colors.saffronSoft, borderTopRightRadius: 6 },
  staffAvatar: { width: 32, height: 32, borderRadius: 10, backgroundColor: colors.green, alignItems: 'center', justifyContent: 'center' },
  card: { backgroundColor: '#fff', borderRadius: radius.lg, borderWidth: 2, borderColor: colors.line, padding: 16, gap: 12 },
  cardIcon: { width: 52, height: 52, borderRadius: 16, backgroundColor: colors.green, alignItems: 'center', justifyContent: 'center' },
  controls: { paddingHorizontal: 16, paddingTop: 8, paddingBottom: 6, borderTopWidth: 1, borderTopColor: colors.line, backgroundColor: colors.bg },
  textBox: {
    flex: 1,
    height: 52,
    borderRadius: radius.md,
    borderWidth: 1.5,
    borderColor: colors.lineCool,
    backgroundColor: '#fff',
    paddingHorizontal: 16,
    fontFamily: fonts.bodyMedium,
    fontSize: 16,
    color: colors.text,
  },
  roundBtn: { width: 52, height: 52, borderRadius: 26, alignItems: 'center', justifyContent: 'center' },
});
