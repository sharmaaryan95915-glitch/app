import { router, useLocalSearchParams } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { LenderMark, NotEligibleRow, OfferCard } from '@/components/OfferCard';
import { Banner, Button, Chip, Divider, EmptyState, Header, Icon, Loading, Row, Screen, Sheet, Txt } from '@/components/ui';
import { useT } from '@/i18n';
import { track } from '@/lib/analytics';
import { api, ApiError } from '@/lib/api';
import { inr } from '@/lib/format';
import { useApp } from '@/lib/store';
import { colors, radius } from '@/lib/theme';
import type { Offer, OffersResponse } from '@/lib/types';

type Sort = 'apr' | 'emi' | 'amount';
const SORTS: { key: Sort; label: string; icon: string }[] = [
  { key: 'apr', label: 'offers.sort_apr', icon: 'percent-outline' },
  { key: 'emi', label: 'offers.sort_emi', icon: 'calendar-month-outline' },
  { key: 'amount', label: 'offers.sort_amount', icon: 'cash-plus' },
];

const plainName = (name: string) => name.replace(/\s*\(Demo\)/, '');

/**
 * Eligible lenders with amount, EMI and full cost (APR first, per RBI's
 * digital lending rules), the lenders that did not match and why, and the
 * hand-off to the lender's own page through its tracked link.
 */
