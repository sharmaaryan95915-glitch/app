import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Modal, Pressable, StyleSheet, View } from 'react-native';

import { JourneyField } from '@/components/FormFields';
import { VerifyIdentity } from '@/components/VerifyIdentity';
import { Banner, Button, Card, CheckRow, Header, Icon, Loading, Row, Screen, Txt } from '@/components/ui';
import { optionLabel, useLang, useT, type TFunc } from '@/i18n';
import { track } from '@/lib/analytics';
import { api, ApiError } from '@/lib/api';
import { inr } from '@/lib/format';
import { type FieldDef, fieldsFor, isEmpty, isRequired, missingIn, STEPS } from '@/lib/journey';
import { useApp } from '@/lib/store';
import { colors, fonts, radius, shadow } from '@/lib/theme';
import type { Application, LangCode, StepKey } from '@/lib/types';
import { useVoiceInput } from '@/lib/voice';

const EDITABLE = ['draft', 'in_progress', 'offers_ready', 'no_offers'];
const STEP_ICONS: Record<StepKey, string> = {
  loan: 'cash-multiple',
  personal: 'account-outline',
  work: 'briefcase-outline',
  credit: 'credit-card-outline',
  review: 'clipboard-check-outline',
};

function display(f: FieldDef, v: any, t: TFunc, lang: LangCode): string {
  if (isEmpty(v)) return '—';
  switch (f.kind) {
    case 'enum':
      return optionLabel(lang, f.key, String(v));
    case 'amount':
      return inr(Number(v));
    case 'tenure':
      return t('common.months', { n: v });
    case 'bool':
      return v ? t('common.yes') : t('common.no');
    default:
      return String(v);
  }
}

function errorMessages(errs: Record<string, { message: string }> | undefined, keys: string[]) {
  const out: Record<string, string> = {};
  for (const [k, e] of Object.entries(errs ?? {})) if (keys.includes(k)) out[k] = e.message;
  return out;
}

/**
 * The form journey: 4 short steps and a review. Every field also takes a
 * spoken answer (tap its mic). Each step is saved to the server, so a customer
 * who stops can resume from the reminder link, by voice or by form.
 */
