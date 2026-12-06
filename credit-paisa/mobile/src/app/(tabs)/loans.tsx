import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, RefreshControl, StyleSheet, View } from 'react-native';

import { LenderMark } from '@/components/OfferCard';
import { StatusSheet } from '@/components/StatusSheet';
import { Badge, Banner, Button, Card, EmptyState, Icon, Loading, ProgressBar, Row, Screen, Txt } from '@/components/ui';
import { optionLabel, useLang, useT } from '@/i18n';
import { api, ApiError } from '@/lib/api';
import { inr, shortDate } from '@/lib/format';
import { OPTION_ICONS, PURPOSE_TINT } from '@/lib/journey';
import { useApp } from '@/lib/store';
import { colors, radius } from '@/lib/theme';
import type { Application, LenderRedirect } from '@/lib/types';

const IN_PROGRESS = ['draft', 'in_progress'];

/** Tab 2: every application, where it stands, and what happened with each lender. */
export default function Loans() {
  const t = useT();
  const [apps, setApps] = useState<Application[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [statusFor, setStatusFor] = useState<LenderRedirect | null>(null);
  const [saved, setSaved] = useState(false);
  const [starting, setStarting] = useState(false);

  const load = useCallback(async () => {
    try {
      const { applications } = await api.applications();
      setApps(applications);
      setError(null);
      void useApp.getState().refreshActiveApp();
    } catch (e) {
      setError((e as ApiError).isNetwork ? t('common.error_network') : t('loans.load_error'));
    }
  }, [t]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  const refresh = async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  };

  /** One application in progress at a time: continue it, else start a fresh one. */
  const startNew = async () => {
    const open = apps?.find((a) => IN_PROGRESS.includes(a.status));
    if (open) {
      useApp.getState().setActiveApp(open);
      router.push('/voice');
      return;
    }
    setStarting(true);
    try {
      const { application } = await api.startApplication({ channel: 'voice', language: useApp.getState().language, force_new: true });
      useApp.getState().setActiveApp(application);
      router.push('/voice');
    } catch (e) {
      setError((e as ApiError).isNetwork ? t('common.error_network') : (e as Error).message);
    } finally {
      setStarting(false);
    }
  };

  return (
    <Screen refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={colors.saffron} />}>
      <Row style={{ justifyContent: 'space-between', paddingTop: 12, marginBottom: 16 }}>
        <Txt v="h1">{t('loans.title')}</Txt>
        {apps?.length ? (
          <Button title={t('loans.new')} accessibilityLabel={t('loans.start')} icon="plus" size="sm" full={false} variant="ink" onPress={startNew} loading={starting} />
        ) : null}
      </Row>

      {saved ? (
        <Banner tone="success" style={{ marginBottom: 14 }}>
          {t('loans.status_saved')}
        </Banner>
      ) : null}
      {error ? (
        <Banner tone="danger" style={{ marginBottom: 14 }}>
          {error}
        </Banner>
      ) : null}

      {apps === null && !error ? <Loading /> : null}
      {apps?.length === 0 ? (
        <EmptyState
          icon="microphone-outline"
          title={t('loans.empty_title')}
          sub={t('loans.empty_sub')}
          action={<Button title={t('home.hero_cta')} icon="microphone" onPress={startNew} loading={starting} />}
        />
      ) : null}

      {apps?.map((a) => (
        <AppCard
          key={a.id}
          app={a}
          onStatus={(c) => {
            setSaved(false);
            setStatusFor(c);
          }}
        />
      ))}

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

function AppCard({ app: a, onStatus }: { app: Application; onStatus: (c: LenderRedirect) => void }) {
  const t = useT();
  const lang = useLang();
  const purpose: string | undefined = a.data?.loan_purpose;
  const open = IN_PROGRESS.includes(a.status);
  const redirects = a.lender_redirects ?? [];
  return (
    <Card style={{ marginBottom: 14, gap: 14 }}>
      <Row gap={12} style={{ alignItems: 'flex-start' }}>
        <View style={[styles.tile, { backgroundColor: purpose ? PURPOSE_TINT[purpose] ?? colors.inkSoft : colors.inkSoft }]}>
          <Icon name={purpose ? OPTION_ICONS[`loan_purpose.${purpose}`] ?? 'cash' : 'cash'} size={26} color={colors.ink} />
        </View>
        <View style={{ flex: 1 }}>
          <Txt v="h3" numberOfLines={1}>
            {purpose ? optionLabel(lang, 'loan_purpose', purpose) : t('step.loan')}
          </Txt>
          {a.data?.loan_amount ? <Txt v="number">{inr(a.data.loan_amount)}</Txt> : null}
        </View>
        <Badge label={t(`status.${a.status}`)} status={a.status} />
      </Row>
      <Txt v="caption" style={{ marginTop: -6 }}>
        {t('loans.ref', { ref: a.ref_no })} · {t('loans.started', { date: shortDate(a.created_at, lang) })}
      </Txt>

      {open ? (
        <View style={{ gap: 8 }}>
          <ProgressBar pct={a.progress_pct} />
          <Txt v="caption">{t('home.continue_sub', { pct: a.progress_pct, step: t(`step.${a.current_step}`) })}</Txt>
          <Row gap={10}>
            <Button
              title={t('home.continue_voice')}
              icon="microphone"
              size="md"
              style={{ flex: 1.4 }}
              onPress={() => {
                useApp.getState().setActiveApp(a);
                router.push('/voice');
              }}
            />
            <Button
              title={t('home.continue_form')}
              variant="outline"
              size="md"
              style={{ flex: 1 }}
              onPress={() => {
                useApp.getState().setActiveApp(a);
                router.push(`/apply/${a.current_step === 'offers' ? 'review' : a.current_step}`);
              }}
            />
          </Row>
        </View>
      ) : null}

      {a.status === 'offers_ready' || (a.eligible_count ?? 0) > 0 ? (
        <Pressable onPress={() => router.push(`/offers/${a.id}`)} style={styles.offerStrip} accessibilityRole="button">
          <Icon name="hand-coin-outline" color={colors.green} />
          <Txt v="smallStrong" color={colors.green} style={{ flex: 1 }}>
            {t('loans.offers_line', { n: a.eligible_count ?? 0, amount: inr(a.best_offer_amount) })}
          </Txt>
          <Txt v="smallStrong" color={colors.saffronDark}>
            {t('loans.view_offers')}
          </Txt>
          <Icon name="chevron-right" color={colors.saffronDark} size={20} />
        </Pressable>
      ) : null}

      {a.status === 'no_offers' ? (
        <Banner tone="warning" icon="information-outline">
          {t('offers.none_sub')}
        </Banner>
      ) : null}

      {redirects.length ? (
        <View style={{ gap: 4 }}>
          <Txt v="caption" style={{ textTransform: 'uppercase', letterSpacing: 0.6 }}>
            {t('loans.applied_with')}
          </Txt>
          {redirects.map((c) => (
            <Row key={c.id} gap={10} style={styles.redirect}>
              {c.lender ? <LenderMark lender={c.lender} size={32} /> : null}
              <View style={{ flex: 1 }}>
                <Txt v="smallStrong" numberOfLines={1}>
                  {c.lender?.name ?? '—'}
                </Txt>
                <Txt v="caption">
                  {c.status === 'disbursed' && c.disbursed_amount ? t('loans.received', { amount: inr(c.disbursed_amount) }) : inr(c.amount)}
                </Txt>
              </View>
              <Badge label={t(`click.${c.status}`)} status={c.status} />
              {c.status !== 'disbursed' && c.status !== 'rejected' ? (
                <Pressable onPress={() => onStatus(c)} hitSlop={10} accessibilityRole="button" accessibilityLabel={t('loans.update_status')}>
                  <Icon name="pencil-outline" size={20} color={colors.saffronDark} />
                </Pressable>
              ) : null}
            </Row>
          ))}
        </View>
      ) : null}

      <Pressable onPress={() => router.push(`/application/${a.id}`)} hitSlop={6} accessibilityRole="button">
        <Row gap={4}>
          <Txt v="smallStrong" color={colors.ink}>
            {t('loans.details')}
          </Txt>
          <Icon name="chevron-right" size={18} />
        </Row>
      </Pressable>
    </Card>
  );
}

const styles = StyleSheet.create({
  tile: { width: 48, height: 48, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  offerStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: colors.greenSoft,
    borderRadius: radius.md,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  redirect: { paddingVertical: 8, borderTopWidth: 1, borderTopColor: colors.line },
});