export default function Offers() {
  const t = useT();
  const { appId } = useLocalSearchParams<{ appId: string }>();
  const [sort, setSort] = useState<Sort>('apr');
  const [res, setRes] = useState<OffersResponse | null>(null);
  const [error, setError] = useState<{ text: string; notReady?: boolean } | null>(null);
  const [details, setDetails] = useState<Offer | null>(null);
  const [leaving, setLeaving] = useState<Offer | null>(null);
  const [opening, setOpening] = useState(false);
  const [after, setAfter] = useState<{ clickId: string; lender: string } | null>(null);
  const [thanks, setThanks] = useState(false);
  const [showOthers, setShowOthers] = useState(false);
  const awaitingReturn = useRef<{ clickId: string; lender: string } | null>(null);

  const load = useCallback(
    (s: Sort) =>
      api.offers(appId, s).then(
        (r) => {
          setRes(r);
          setError(null);
          useApp.getState().setActiveApp(r.application);
        },
        (e: unknown) => {
          const err = e as ApiError;
          setError({ text: err.isNetwork ? t('common.error_network') : err.message, notReady: err.status === 409 });
        },
      ),
    [appId, t],
  );

  useEffect(() => {
    void load(sort);
  }, [load, sort]);

  useEffect(() => {
    if (res) track('offers_viewed', { count: res.offers.length, sort });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [res?.application.id]);

  // Android resolves openBrowserAsync at once: ask "did you apply?" when the customer comes back.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active' && awaitingReturn.current) {
        setAfter(awaitingReturn.current);
        awaitingReturn.current = null;
      }
    });
    return () => sub.remove();
  }, []);

  const goToLender = async () => {
    if (!leaving) return;
    setOpening(true);
    try {
      const r = await api.applyOffer(leaving.id);
      const info = { clickId: r.click_id, lender: plainName(r.lender) };
      track('lender_redirect', { lender: leaving.lender.slug, rank: leaving.rank });
      setLeaving(null);
      if (Platform.OS === 'android') awaitingReturn.current = info;
      await WebBrowser.openBrowserAsync(r.redirect_url, { toolbarColor: colors.ink, controlsColor: colors.saffron });
      if (Platform.OS !== 'android') setAfter(info);
    } catch (e) {
      const err = e as ApiError;
      setError({ text: err.isNetwork ? t('common.error_network') : err.message });
      setLeaving(null);
    } finally {
      setOpening(false);
    }
  };

  const report = async (applied: boolean) => {
    if (!after) return;
    const info = after;
    setAfter(null);
    try {
      await api.clickStatus(info.clickId, applied ? 'applied' : 'not_applied');
      setThanks(true);
      track('lender_self_report', { applied });
    } catch {
      // the lender's postback will still update the status
    }
  };

  const header = (
    <Header
      title={t('offers.title')}
      subtitle={res ? t('offers.count', { n: res.offers.length, amount: inr(res.application.data?.loan_amount) }) : undefined}
      onBack={() => (router.canGoBack() ? router.back() : router.replace('/home'))}
    />
  );

  if (error && !res)
    return (
      <Screen header={header}>
        <Banner tone={error.notReady ? 'info' : 'danger'}>{error.text}</Banner>
        {error.notReady ? (
          <Button title={t('loans.continue')} style={{ marginTop: 16 }} onPress={() => router.replace('/apply/review')} />
        ) : (
          <Button title={t('common.retry')} style={{ marginTop: 16 }} onPress={() => void load(sort)} />
        )}
      </Screen>
    );
  if (!res)
    return (
      <Screen scroll={false} header={header}>
        <Loading label={t('form.finding')} />
      </Screen>
    );

  const none = res.offers.length === 0;
  return (
    <Screen header={header}>
      {thanks ? (
        <Banner tone="success" style={{ marginBottom: 14 }}>
          {t('offers.updated')}
        </Banner>
      ) : null}
      {error ? (
        <Banner tone="danger" style={{ marginBottom: 14 }}>
          {error.text}
        </Banner>
      ) : null}

      {none ? (
        <EmptyState
          icon="file-search-outline"
          title={t('offers.none_title')}
          sub={t('offers.none_sub')}
          action={
            <View style={{ gap: 10 }}>
              <Button title={t('offers.change_details')} icon="pencil-outline" onPress={() => router.push('/apply/loan')} />
              <Button title={t('offers.talk_team')} variant="outline" icon="headset" onPress={() => router.push('/tickets/new')} />
            </View>
          }
        />
      ) : (
        <>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingBottom: 14 }}>
            {SORTS.map((s) => (
              <Chip key={s.key} label={t(s.label)} icon={s.icon} selected={sort === s.key} onPress={() => setSort(s.key)} />
            ))}
          </ScrollView>
          <Banner tone="info" icon="information-outline" style={{ marginBottom: 14 }}>
            {t('offers.indicative')}
          </Banner>
          {res.offers.map((o) => (
            <OfferCard key={o.id} offer={o} onApply={() => setLeaving(o)} onDetails={() => setDetails(o)} applying={opening && leaving?.id === o.id} />
          ))}
        </>
      )}

      {res.not_eligible.length ? (
        <View style={{ marginTop: 8 }}>
          <Pressable onPress={() => setShowOthers((v) => !v)} style={styles.othersHead} accessibilityRole="button" accessibilityState={{ expanded: showOthers }}>
            <Txt v="h3" style={{ flex: 1 }}>
              {t('offers.not_eligible', { n: res.not_eligible.length })}
            </Txt>
            <Icon name={showOthers ? 'chevron-up' : 'chevron-down'} color={colors.muted} />
          </Pressable>
          {showOthers ? res.not_eligible.map((o) => <NotEligibleRow key={o.id} offer={o} />) : null}
        </View>
      ) : null}

      <View style={styles.disclosure}>
        <Txt v="smallStrong">{t('offers.why_title')}</Txt>
        <Txt v="caption">{res.disclosure}</Txt>
      </View>
      {!none ? (
        <Button title={t('offers.change_details')} variant="ghost" size="sm" icon="pencil-outline" onPress={() => router.push('/apply/review')} style={{ marginTop: 8 }} />
      ) : null}

      {/* Full details: the Key Fact Statement view */}
      <Sheet visible={!!details} onClose={() => setDetails(null)}>
        {details ? <OfferDetails offer={details} /> : null}
      </Sheet>

      {/* Leaving Credit Paisa for the lender's page */}
      <Sheet visible={!!leaving} onClose={() => !opening && setLeaving(null)}>
        {leaving ? (
          <View style={{ gap: 14 }}>
            <Row gap={12}>
              <LenderMark lender={leaving.lender} size={48} />
              <Txt v="h2" style={{ flex: 1 }}>
                {t('offers.leaving_title', { lender: plainName(leaving.lender.name) })}
              </Txt>
            </Row>
            <Row gap={8} wrap>
              <Txt v="bodyStrong">{inr(leaving.amount)}</Txt>
              <Txt v="small">
                · {t('offers.emi')} {inr(leaving.emi)}
                {t('common.per_month')} · APR {leaving.apr ?? '—'}%
              </Txt>
            </Row>
            <Banner tone="warning" icon="shield-alert-outline">
              {t('offers.leaving_body', { lender: plainName(leaving.lender.name) })}
            </Banner>
            <Button
              title={t('offers.leaving_go')}
              accessibilityLabel={t('offers.leaving_cta', { lender: plainName(leaving.lender.name) })}
              iconRight="open-in-new"
              onPress={goToLender}
              loading={opening}
            />
            <Button title={t('common.cancel')} variant="ghost" size="sm" onPress={() => setLeaving(null)} disabled={opening} />
          </View>
        ) : null}
      </Sheet>

      {/* Back from the lender: did you apply? */}
      <Sheet visible={!!after} onClose={() => setAfter(null)}>
        {after ? (
          <View style={{ gap: 12 }}>
            <Txt v="h2">{t('offers.after_title', { lender: after.lender })}</Txt>
            <Button title={t('offers.after_yes')} icon="check" onPress={() => void report(true)} />
            <Button title={t('offers.after_no')} variant="outline" onPress={() => void report(false)} />
          </View>
        ) : null}
      </Sheet>
    </Screen>
  );
}

