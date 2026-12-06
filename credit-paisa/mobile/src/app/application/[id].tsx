import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { LenderMark } from '@/components/OfferCard';
import { StatusSheet } from '@/components/StatusSheet';
import { Badge, Banner, Button, Card, Header, Icon, Loading, ProgressBar, Row, Screen, SectionTitle, Txt } from '@/components/ui';
import { optionLabel, useLang, useT } from '@/i18n';
import { api, ApiError } from '@/lib/api';
import { inr, shortDate, timeAgo } from '@/lib/format';
import { fieldsFor, isEmpty, STEPS } from '@/lib/journey';
import { useApp } from '@/lib/store';
import { colors } from '@/lib/theme';
import type { Application, LenderRedirect } from '@/lib/types';

/** One application: status, answers, every lender hand-off and its outcome. */
export default function ApplicationDetail() {
  const t = useT();
  const lang = useLang();
  const { id } = useLocalSearchParams<{ id: string }>();
  const [app, setApp] = useState<Application | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [statusFor, setStatusFor] = useState<LenderRedirect | null>(null);
  const [saved, setSaved] = useState(false);

  const load = useCallback(async () => {
    try {
      setApp((await api.application(id)).application);
      setError(null);
    } catch (e) {
      setError((e as ApiError).isNetwork ? t('common.error_network') : (e as Error).message);
    }
  }, [id, t]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  const header = <Header title={t('loans.details')} subtitle={app ? t('loans.ref', { ref: app.ref_no }) : undefined} />;
  if (!app)
    return (
      <Screen scroll={!!error} header={header}>
        {error ? <Banner tone="danger">{error}</Banner> : <Loading />}
      </Screen>
    );

  const open = ['draft', 'in_progress'].includes(app.status);
  const value = (key: string, kind: string, v: any) =>
    kind === 'enum' ? optionLabel(lang, key, String(v)) : kind === 'amount' ? inr(Number(v)) : kind === 'tenure' ? t('common.months', { n: v }) : kind === 'bool' ? (v ? t('common.yes') : t('common.no')) : String(v);

  return (
    <Screen header={header}>
      {saved ? (
        <Banner tone="success" style={{ marginBottom: 12 }}>
          {t('loans.status_saved')}
        </Banner>
      ) : null}
      <Card style={{ gap: 10 }}>
        <Row style={{ justifyContent: 'space-between' }}>
          <Txt v="h2">{app.data?.loan_amount ? inr(app.data.loan_amount) : t('step.loan')}</Txt>
          <Badge label={t(`status.${app.status}`)} status={app.status} />
        </Row>
        {app.data?.loan_purpose ? <Txt v="small">{optionLabel(lang, 'loan_purpose', app.data.loan_purpose)}</Txt> : null}
        <ProgressBar pct={app.progress_pct} color={open ? colors.saffron : colors.green} />
        <Txt v="caption">
          {t('loans.started', { date: shortDate(app.created_at, lang) })} · {t('help.updated', { time: timeAgo(app.updated_at, t) })}
        </Txt>
        {open ? (
          <Row gap={10}>
            <Button
              title={t('home.continue_voice')}
              icon="microphone"
              size="md"
              style={{ flex: 1.4 }}
              onPress={() => {
                useApp.getState().setActiveApp(app);
                router.push('/voice');
              }}
            />
            <Button
              title={t('home.continue_form')}
              variant="outline"
              size="md"
              style={{ flex: 1 }}
              onPress={() => {
                useApp.getState().setActiveApp(app);
                router.push(`/apply/${app.current_step === 'offers' ? 'review' : app.current_step}`);
              }}
            />
          </Row>
        ) : null}
        {(app.eligible_count ?? 0) > 0 ? (
          <Button title={t('loans.view_offers')} icon="hand-coin-outline" size="md" variant="ink" onPress={() => router.push(`/offers/${app.id}`)} />
        ) : null}
      </Card>

      {app.lender_redirects?.length ? (
        <>
          <SectionTitle>{t('loans.applied_with')}</SectionTitle>
          <Card style={{ paddingVertical: 4 }}>
            {app.lender_redirects.map((c, i) => (
              <Row key={c.id} gap={10} style={[styles.row, i === 0 && { borderTopWidth: 0 }]}>
                {c.lender ? <LenderMark lender={c.lender} size={36} /> : null}
                <View style={{ flex: 1 }}>
                  <Txt v="smallStrong">{c.lender?.name ?? '—'}</Txt>
                  <Txt v="caption">
                    {inr(c.disbursed_amount ?? c.amount)} · {shortDate(c.status_updated_at ?? c.created_at, lang)}
                  </Txt>
                </View>
                <Badge label={t(`click.${c.status}`)} status={c.status} />
                {c.status !== 'disbursed' && c.status !== 'rejected' ? (
                  <Pressable
                    onPress={() => {
                      setSaved(false);
                      setStatusFor(c);
                    }}
                    hitSlop={10}
                    accessibilityRole="button"
                    accessibilityLabel={t('loans.update_status')}
                  >
                    <Icon name="pencil-outline" size={20} color={colors.saffronDark} />
                  </Pressable>
                ) : null}
              </Row>
            ))}
          </Card>
        </>
      ) : null}

      <SectionTitle>{t('loans.your_details')}</SectionTitle>
      <Card style={{ paddingVertical: 4 }}>
        {STEPS.filter((s) => s !== 'review').flatMap((s) =>
          fieldsFor(s, app.data ?? {})
            .filter((f) => !isEmpty(app.data?.[f.key]))
            .map((f) => (
              <Row key={f.key} gap={10} style={styles.row}>
                <Txt v="small" style={{ flex: 1 }}>
                  {t(`field.${f.key}`)}
                </Txt>
                <Txt v="smallStrong" style={{ flex: 1, textAlign: 'right' }}>
                  {value(f.key, f.kind, app.data[f.key])}
                </Txt>
              </Row>
            )),
        )}
      </Card>

      <Card style={{ marginTop: 18 }} onPress={() => router.push({ pathname: '/tickets/new', params: { appId: app.id, ref: app.ref_no } })}>
        <Row gap={12}>
          <Icon name="headset" size={26} color={colors.saffronDark} />
          <Txt v="bodyStrong" style={{ flex: 1 }}>
            {t('loans.need_help')}
          </Txt>
          <Icon name="chevron-right" color={colors.faint} />
        </Row>
      </Card>

      <StatusSheet
        click={statusFor}
        onClose={() => setStatusFor(null)}
        onSaved={() => {
          setSaved(true);
          void load();
        }}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  row: { paddingVertical: 11, borderTopWidth: 1, borderTopColor: colors.line, alignItems: 'center' },
});
