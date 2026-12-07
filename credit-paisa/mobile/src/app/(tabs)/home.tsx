import { LinearGradient } from 'expo-linear-gradient';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, RefreshControl, StyleSheet, View } from 'react-native';

import { Emblem } from '@/components/Logo';
import { Banner, Button, Card, Icon, IconButton, ProgressBar, Row, Screen, SectionTitle, tap, Txt } from '@/components/ui';
import { LANGUAGES, optionLabel, useLang, useT } from '@/i18n';
import { api } from '@/lib/api';
import { inr } from '@/lib/format';
import { FIELD_BY_KEY, OPTION_ICONS, PURPOSE_TINT } from '@/lib/journey';
import { useApp } from '@/lib/store';
import { colors, fonts, radius } from '@/lib/theme';
import type { LenderStep } from '@/lib/types';

const PURPOSES = FIELD_BY_KEY.loan_purpose.options ?? [];

/**
 * Home dashboard. Top to bottom: greeting, the "Bolo" hero (start by voice),
 * whatever needs the customer's attention (continue / offers ready), loan
 * categories, trust strip, how it works, EMI calculator, fraud safety.
 */
export default function Home() {
  const t = useT();
  const lang = useLang();
  const customer = useApp((s) => s.customer);
  const config = useApp((s) => s.config);
  const active = useApp((s) => s.activeApp);
  const [refreshing, setRefreshing] = useState(false);
  // Steps a lender is waiting for after it approved — KYC, e-NACH, the agreement.
  const [steps, setSteps] = useState<LenderStep[]>([]);

  const loadSteps = useCallback(async () => {
    if (!customer) {
      setSteps([]);
      return;
    }
    try {
      setSteps((await api.lenderSteps()).steps);
    } catch {
      setSteps([]);
    }
  }, [customer]);

  useFocusEffect(
    useCallback(() => {
      void useApp.getState().refreshActiveApp();
      void loadSteps();
    }, [loadSteps]),
  );

  const refresh = async () => {
    setRefreshing(true);
    await Promise.all([useApp.getState().refreshActiveApp(), useApp.getState().loadConfig(), loadSteps()]);
    setRefreshing(false);
  };

  const firstName = (customer?.name ?? active?.data?.full_name ?? '').split(' ')[0];
  const lenders = config?.partner_lenders ?? 12;
  const langMeta = LANGUAGES.find((l) => l.code === lang);
  const inProgress = active && ['draft', 'in_progress'].includes(active.status);
  const offersReady = active && active.status === 'offers_ready';

  return (
    <Screen padded={false} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={colors.accent} />}>
      <View style={{ paddingHorizontal: 20, paddingTop: 10 }}>
        <Row style={{ justifyContent: 'space-between' }}>
          <Row gap={10} style={{ flex: 1 }}>
            <Emblem size={40} />
            <View style={{ flex: 1 }}>
              <Txt v="h2" numberOfLines={1}>
                {t('home.greeting')}
                {firstName ? `, ${firstName}` : ''} 🙏
              </Txt>
              <Txt v="caption" numberOfLines={2}>
                {t('home.greeting_sub')}
              </Txt>
            </View>
          </Row>
          <Row gap={8}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('profile.language')}
              onPress={() => router.push({ pathname: '/language', params: { from: 'profile' } })}
              style={styles.langChip}
            >
              <Icon name="translate" size={16} color={colors.ink} />
              <Txt v="smallStrong" style={{ fontSize: 13 }}>
                {langMeta?.native}
              </Txt>
            </Pressable>
            <IconButton icon="bell-outline" label={t('notif.title')} onPress={() => router.push('/notifications')} />
          </Row>
        </Row>
      </View>

      {config?.banner?.enabled && config.banner.text ? (
        <Banner tone="info" style={{ marginHorizontal: 20, marginTop: 14 }}>
          {config.banner.text}
        </Banner>
      ) : null}

      {/* Bolo hero */}
      <LinearGradient colors={[colors.ink, colors.ink2]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.hero}>
        <View style={styles.heroGlow} />
        <Txt v="display" color="#fff" style={{ fontSize: 26, lineHeight: 36 }}>
          {t('home.hero_title')}
        </Txt>
        <Txt v="small" color="rgba(255,255,255,0.85)" style={{ marginTop: 2, maxWidth: '78%' }}>
          {t('home.hero_sub')}
        </Txt>
        <Row gap={14} style={{ marginTop: 18 }}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('home.hero_cta')}
            onPress={() => {
              tap();
              router.push('/voice');
            }}
            style={({ pressed }) => [styles.heroMic, pressed && { transform: [{ scale: 0.96 }] }]}
          >
            <Icon name="microphone" size={34} color="#fff" />
          </Pressable>
          <View style={{ flex: 1, gap: 4 }}>
            <Txt v="h3" color="#fff">
              {t('home.hero_cta')}
            </Txt>
            <Row gap={6} wrap>
              {['हिन्दी', 'தமிழ்', 'বাংলা', '+8'].map((x) => (
                <View key={x} style={styles.langPill}>
                  <Txt v="caption" color="#fff" style={{ fontFamily: fonts.bodySemi, fontSize: 11.5 }}>
                    {x}
                  </Txt>
                </View>
              ))}
            </Row>
          </View>
        </Row>
        <Pressable onPress={() => router.push('/apply/loan')} style={{ marginTop: 16 }} hitSlop={8}>
          <Row gap={6}>
            <Icon name="form-select" size={18} color={colors.gold} />
            <Txt v="smallStrong" color={colors.gold}>
              {t('home.hero_form')}
            </Txt>
            <Icon name="chevron-right" size={18} color={colors.gold} />
          </Row>
        </Pressable>
      </LinearGradient>

      <View style={{ paddingHorizontal: 20 }}>
        {customer?.is_guest ? (
          <Card style={styles.guest} onPress={() => router.push({ pathname: '/login', params: { mode: 'link' } })}>
            <Row gap={12}>
              <Icon name="account-plus-outline" size={26} color={colors.accentDark} />
              <View style={{ flex: 1 }}>
                <Txt v="bodyStrong">{t('home.guest_banner')}</Txt>
                <Txt v="caption">{t('home.guest_banner_sub')}</Txt>
              </View>
              <Txt v="smallStrong" color={colors.accentDark}>
                {t('home.guest_banner_cta')}
              </Txt>
            </Row>
          </Card>
        ) : null}

        {inProgress ? (
          <Card style={{ marginTop: 16 }}>
            <Row style={{ justifyContent: 'space-between' }}>
              <Txt v="h3">{t('home.continue_title')}</Txt>
              <Txt v="caption">{active.ref_no}</Txt>
            </Row>
            <Txt v="caption" style={{ marginTop: 2, marginBottom: 10 }}>
              {t('home.continue_sub', { pct: active.progress_pct, step: t(`step.${active.current_step}`) })}
            </Txt>
            <ProgressBar pct={active.progress_pct} />
            <Row gap={10} style={{ marginTop: 14 }}>
              <Button title={t('home.continue_voice')} icon="microphone" size="md" style={{ flex: 1.4 }} onPress={() => router.push('/voice')} />
              <Button
                title={t('home.continue_form')}
                variant="outline"
                size="md"
                style={{ flex: 1 }}
                onPress={() => router.push(`/apply/${active.current_step === 'offers' ? 'review' : active.current_step}`)}
              />
            </Row>
          </Card>
        ) : null}

        {steps.length ? (
          <Card
            style={styles.steps}
            onPress={() => router.push(steps[0].application_id ? `/application/${steps[0].application_id}` : '/loans')}
          >
            <Row gap={12}>
              <View style={styles.stepsIcon}>
                <Icon name="clipboard-check-outline" size={26} color="#fff" />
              </View>
              <View style={{ flex: 1 }}>
                <Txt v="h3" color={colors.accentDark}>
                  {t(steps.length === 1 ? 'home.steps_one' : 'home.steps_many', { n: steps.length })}
                </Txt>
                <Txt v="caption">{t('home.steps_sub')}</Txt>
              </View>
              <Icon name="chevron-right" color={colors.accentDark} />
            </Row>
          </Card>
        ) : null}

        {offersReady ? (
          <Card style={[styles.offers]} onPress={() => router.push(`/offers/${active.id}`)}>
            <Row gap={12}>
              <View style={styles.offersIcon}>
                <Icon name="hand-coin-outline" size={28} color="#fff" />
              </View>
              <View style={{ flex: 1 }}>
                <Txt v="h3" color={colors.green}>
                  {t('home.offers_title', { n: active.eligible_count ?? 0 })}
                </Txt>
                <Txt v="caption">{t('home.offers_sub', { amount: inr(active.best_offer_amount) })}</Txt>
              </View>
              <Icon name="chevron-right" color={colors.green} />
            </Row>
          </Card>
        ) : null}

        <SectionTitle>{t('home.categories')}</SectionTitle>
        <View style={styles.grid}>
          {PURPOSES.map((p) => (
            <Pressable
              key={p}
              accessibilityRole="button"
              accessibilityLabel={optionLabel(lang, 'loan_purpose', p)}
              onPress={() => {
                tap();
                router.push({ pathname: '/voice', params: { purpose: p } });
              }}
              style={({ pressed }) => [styles.cat, pressed && { opacity: 0.8 }]}
            >
              <View style={[styles.catIcon, { backgroundColor: PURPOSE_TINT[p] }]}>
                <Icon name={OPTION_ICONS[`loan_purpose.${p}`]} size={26} color={colors.ink} />
              </View>
              <Txt v="caption" center color={colors.text} numberOfLines={2} style={{ fontFamily: fonts.bodySemi, fontSize: 12.5, lineHeight: 16 }}>
                {optionLabel(lang, 'loan_purpose', p)}
              </Txt>
            </Pressable>
          ))}
        </View>

        <View style={styles.trust}>
          {[
            { icon: 'bank-outline', text: t('home.trust_lenders', { n: lenders }) },
            { icon: 'currency-inr', text: t('home.trust_fee') },
            { icon: 'shield-lock-outline', text: t('home.trust_data') },
          ].map((x) => (
            <View key={x.text} style={styles.trustItem}>
              <Icon name={x.icon} size={22} color={colors.green} />
              <Txt v="caption" center color={colors.text} style={{ fontFamily: fonts.bodySemi, lineHeight: 16 }}>
                {x.text}
              </Txt>
            </View>
          ))}
        </View>

        <SectionTitle>{t('home.how_title')}</SectionTitle>
        <Card>
          {[t('home.how1'), t('home.how2'), t('home.how3')].map((s, i) => (
            <Row key={s} gap={12} style={{ paddingVertical: 8 }}>
              <View style={styles.stepNum}>
                <Txt v="smallStrong" color="#fff">
                  {i + 1}
                </Txt>
              </View>
              <Txt v="body" style={{ flex: 1 }}>
                {s}
              </Txt>
            </Row>
          ))}
        </Card>

        <Row gap={12} style={{ marginTop: 16, alignItems: 'stretch' }}>
          <Card style={{ flex: 1 }} onPress={() => router.push('/emi')}>
            <Icon name="calculator-variant-outline" size={28} color={colors.accentDark} />
            <Txt v="h3" style={{ marginTop: 8 }}>
              {t('home.emi_title')}
            </Txt>
            <Txt v="caption">{t('home.emi_sub')}</Txt>
          </Card>
          <Card style={{ flex: 1 }} onPress={() => router.push('/lenders')}>
            <Icon name="bank-outline" size={28} color={colors.ink} />
            <Txt v="h3" style={{ marginTop: 8 }}>
              {t('home.lenders_title')}
            </Txt>
            <Txt v="caption">{t('home.trust_lenders', { n: lenders })}</Txt>
          </Card>
        </Row>

        <Banner tone="warning" icon="shield-alert-outline" style={{ marginTop: 16 }}>
          <Txt v="smallStrong" color={colors.warning}>
            {t('home.safety_title')}
          </Txt>
          <Txt v="small" color={colors.warning}>
            {t('common.safety')}
          </Txt>
        </Banner>
        <Txt v="caption" center style={{ marginTop: 18 }}>
          {t('brand.tagline')}
        </Txt>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  langChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    height: 36,
    paddingHorizontal: 10,
    borderRadius: 18,
    backgroundColor: '#fff',
  },
  hero: { marginHorizontal: 20, marginTop: 16, borderRadius: radius.xl, padding: 20, overflow: 'hidden' },
  heroGlow: { position: 'absolute', right: -50, top: -40, width: 180, height: 180, borderRadius: 90, backgroundColor: 'rgba(255,122,26,0.22)' },
  heroMic: {
    width: 76,
    height: 76,
    borderRadius: 38,
    backgroundColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 5,
    borderColor: 'rgba(255,255,255,0.22)',
  },
  langPill: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: 10, backgroundColor: 'rgba(255,255,255,0.16)' },
  guest: { marginTop: 16, backgroundColor: colors.accentSoft },
  offers: { marginTop: 16, backgroundColor: colors.greenSoft, borderWidth: 1.5, borderColor: '#BCE0B4' },
  steps: { marginTop: 16, backgroundColor: colors.accentSoft, borderWidth: 1.5, borderColor: '#FFD2B8' },
  stepsIcon: { width: 52, height: 52, borderRadius: 16, backgroundColor: colors.accent, alignItems: 'center', justifyContent: 'center' },
  offersIcon: { width: 52, height: 52, borderRadius: 16, backgroundColor: colors.green, alignItems: 'center', justifyContent: 'center' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', rowGap: 14 },
  cat: { width: '25%', alignItems: 'center', gap: 6, paddingHorizontal: 2 },
  catIcon: { width: 60, height: 60, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  trust: { flexDirection: 'row', marginTop: 22, backgroundColor: '#fff', borderRadius: radius.lg, paddingVertical: 14 },
  trustItem: { flex: 1, alignItems: 'center', gap: 6, paddingHorizontal: 6 },
  stepNum: { width: 28, height: 28, borderRadius: 14, backgroundColor: colors.accent, alignItems: 'center', justifyContent: 'center' },
});
