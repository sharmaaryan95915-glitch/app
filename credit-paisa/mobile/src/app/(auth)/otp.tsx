import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, TextInput, type TextInputInstance, View } from 'react-native';

import { Banner, Button, CheckRow, Header, Row, Screen, Txt } from '@/components/ui';
import { useLang, useT } from '@/i18n';
import { track } from '@/lib/analytics';
import { api, ApiError } from '@/lib/api';
import { useApp } from '@/lib/store';
import { colors, fonts, radius } from '@/lib/theme';

/** Step 4: enter the 6-digit OTP. Auto-submits on the last digit. */
export default function Otp() {
  const t = useT();
  const lang = useLang();
  const p = useLocalSearchParams<{
    channel: 'sms' | 'whatsapp' | 'email';
    dest: string;
    masked: string;
    resend?: string;
    dev?: string;
    purpose?: 'login' | 'resume';
    token?: string;
    next?: string;
  }>();
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [wait, setWait] = useState(Number(p.resend ?? 30));
  const [optIn, setOptIn] = useState(p.channel === 'whatsapp');
  const [devCode, setDevCode] = useState(p.dev || '');
  const input = useRef<TextInputInstance>(null);
  const isEmail = p.channel === 'email';

  useEffect(() => {
    const id = setInterval(() => setWait((w) => (w > 0 ? w - 1 : 0)), 1000);
    return () => clearInterval(id);
  }, []);

  const verify = async (value = code) => {
    if (value.length !== 6 || busy) return;
    setBusy(true);
    setError(null);
    try {
      const session = await api.verifyOtp({
        code: value,
        phone: !isEmail && p.purpose !== 'resume' ? p.dest : undefined,
        email: isEmail && p.purpose !== 'resume' ? p.dest : undefined,
        purpose: p.purpose ?? 'login',
        resume_token: p.token,
        device_id: useApp.getState().deviceId,
        language: lang,
        whatsapp_opt_in: !isEmail && optIn,
      });
      await useApp.getState().setSession(session);
      track('login_success', { channel: p.channel, purpose: p.purpose ?? 'login' });
      router.replace((p.next as never) || '/home');
    } catch (e) {
      const err = e as ApiError;
      setCode('');
      setError(err.status === 429 ? t('otp.too_many', { s: err.retryAfter ?? 60 }) : err.isNetwork ? t('common.error_network') : err.message);
      input.current?.focus();
    } finally {
      setBusy(false);
    }
  };

  const resend = async () => {
    setError(null);
    try {
      const res = await api.requestOtp({
        channel: p.channel,
        phone: !isEmail && p.purpose !== 'resume' ? p.dest : undefined,
        email: isEmail && p.purpose !== 'resume' ? p.dest : undefined,
        purpose: p.purpose === 'resume' ? 'resume' : 'login',
        resume_token: p.token,
        language: lang,
      });
      setWait(res.resend_in);
      setDevCode(res.dev_code ?? '');
    } catch (e) {
      const err = e as ApiError;
      if (err.retryAfter) setWait(err.retryAfter);
      setError(err.isNetwork ? t('common.error_network') : err.message);
    }
  };

  return (
    <Screen header={<Header />}>
      <Txt v="h1">{t('otp.title')}</Txt>
      <Row gap={8} style={{ marginTop: 4 }}>
        <Txt v="small">{t('otp.sent_to', { dest: p.masked })}</Txt>
        {p.purpose !== 'resume' ? (
          <Pressable onPress={() => router.back()} hitSlop={8}>
            <Txt v="smallStrong" color={colors.saffronDark}>
              {t('otp.change')}
            </Txt>
          </Pressable>
        ) : null}
      </Row>

      <Pressable onPress={() => input.current?.focus()} style={styles.boxes} accessibilityLabel={t('otp.title')}>
        {Array.from({ length: 6 }).map((_, i) => {
          const filled = code[i];
          const active = i === code.length && !busy;
          return (
            <View key={i} style={[styles.box, filled && styles.boxFilled, active && styles.boxActive, error && styles.boxError]}>
              <Txt v="h1" style={{ fontFamily: fonts.heading, fontSize: 26 }}>
                {filled ?? ''}
              </Txt>
            </View>
          );
        })}
        <TextInput
          ref={input}
          value={code}
          onChangeText={(s) => {
            const d = s.replace(/\D/g, '').slice(0, 6);
            setCode(d);
            if (d.length === 6) void verify(d);
          }}
          keyboardType="number-pad"
          inputMode="numeric"
          autoComplete="one-time-code"
          textContentType="oneTimeCode"
          maxLength={6}
          autoFocus
          style={styles.hidden}
          accessibilityLabel={t('otp.title')}
        />
      </Pressable>

      {devCode ? (
        <Pressable
          onPress={() => {
            setCode(devCode);
            void verify(devCode);
          }}
        >
          <Banner tone="info" icon="flask-outline" style={{ marginBottom: 14 }}>
            {t('otp.dev_hint', { code: devCode })}
          </Banner>
        </Pressable>
      ) : null}
      {error ? (
        <Banner tone="danger" style={{ marginBottom: 14 }}>
          {error}
        </Banner>
      ) : null}

      {!isEmail ? (
        <CheckRow checked={optIn} onToggle={() => setOptIn((v) => !v)}>
          <Txt v="small" color={colors.text}>
            {t('otp.whatsapp_opt_in')}
          </Txt>
        </CheckRow>
      ) : null}

      <Button title={t('otp.verify')} onPress={() => verify()} loading={busy} disabled={code.length !== 6} style={{ marginTop: 18 }} />
      <View style={{ alignItems: 'center', marginTop: 18 }}>
        {wait > 0 ? (
          <Txt v="small">{t('otp.resend_in', { s: wait })}</Txt>
        ) : (
          <Button title={t('otp.resend')} variant="ghost" size="sm" full={false} onPress={resend} />
        )}
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  boxes: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 28, marginBottom: 20 },
  box: {
    width: 48,
    height: 58,
    borderRadius: radius.md,
    borderWidth: 2,
    borderColor: colors.lineCool,
    backgroundColor: '#fff',
    alignItems: 'center',
    justifyContent: 'center',
  },
  boxFilled: { borderColor: colors.ink },
  boxActive: { borderColor: colors.saffron },
  boxError: { borderColor: colors.danger },
  hidden: { position: 'absolute', opacity: 0, width: 1, height: 1 },
});
