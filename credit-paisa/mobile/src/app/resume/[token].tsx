import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { View } from 'react-native';

import { Emblem } from '@/components/Logo';
import { Banner, Button, Card, Loading, ProgressBar, Row, Screen, Txt } from '@/components/ui';
import { optionLabel, useLang, useT } from '@/i18n';
import { track } from '@/lib/analytics';
import { api, ApiError } from '@/lib/api';
import { inr } from '@/lib/format';
import { useApp } from '@/lib/store';
import { colors } from '@/lib/theme';
import type { Application } from '@/lib/types';

/**
 * Opened from a reminder (push, SMS, WhatsApp or email link). Same phone:
 * continue at once. Another phone: verify an OTP sent to the number on file.
 */
export default function Resume() {
  const t = useT();
  const lang = useLang();
  const { token } = useLocalSearchParams<{ token: string }>();
  const [app, setApp] = useState<Application | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      try {
        const res = await api.resume(token, useApp.getState().deviceId);
        if (res.otp_required) {
          const challenge = await api.requestOtp({ channel: res.channel, purpose: 'resume', resume_token: token, language: lang });
          router.replace({
            pathname: '/otp',
            params: {
              channel: res.channel,
              dest: '',
              masked: challenge.destination_masked,
              resend: String(challenge.resend_in),
              dev: challenge.dev_code ?? '',
              purpose: 'resume',
              token,
              next: `/resume/${token}`,
            },
          });
          return;
        }
        await useApp.getState().setSession({ token: res.token, customer: res.customer });
        useApp.getState().setActiveApp(res.application);
        setApp(res.application);
        track('resumed', { via: 'link', progress: res.application.progress_pct });
      } catch (e) {
        const err = e as ApiError;
        setError(err.status === 404 ? t('resume.invalid') : err.isNetwork ? t('common.error_network') : err.message);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  if (error)
    return (
      <Screen>
        <View style={{ alignItems: 'center', paddingTop: 60, gap: 16 }}>
          <Emblem size={64} />
          <Banner tone="warning">{error}</Banner>
          <Button title={t('resume.go_home')} onPress={() => router.replace('/')} />
        </View>
      </Screen>
    );
  if (!app)
    return (
      <Screen scroll={false}>
        <Loading label={t('resume.checking')} />
      </Screen>
    );

  const offers = (app.eligible_count ?? 0) > 0;
  return (
    <Screen>
      <View style={{ alignItems: 'center', paddingTop: 40, gap: 10 }}>
        <Emblem size={72} />
        <Txt v="display" center>
          {t('resume.title')}
        </Txt>
      </View>
      <Card style={{ marginTop: 24, gap: 12 }}>
        <Row style={{ justifyContent: 'space-between' }}>
          <Txt v="h3">{app.data?.loan_purpose ? optionLabel(lang, 'loan_purpose', app.data.loan_purpose) : t('home.continue_title')}</Txt>
          {app.data?.loan_amount ? <Txt v="h3">{inr(app.data.loan_amount)}</Txt> : null}
        </Row>
        <ProgressBar pct={app.progress_pct} />
        <Txt v="caption">{t('home.continue_sub', { pct: app.progress_pct, step: t(`step.${app.current_step}`) })}</Txt>
        {offers ? (
          <Button title={t('home.offers_cta')} icon="hand-coin-outline" onPress={() => router.replace(`/offers/${app.id}`)} />
        ) : (
          <>
            <Button title={t('home.continue_voice')} icon="microphone" onPress={() => router.replace('/voice')} />
            <Button
              title={t('home.continue_form')}
              variant="outline"
              onPress={() => router.replace(`/apply/${app.current_step === 'offers' ? 'review' : app.current_step}`)}
            />
          </>
        )}
      </Card>
      <Button title={t('resume.go_home')} variant="ghost" size="sm" style={{ marginTop: 12 }} onPress={() => router.replace('/home')} />
      <Txt v="caption" center color={colors.green} style={{ marginTop: 12 }}>
        {t('common.safety')}
      </Txt>
    </Screen>
  );
}