export default function ApplyStep() {
  const t = useT();
  const lang = useLang();
  const params = useLocalSearchParams<{ step?: string; amount?: string; tenure?: string }>();
  const voice = useVoiceInput();
  const config = useApp((s) => s.config);
  const [step, setStep] = useState<StepKey>((STEPS as string[]).includes(params.step ?? '') ? (params.step as StepKey) : 'loan');
  const [app, setApp] = useState<Application | null>(null);
  const [data, setData] = useState<Record<string, any>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [notice, setNotice] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busy, setBusy] = useState<'save' | 'submit' | null>(null);
  const [consentShare, setConsentShare] = useState(false);
  const [consentBureau, setConsentBureau] = useState(false);
  const [listeningField, setListeningField] = useState<string | null>(null);

  const index = STEPS.indexOf(step);

  // Load (or start) the application this form edits.
  useEffect(() => {
    (async () => {
      try {
        const active = useApp.getState().activeApp;
        const a =
          active && EDITABLE.includes(active.status)
            ? (await api.application(active.id)).application
            : (await api.startApplication({ channel: 'form', language: lang })).application;
        const prefill: Record<string, any> = {};
        if (params.amount && isEmpty(a.data.loan_amount)) prefill.loan_amount = Number(params.amount);
        if (params.tenure && isEmpty(a.data.tenure_months)) prefill.tenure_months = Number(params.tenure);
        setApp(a);
        setData({ ...a.data, ...prefill });
        setConsentShare(!!a.consent_given);
        useApp.getState().setActiveApp(a);
        track('form_opened', { step, progress: a.progress_pct });
      } catch (e) {
        setLoadError((e as ApiError).isNetwork ? t('common.error_network') : (e as Error).message);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Tell the server which screen the customer is on: the admin drop-off funnel uses it.
  useEffect(() => {
    if (app) api.updateApplication(app.id, { data: {}, step }).catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [app?.id, step]);

  const goTo = (s: StepKey) => {
    voice.cancel();
    setListeningField(null);
    setErrors({});
    setNotice(null);
    setStep(s);
    router.setParams({ step: s });
  };

  const change = (key: string, v: any) => {
    setData((d) => ({ ...d, [key]: v }));
    setErrors((e) => {
      if (!e[key]) return e;
      const { [key]: _, ...rest } = e;
      return rest;
    });
  };

  /** Save this step's answers. Returns false when something needs fixing. */
  const save = async (validate: boolean): Promise<boolean> => {
    if (!app) return false;
    const fields = fieldsFor(step, data);
    if (validate) {
      const local: Record<string, string> = {};
      for (const f of fields) {
        const v = data[f.key];
        if (isRequired(f, data) && isEmpty(v)) local[f.key] = t('form.required_missing');
        else if (!isEmpty(v) && ['amount', 'int', 'float'].includes(f.kind)) {
          const n = Number(v);
          if (Number.isNaN(n) || (f.min != null && n < f.min) || (f.max != null && n > f.max))
            local[f.key] = f.hint ? t(`field.${f.key}_hint`) : t('form.fix_errors');
        }
      }
      if (Object.keys(local).length) {
        setErrors(local);
        setNotice(t('form.fix_errors'));
        return false;
      }
    }
    const changes: Record<string, any> = {};
    for (const f of fields) {
      let v = data[f.key];
      if (isEmpty(v)) continue;
      if (f.kind === 'float' && typeof v === 'string') v = Number(v);
      if (v !== app.data[f.key]) changes[f.key] = v;
    }
    if (!Object.keys(changes).length) return true;
    setBusy('save');
    try {
      const res = await api.updateApplication(app.id, { data: changes, channel: 'form' });
      const errs = errorMessages(res.errors, Object.keys(changes));
      setApp(res.application);
      useApp.getState().setActiveApp(res.application);
      setData((d) => ({ ...res.application.data, ...Object.fromEntries(Object.keys(errs).map((k) => [k, d[k]])) }));
      if (Object.keys(errs).length) {
        setErrors(errs);
        setNotice(t('form.fix_errors'));
        return false;
      }
      return true;
    } catch (e) {
      const err = e as ApiError;
      setNotice(err.isNetwork ? t('common.error_network') : err.message);
      return false;
    } finally {
      setBusy(null);
    }
  };

  const next = async () => {
    if (await save(true)) {
      track('form_step_done', { step });
      goTo(STEPS[index + 1]);
    }
  };

  const back = () => {
    if (index > 0) goTo(STEPS[index - 1]);
    else if (router.canGoBack()) router.back();
    else router.replace('/home');
  };

  const speakInstead = async () => {
    await save(false);
    router.push('/voice');
  };

  const micFor = (f: FieldDef) => async () => {
    if (listeningField === f.key) return voice.stop();
    if (voice.mode === 'none') return setNotice(t('voice.unavailable'));
    voice.cancel();
    setNotice(null);
    setListeningField(f.key);
    const ok = await voice.start(lang, {
      onFinal: async (text) => {
        setListeningField(null);
        try {
          const r = await api.parse(f.key, text, lang);
          if (r.ok && r.value != null) change(f.key, r.value);
          else setErrors((e) => ({ ...e, [f.key]: r.message || t('form.not_understood') }));
        } catch {
          setErrors((e) => ({ ...e, [f.key]: t('form.not_understood') }));
        }
      },
      onError: (code) => {
        setListeningField(null);
        setNotice(code === 'not-allowed' ? t('voice.permission') : code === 'no-speech' ? t('voice.no_speech') : t('voice.unavailable'));
      },
    });
    if (!ok) setListeningField(null);
  };

  const findOffers = async () => {
    if (!app) return;
    if (!consentShare) return setNotice(t('form.consent_needed'));
    setBusy('submit');
    setNotice(null);
    try {
      await api.consent(app.id, { share_with_lenders: true, bureau_check: consentBureau, method: 'tap' });
      const res = await api.submit(app.id);
      useApp.getState().setActiveApp(res.application);
      track('offers_generated', { via: 'form', count: res.offers.length });
      router.replace(`/offers/${app.id}`);
    } catch (e) {
      const err = e as ApiError;
      const missing: string[] | undefined = err.data?.detail?.missing;
      if (missing?.length) {
        const first = STEPS.find((s) => missingIn(s, data).length > 0);
        if (first) goTo(first);
      }
      setNotice(err.isNetwork ? t('common.error_network') : err.message);
    } finally {
      setBusy(null);
    }
  };

  if (loadError)
    return (
      <Screen header={<Header title={t('step.loan')} />}>
        <Banner tone="danger">{loadError}</Banner>
        <Button title={t('common.retry')} style={{ marginTop: 16 }} onPress={() => router.replace(`/apply/${step}`)} />
      </Screen>
    );
  if (!app)
    return (
      <Screen scroll={false} header={<Header title={t(`step.${step}`)} />}>
        <Loading />
      </Screen>
    );

  const isReview = step === 'review';
  const missingSteps = STEPS.filter((s) => s !== 'review' && missingIn(s, data).length > 0);

  return (
    <Screen
      key={step}
      edges={['top', 'bottom']}
      header={
        <Header
          onBack={back}
          title={t(`step.${step}`)}
          subtitle={t('step.counter', { n: index + 1, total: STEPS.length })}
          right={
            <Pressable onPress={speakInstead} style={styles.speak} accessibilityRole="button" accessibilityLabel={t('form.switch_voice')}>
              <Icon name="microphone" size={18} color="#fff" />
              <Txt v="caption" color="#fff" style={{ fontFamily: fonts.bodyBold }}>
                {t('tab.bolo')}
              </Txt>
            </Pressable>
          }
        />
      }
      footer={
        <View style={styles.footer}>
          {isReview ? (
            <Button title={t('form.find_offers')} icon="hand-coin-outline" onPress={findOffers} disabled={!consentShare || missingSteps.length > 0} loading={busy === 'submit'} />
          ) : (
            <Button title={t('common.next')} iconRight="arrow-right" onPress={next} loading={busy === 'save'} />
          )}
        </View>
      }
    >
      {/* Step tracker */}
      <Row gap={6} style={{ marginBottom: 20 }}>
        {STEPS.map((s, i) => (
          <Pressable
            key={s}
            disabled={i >= index}
            onPress={() => goTo(s)}
            style={[styles.seg, { backgroundColor: i < index ? colors.green : i === index ? colors.accent : colors.line }]}
            accessibilityRole="button"
            accessibilityLabel={t(`step.${s}`)}
          />
        ))}
      </Row>
      <Row gap={12} style={{ marginBottom: 18 }}>
        <View style={styles.stepIcon}>
          <Icon name={STEP_ICONS[step]} size={26} color={colors.accentDark} />
        </View>
        <View style={{ flex: 1 }}>
          <Txt v="h1">{isReview ? t('form.review_title') : t(`step.${step}`)}</Txt>
          {!isReview ? <Txt v="caption">{t('form.mic_hint')}</Txt> : null}
        </View>
      </Row>

      {notice ? (
        <Banner tone="warning" style={{ marginBottom: 16 }}>
          {notice}
        </Banner>
      ) : null}

      {!isReview ? (
        <>
          {step === 'credit' ? (
            <VerifyIdentity
              applicationId={app.id}
              pan={data.pan ?? data.pan_masked}
              onApplication={(a) => {
                setApp(a);
                setData((d) => ({ ...d, ...a.data }));
                useApp.getState().setActiveApp(a);
              }}
            />
          ) : null}
          {fieldsFor(step, data)
            // When the PAN check is connected it owns the PAN: one input, not two.
            .filter((f) => !(f.key === 'pan' && step === 'credit' && config?.verification?.pan))
            .map((f) => (
              <JourneyField
                key={f.key}
                def={f}
                value={data[f.key]}
                error={errors[f.key]}
                required={isRequired(f, data)}
                onChange={(v) => change(f.key, v)}
                onMic={micFor(f)}
                listening={listeningField === f.key}
              />
            ))}
        </>
      ) : (
        <>
          {app.status === 'offers_ready' ? (
            <Banner tone="info" style={{ marginBottom: 14 }}>
              {t('form.offers_ready_note')}
            </Banner>
          ) : null}
          {STEPS.filter((s) => s !== 'review').map((s) => (
            <Card key={s} style={{ marginBottom: 12 }}>
              <Row style={{ justifyContent: 'space-between', marginBottom: 8 }}>
                <Row gap={8}>
                  <Icon name={STEP_ICONS[s]} size={20} color={colors.accentDark} />
                  <Txt v="h3">{t(`step.${s}`)}</Txt>
                </Row>
                <Pressable onPress={() => goTo(s)} hitSlop={10} accessibilityRole="button">
                  <Txt v="smallStrong" color={colors.accentDark}>
                    {t('common.edit')}
                  </Txt>
                </Pressable>
              </Row>
              {fieldsFor(s, data).map((f) => {
                const missing = isRequired(f, data) && isEmpty(data[f.key]);
                if (isEmpty(data[f.key]) && !missing) return null;
                return (
                  <Row key={f.key} gap={10} style={styles.reviewRow}>
                    <Txt v="small" style={{ flex: 1 }}>
                      {t(`field.${f.key}`)}
                    </Txt>
                    <Txt v="smallStrong" color={missing ? colors.danger : colors.text} style={{ flex: 1, textAlign: 'right' }}>
                      {missing ? t('form.required_missing') : display(f, data[f.key], t, lang)}
                    </Txt>
                  </Row>
                );
              })}
            </Card>
          ))}

          <Card style={{ marginTop: 6, borderWidth: 2, borderColor: colors.ink }}>
            <Row gap={10} style={{ marginBottom: 6 }}>
              <Icon name="shield-account-outline" size={24} />
              <Txt v="h3">{t('form.consent_title')}</Txt>
            </Row>
            <CheckRow checked={consentShare} onToggle={() => setConsentShare((v) => !v)}>
              <Txt v="small" color={colors.text}>
                {t('form.consent_share')}
              </Txt>
            </CheckRow>
            <CheckRow checked={consentBureau} onToggle={() => setConsentBureau((v) => !v)}>
              <Txt v="small" color={colors.text}>
                {t('form.consent_bureau')}
              </Txt>
            </CheckRow>
            <Txt v="caption" style={{ marginTop: 6 }}>
              {t('form.consent_note')}
            </Txt>
          </Card>
          <Row gap={6} style={{ justifyContent: 'center', marginTop: 16 }}>
            <Icon name="shield-lock-outline" size={16} color={colors.green} />
            <Txt v="caption" color={colors.green}>
              {t('common.safety')}
            </Txt>
          </Row>
        </>
      )}

      <Modal visible={busy === 'submit'} transparent animationType="fade">
        <View style={styles.overlay}>
          <View style={styles.finding}>
            <ActivityIndicator size="large" color={colors.accent} />
            <Txt v="h3" center>
              {t('form.finding')}
            </Txt>
          </View>
        </View>
      </Modal>
    </Screen>
  );
}

const styles = StyleSheet.create({
  speak: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: colors.accent,
    paddingHorizontal: 12,
    height: 36,
    borderRadius: 18,
  },
  seg: { flex: 1, height: 6, borderRadius: 3 },
  stepIcon: { width: 52, height: 52, borderRadius: 16, backgroundColor: colors.accentSoft, alignItems: 'center', justifyContent: 'center' },
  reviewRow: { paddingVertical: 8, borderTopWidth: 1, borderTopColor: colors.line, alignItems: 'flex-start' },
  footer: { paddingHorizontal: 20, paddingTop: 10, paddingBottom: 14, backgroundColor: colors.bg, borderTopWidth: 1, borderTopColor: colors.line },
  overlay: { flex: 1, backgroundColor: colors.overlay, alignItems: 'center', justifyContent: 'center', padding: 32 },
  finding: { backgroundColor: '#fff', borderRadius: radius.lg, padding: 28, gap: 16, alignItems: 'center', width: '100%', ...shadow.raised },
});