function DetailRow({ label, value }: { label: string; value: string }) {
  return (
    <Row gap={10} style={styles.detailRow}>
      <Txt v="small" style={{ flex: 1 }}>
        {label}
      </Txt>
      <Txt v="smallStrong" style={{ flex: 1, textAlign: 'right' }}>
        {value}
      </Txt>
    </Row>
  );
}

function OfferDetails({ offer: o }: { offer: Offer }) {
  const t = useT();
  const l = o.lender;
  return (
    <ScrollView style={{ maxHeight: 560 }} showsVerticalScrollIndicator={false}>
      <Row gap={12} style={{ marginBottom: 12 }}>
        <LenderMark lender={l} size={48} />
        <View style={{ flex: 1 }}>
          <Txt v="h2">{l.name}</Txt>
          <Txt v="caption">
            {l.type}
            {l.rbi_reg_no ? ` · ${t('offers.rbi', { no: l.rbi_reg_no })}` : ''}
          </Txt>
        </View>
      </Row>
      <DetailRow label={t('offers.amount')} value={inr(o.amount)} />
      <DetailRow label={t('offers.emi')} value={`${inr(o.emi)}${t('common.per_month')}`} />
      <DetailRow label={t('offers.tenure')} value={t('common.months', { n: o.tenure_months ?? '—' })} />
      <DetailRow label={t('offers.rate')} value={o.interest_rate != null ? `${o.interest_rate}% p.a.` : '—'} />
      <DetailRow label={t('offers.apr')} value={o.apr != null ? `${o.apr}%` : '—'} />
      <DetailRow label={t('offers.fee')} value={inr(o.processing_fee)} />
      <DetailRow label={t('offers.total_interest')} value={inr(o.total_interest)} />
      <DetailRow label={t('offers.total')} value={inr(o.total_payable)} />
      <DetailRow label={t('offers.disbursal')} value={l.disbursal_time} />
      {l.penal_charges ? (
        <View style={styles.block}>
          <Txt v="smallStrong">{t('offers.penal')}</Txt>
          <Txt v="small">{l.penal_charges}</Txt>
        </View>
      ) : null}
      {l.documents?.length ? (
        <View style={styles.block}>
          <Txt v="smallStrong">{t('offers.documents')}</Txt>
          {l.documents.map((d) => (
            <Row key={d} gap={8}>
              <Icon name="file-document-outline" size={16} color={colors.muted} />
              <Txt v="small">{d}</Txt>
            </Row>
          ))}
        </View>
      ) : null}
      {l.grievance?.name || l.grievance?.email ? (
        <View style={styles.block}>
          <Txt v="smallStrong">{t('offers.grievance')}</Txt>
          {l.grievance.name ? <Txt v="small">{l.grievance.name}</Txt> : null}
          {l.grievance.email ? <Txt v="small">{l.grievance.email}</Txt> : null}
          {l.grievance.phone ? <Txt v="small">{l.grievance.phone}</Txt> : null}
        </View>
      ) : null}
      {l.kfs_url ? (
        <Button
          title={t('offers.kfs')}
          variant="outline"
          size="md"
          icon="file-document-check-outline"
          style={{ marginTop: 14 }}
          onPress={() => void WebBrowser.openBrowserAsync(l.kfs_url!)}
        />
      ) : null}
      <Divider />
      <Txt v="caption">{t('offers.indicative')}</Txt>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  othersHead: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 12 },
  disclosure: { marginTop: 18, padding: 14, gap: 4, borderRadius: radius.md, backgroundColor: '#F6EFE6' },
  detailRow: { paddingVertical: 9, borderBottomWidth: 1, borderBottomColor: colors.line },
  block: { marginTop: 14, gap: 4 },
});
