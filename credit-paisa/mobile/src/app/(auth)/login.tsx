import { router, useLocalSearchParams } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { Logo } from '@/components/Logo';
import { Banner, Button, Chip, Field, Header, Icon, Input, Row, Screen, Txt, tap } from '@/components/ui';
import { useLang, useT } from '@/i18n';
import { track } from '@/lib/analytics';
import { api, ApiError } from '@/lib/api';
import { digitsOnly } from '@/lib/format';
import { useApp } from '@/lib/store';
import { colors, fonts, radius } from '@/lib/theme';

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[A-Za-z]{2,}$/;

/** Step 3: login with mobile OTP (SMS or WhatsApp), email OTP, or continue as a guest. */
export default function Login() {
  const t = useT();
  const lang = useLang();
  const { mode } = useLocalSearchParams<{ mode?: string }>();
  const linking = mode === 'link';
  const config = useApp((s) => s.config);
  const [tab, setTab] = useState<'phone' | 'email'>('phone');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [channel, setChannel] = useState<'sms' | 'whatsapp'>('sms');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<'otp' | 'guest' | null>(null);

  const phoneOk = /^[6-9]\d{9}$/.test(phone);
  const emailOk = EMAIL_RE.test(email.trim());

  const getOtp = async () => {
    setError(null);
    if (tab === 'phone' && !phoneOk) return setError(t('login.invalid_phone'));
    if (tab === 'email' && !emailOk) return setError(t('login.invalid_email'));
    setBusy('otp');
    try {
      const ch = tab === 'email' ? 'email' : channel;
      const res = await api.requestOtp({
        channel: ch,
        phone: tab === 'phone' ? phone : undefined,
        email: tab === 'email' ? email.trim().toLowerCase() : undefined,
        purpose: 'login',
        language: lang,
      });
      track('otp_requested', { channel: ch });
      router.push({
        pathname: '/otp',
        params: {
          channel: ch,
          dest: tab === 'phone' ? phone : email.trim().toLowerCase(),
          masked: res.destination_masked,
          resend: String(res.resend_in),
          dev: res.dev_code ?? '',
        },
      });
    } catch (e) {
      const err = e as ApiError;
      setError(err.status === 429 ? t('otp.too_many', { s: err.retryAfter ?? 30 }) : err.isNetwork ? t('common.error_network') : err.message);
    } finally {
      setBusy(null);
    }
  };

  const guest = async () => {
    setBusy('guest');
    setError(null);
    try {
      const s = await api.guest(useApp.getState().deviceId, lang);
      await useApp.getState().setSession(s);
      track('guest_login');
      router.replace('/home');
    } catch (e) {
      setError((e as ApiError).isNetwork ? t('common.error_network') : (e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const openLegal = (url?: string) => url && void WebBrowser.openBrowserAsync(url);

  return (
    <Screen header={linking ? <Header title={t('profile.save_progress')} /> : undefined}>
      <View style={{ paddingTop: linking ? 0 : 18 }}>
        {!linking ? <Logo size={34} /> : null}
        <Txt v="h1" style={{ marginTop: linking ? 4 : 26 }}>
          {linking ? t('profile.save_progress_sub') : t('login.title')}
        </Txt>
        {!linking ? (
          <Txt v="small" style={{ marginTop: 4 }}>
            {t('login.subtitle')}
          </Txt>
        ) : null}
      </View>

      <View style={styles.segment}>
        {(['phone', 'email'] as const).map((k) => (
          <Pressable
            key={k}
            accessibilityRole="tab"
            accessibilityState={{ selected: tab === k }}
            onPress={() => {
              tap();
              setTab(k);
              setError(null);
            }}
            style={[styles.segBtn, tab === k && styles.segOn]}
          >
            <Icon name={k === 'phone' ? 'cellphone' : 'email-outline'} size={18} color={tab === k ? colors.ink : colors.muted} />
            <Txt v="smallStrong" color={tab === k ? colors.ink : colors.muted}>
              {t(k === 'phone' ? 'login.tab_mobile' : 'login.tab_email')}
            </Txt>
          </Pressable>
        ))}
      </View>

      {tab === 'phone' ? (
        <>
          <Field label={t('login.phone_label')}>
            <Input
              keyboardType="phone-pad"
              inputMode="tel"
              autoComplete="tel"
              maxLength={10}
              value={phone}
              onChangeText={(s) => setPhone(digitsOnly(s).slice(-10))}
              placeholder={t('login.phone_placeholder')}
              prefix={
                <Row gap={6}>
                  <Txt v="bodyStrong">🇮🇳 +91</Txt>
                  <View style={{ width: 1, height: 24, backgroundColor: colors.lineCool }} />
                </Row>
              }
              style={{ fontFamily: fonts.bodySemi, fontSize: 19, letterSpacing: 1 }}
              accessibilityLabel={t('login.phone_label')}
            />
          </Field>
          <Txt v="caption" style={{ marginBottom: 8 }}>
            {t('login.send_via')}
          </Txt>
          <Row gap={10} style={{ marginBottom: 20 }}>
            <Chip label={t('login.via_sms')} icon="message-text-outline" selected={channel === 'sms'} onPress={() => setChannel('sms')} />
            <Chip label={t('login.via_whatsapp')} icon="whatsapp" selected={channel === 'whatsapp'} onPress={() => setChannel('whatsapp')} />
          </Row>
        </>
      ) : (
        <Field label={t('login.email_label')}>
          <Input
            keyboardType="email-address"
            autoCapitalize="none"
            autoComplete="email"
            value={email}
            onChangeText={setEmail}
            placeholder={t('login.email_placeholder')}
            accessibilityLabel={t('login.email_label')}
          />
        </Field>
      )}

      {error ? (
        <Banner tone="danger" style={{ marginBottom: 14 }}>
          {error}
        </Banner>
      ) : null}

      <Button title={t('login.get_otp')} onPress={getOtp} loading={busy === 'otp'} disabled={tab === 'phone' ? !phoneOk : !emailOk} />

      {!linking ? (
        <>
          <Row gap={10} style={{ marginVertical: 18 }}>
            <View style={styles.rule} />
            <Txt v="caption">{t('common.or')}</Txt>
            <View style={styles.rule} />
          </Row>
          <Button title={t('login.guest')} variant="outline" icon="account-outline" onPress={guest} loading={busy === 'guest'} />
          <Txt v="caption" center style={{ marginTop: 8 }}>
            {t('login.guest_note')}
          </Txt>
        </>
      ) : null}

      <Pressable onPress={() => openLegal(config?.legal.terms_url)} style={{ marginTop: 26 }}>
        <Txt v="caption" center>
          {t('login.terms')}{' '}
          <Txt v="caption" color={colors.saffronDark} style={{ fontFamily: fonts.bodySemi }}>
            ↗
          </Txt>
        </Txt>
      </Pressable>
      <Row gap={6} style={{ justifyContent: 'center', marginTop: 10 }}>
        <Icon name="shield-lock-outline" size={16} color={colors.green} />
        <Txt v="caption" color={colors.green}>
          {t('common.safety')}
        </Txt>
      </Row>
    </Screen>
  );
}

const styles = StyleSheet.create({
  segment: { flexDirection: 'row', backgroundColor: '#EFE6DC', borderRadius: radius.md, padding: 4, marginVertical: 22 },
  segBtn: { flex: 1, height: 44, borderRadius: 11, flexDirection: 'row', gap: 6, alignItems: 'center', justifyContent: 'center' },
  segOn: { backgroundColor: '#fff' },
  rule: { flex: 1, height: 1, backgroundColor: colors.line },
});
