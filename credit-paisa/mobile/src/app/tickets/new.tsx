import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, TextInput, View } from 'react-native';

import { Banner, Button, Chip, Field, Header, Icon, Input, Row, Screen, Txt, tap } from '@/components/ui';
import { useLang, useT } from '@/i18n';
import { track } from '@/lib/analytics';
import { api, ApiError } from '@/lib/api';
import { colors, fonts, radius } from '@/lib/theme';
import type { Ticket } from '@/lib/types';
import { useVoiceInput } from '@/lib/voice';

const CATEGORIES: { key: Ticket['category']; icon: string }[] = [
  { key: 'query', icon: 'help-circle-outline' },
  { key: 'complaint', icon: 'alert-octagon-outline' },
  { key: 'lender_issue', icon: 'bank-outline' },
  { key: 'technical', icon: 'cellphone-cog' },
  { key: 'data_privacy', icon: 'shield-account-outline' },
  { key: 'grievance', icon: 'scale-balance' },
];

/** Raise a query, complaint or grievance. The description can be spoken. */
export default function NewTicket() {
  const t = useT();
  const lang = useLang();
  const params = useLocalSearchParams<{ appId?: string; ref?: string; category?: string }>();
  const voice = useVoiceInput();
  const [category, setCategory] = useState<Ticket['category']>(
    CATEGORIES.some((c) => c.key === params.category) ? (params.category as Ticket['category']) : params.appId ? 'lender_issue' : 'query',
  );
  const [subject, setSubject] = useState('');
  const [description, setDescription] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const listening = voice.listening;

  const dictate = async () => {
    if (listening) return voice.stop();
    setError(null);
    const ok = await voice.start(lang, {
      onFinal: (text) => setDescription((d) => (d ? `${d} ${text}` : text)),
      onError: (code) => setError(code === 'not-allowed' ? t('voice.permission') : code === 'no-speech' ? t('voice.no_speech') : t('voice.unavailable')),
    });
    if (!ok && voice.mode === 'none') setError(t('voice.unavailable'));
  };

  const submit = async () => {
    if (!subject.trim() || !description.trim()) return setError(t('form.required_missing'));
    setBusy(true);
    setError(null);
    try {
      const { ticket } = await api.createTicket({
        category,
        subject: subject.trim(),
        description: description.trim(),
        application_id: params.appId ?? null,
      });
      track('ticket_created', { category });
      router.replace({ pathname: '/tickets/[id]', params: { id: ticket.id, created: '1' } });
    } catch (e) {
      const err = e as ApiError;
      setError(err.isNetwork ? t('common.error_network') : err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen
      edges={['top', 'bottom']}
      header={<Header title={t('ticket.new_title')} subtitle={params.ref ? t('ticket.linked', { ref: params.ref }) : t('help.subtitle')} />}
      footer={
        <View style={styles.footer}>
          <Button title={t('common.submit')} icon="send" onPress={submit} loading={busy} disabled={!subject.trim() || !description.trim()} />
        </View>
      }
    >
      <Field label={t('ticket.category')}>
        <Row wrap gap={8}>
          {CATEGORIES.map((c) => (
            <Chip key={c.key} label={t(`ticket.cat.${c.key}`)} icon={c.icon} selected={category === c.key} onPress={() => setCategory(c.key)} />
          ))}
        </Row>
      </Field>
      <Field label={t('ticket.subject')}>
        <Input value={subject} onChangeText={setSubject} placeholder={t('ticket.subject_placeholder')} maxLength={120} />
      </Field>
      <Field
        label={t('ticket.description')}
        right={
          voice.mode !== 'none' ? (
            <Pressable
              onPress={() => {
                tap();
                void dictate();
              }}
              style={[styles.mic, listening && { backgroundColor: colors.saffron }]}
              accessibilityRole="button"
              accessibilityLabel={t('form.mic_hint')}
            >
              <Icon name={listening ? 'stop' : 'microphone'} size={20} color={listening ? '#fff' : colors.saffronDark} />
            </Pressable>
          ) : undefined
        }
      >
        <TextInput
          value={description}
          onChangeText={setDescription}
          placeholder={listening ? t('voice.listening') : t('ticket.description_placeholder')}
          placeholderTextColor={colors.faint}
          multiline
          textAlignVertical="top"
          maxLength={4000}
          style={styles.area}
        />
      </Field>
      {error ? <Banner tone="danger">{error}</Banner> : null}
      <Txt v="caption" style={{ marginTop: 14 }}>
        {t('common.safety')}
      </Txt>
    </Screen>
  );
}

const styles = StyleSheet.create({
  mic: { width: 40, height: 40, borderRadius: 20, backgroundColor: colors.saffronSoft, alignItems: 'center', justifyContent: 'center' },
  area: {
    minHeight: 140,
    borderRadius: radius.md,
    borderWidth: 1.5,
    borderColor: colors.lineCool,
    backgroundColor: '#fff',
    padding: 14,
    fontFamily: fonts.body,
    fontSize: 16,
    color: colors.text,
  },
  footer: { paddingHorizontal: 20, paddingTop: 10, paddingBottom: 14, borderTopWidth: 1, borderTopColor: colors.line, backgroundColor: colors.bg },
});
