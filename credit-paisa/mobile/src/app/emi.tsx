import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { AmountInput } from '@/components/FormFields';
import { Button, Card, Chip, Field, Header, Icon, Row, Screen, Txt, tap } from '@/components/ui';
import { useT } from '@/i18n';
import { emi as emiOf, inr } from '@/lib/format';
import { TENURE_PRESETS } from '@/lib/journey';
import { colors, fonts, radius } from '@/lib/theme';

// Categorical slots 1-2 of the validated chart palette (blue, orange): checked
// with the dataviz validator on white; orange is under 3:1, so the amounts are
// always printed beside the bar (relief rule).
const SERIES = { principal: colors.blue, interest: colors.accent };
const RATES = [12, 16, 20, 24, 30];

/** EMI calculator: amount, yearly interest and tenure -> EMI, total interest and total repayable. */
export default function EmiCalculator() {
  const t = useT();
  const [amount, setAmount] = useState<number | undefined>(100000);
  const [rate, setRate] = useState(16);
  const [months, setMonths] = useState(24);

  const result = useMemo(() => {
    const p = amount ?? 0;
    const monthly = emiOf(p, rate, months);
    const total = monthly * months;
    return { monthly, total, interest: Math.max(0, total - p), principal: p };
  }, [amount, rate, months]);

  const stepRate = (d: number) => setRate((r) => Math.min(40, Math.max(1, Math.round((r + d) * 2) / 2)));
  const share = result.total > 0 ? result.principal / result.total : 1;

  return (
    <Screen header={<Header title={t('emi.title')} />}>
      <Field label={t('emi.amount')}>
        <AmountInput value={amount} onChange={setAmount} presets={[50000, 100000, 200000, 500000]} />
      </Field>

      <Field label={t('emi.rate')}>
        <Row gap={12}>
          <Pressable onPress={() => (tap(), stepRate(-0.5))} style={styles.step} accessibilityRole="button" accessibilityLabel="-0.5%">
            <Icon name="minus" />
          </Pressable>
          <View style={styles.rateBox}>
            <Txt v="h1" style={{ fontFamily: fonts.bodyBold }}>{`${rate}%`}</Txt>
          </View>
          <Pressable onPress={() => (tap(), stepRate(0.5))} style={styles.step} accessibilityRole="button" accessibilityLabel="+0.5%">
            <Icon name="plus" />
          </Pressable>
        </Row>
        <Row wrap gap={8} style={{ marginTop: 10 }}>
          {RATES.map((r) => (
            <Chip key={r} label={`${r}%`} selected={rate === r} onPress={() => setRate(r)} />
          ))}
        </Row>
      </Field>

      <Field label={t('emi.tenure')}>
        <Row wrap gap={8}>
          {TENURE_PRESETS.map((m) => (
            <Chip key={m} label={t('common.months', { n: m })} selected={months === m} onPress={() => setMonths(m)} />
          ))}
        </Row>
      </Field>

      <Card style={{ gap: 14 }}>
        <View>
          <Txt v="small">{t('emi.result')}</Txt>
          <Txt v="body" style={styles.hero}>
            {inr(result.monthly)}
            <Txt v="small">{t('common.per_month')}</Txt>
          </Txt>
        </View>

        {/* Thin segmented bar: principal vs interest; the figures are listed below it */}
        <View
          style={styles.bar}
          accessible
          accessibilityLabel={`${t('emi.principal')} ${inr(result.principal)}, ${t('emi.interest')} ${inr(result.interest)}`}
        >
          {result.principal > 0 ? <View style={{ flex: share, backgroundColor: SERIES.principal, borderRadius: 4 }} /> : null}
          {result.interest > 0 ? <View style={{ flex: 1 - share, backgroundColor: SERIES.interest, borderRadius: 4 }} /> : null}
        </View>

        <View style={{ gap: 8 }}>
          <Row gap={10}>
            <View style={[styles.swatch, { backgroundColor: SERIES.principal }]} />
            <Txt v="small" style={{ flex: 1 }}>
              {t('emi.principal')}
            </Txt>
            <Txt v="smallStrong" style={styles.num}>
              {inr(result.principal)}
            </Txt>
          </Row>
          <Row gap={10}>
            <View style={[styles.swatch, { backgroundColor: SERIES.interest }]} />
            <Txt v="small" style={{ flex: 1 }}>
              {t('emi.total_interest')}
            </Txt>
            <Txt v="smallStrong" style={styles.num}>
              {inr(result.interest)}
            </Txt>
          </Row>
          <View style={{ height: 1, backgroundColor: colors.line, marginVertical: 2 }} />
          <Row gap={10}>
            <View style={[styles.swatch, { backgroundColor: 'transparent' }]} />
            <Txt v="bodyStrong" style={{ flex: 1 }}>
              {t('emi.total')}
            </Txt>
            <Txt v="bodyStrong" style={styles.num}>
              {inr(result.total)}
            </Txt>
          </Row>
        </View>
      </Card>

      <Button
        title={t('emi.cta')}
        icon="magnify"
        style={{ marginTop: 18 }}
        disabled={!amount || amount < 5000}
        onPress={() => router.push({ pathname: '/apply/[step]', params: { step: 'loan', amount: String(amount), tenure: String(months) } })}
      />
      <Txt v="caption" center style={{ marginTop: 10 }}>
        {t('offers.indicative')}
      </Txt>
    </Screen>
  );
}

const styles = StyleSheet.create({
  step: { width: 52, height: 52, borderRadius: 26, backgroundColor: '#fff', borderWidth: 1.5, borderColor: colors.lineCool, alignItems: 'center', justifyContent: 'center' },
  rateBox: { flex: 1, height: 56, borderRadius: radius.md, backgroundColor: '#fff', borderWidth: 1.5, borderColor: colors.lineCool, alignItems: 'center', justifyContent: 'center' },
  hero: { fontFamily: fonts.bodyBold, fontSize: 48, lineHeight: 60, color: colors.ink },
  bar: { flexDirection: 'row', height: 8, gap: 2 },
  swatch: { width: 10, height: 10, borderRadius: 2 },
  num: { fontVariant: ['tabular-nums'] },
});
