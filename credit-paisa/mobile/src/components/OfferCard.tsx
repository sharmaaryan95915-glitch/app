import { StyleSheet, View } from 'react-native';

import { useT } from '@/i18n';
import { inr } from '@/lib/format';
import { colors, fonts, radius } from '@/lib/theme';
import type { LenderPublic, Offer } from '@/lib/types';

import { Badge, Button, Card, Icon, Row, Txt } from './ui';

export function LenderMark({ lender, size = 44 }: { lender: Pick<LenderPublic, 'name' | 'brand_color'>; size?: number }) {
  const initials = lender.name
    .replace(/\(.*?\)/g, '')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase())
    .join('');
  return (
    <View style={{ width: size, height: size, borderRadius: size * 0.3, backgroundColor: lender.brand_color || colors.ink, alignItems: 'center', justifyContent: 'center' }}>
      <Txt v="h3" color="#fff" style={{ fontSize: size * 0.38, lineHeight: size * 0.5 }}>
        {initials}
      </Txt>
    </View>
  );
}

function Stat({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <View style={{ flex: 1 }}>
      <Txt v="caption">{label}</Txt>
      <Txt v={strong ? 'number' : 'bodyStrong'} color={strong ? colors.ink : colors.text}>
        {value}
      </Txt>
    </View>
  );
}

export function OfferCard({ offer, onApply, onDetails, applying }: { offer: Offer; onApply: () => void; onDetails: () => void; applying?: boolean }) {
  const t = useT();
  const best = offer.rank === 1;
  const l = offer.lender;
  return (
    <Card style={[{ padding: 0, overflow: 'hidden', marginBottom: 14 }, best && { borderWidth: 2, borderColor: colors.saffron }]}>
      {best ? (
        <View style={styles.ribbon}>
          <Icon name="star-four-points-outline" size={14} color="#fff" />
          <Txt v="caption" color="#fff" style={{ fontFamily: fonts.bodyBold }}>
            {t('offers.best')}
          </Txt>
        </View>
      ) : null}
      <View style={{ padding: 16, paddingTop: best ? 38 : 16, gap: 14 }}>
        <Row gap={12}>
          <LenderMark lender={l} />
          <View style={{ flex: 1 }}>
            <Txt v="h3" numberOfLines={2}>
              {l.name}
            </Txt>
            <Txt v="caption" numberOfLines={1}>
              {l.type}
              {l.rbi_reg_no ? ` · ${t('offers.rbi', { no: l.rbi_reg_no })}` : ''}
            </Txt>
          </View>
        </Row>
        <View style={styles.hero}>
          <Stat label={t('offers.amount')} value={inr(offer.amount)} strong />
          <View style={styles.vr} />
          <View style={{ flex: 1 }}>
            <Txt v="caption">{t('offers.emi')}</Txt>
            <Txt v="number" color={colors.saffronDark}>
              {inr(offer.emi)}
              <Txt v="caption">{t('common.per_month')}</Txt>
            </Txt>
          </View>
        </View>
        <Row gap={8}>
          <Stat label={t('offers.tenure')} value={t('common.months', { n: offer.tenure_months ?? '—' })} />
          <Stat label={t('offers.rate')} value={offer.interest_rate != null ? `${offer.interest_rate}%` : '—'} />
          <Stat label="APR" value={offer.apr != null ? `${offer.apr}%` : '—'} />
        </Row>
        <Row gap={14} wrap>
          <Row gap={6}>
            <Icon name="receipt-text-outline" size={16} color={colors.muted} />
            <Txt v="caption">
              {t('offers.fee')}: {inr(offer.processing_fee)}
            </Txt>
          </Row>
          <Row gap={6}>
            <Icon name="lightning-bolt-outline" size={16} color={colors.muted} />
            <Txt v="caption">
              {t('offers.disbursal')}: {l.disbursal_time}
            </Txt>
          </Row>
        </Row>
        <Button
          title={t('offers.apply_now')}
          accessibilityLabel={t('offers.apply', { lender: l.name.replace(/\s*\(Demo\)/, '') })}
          iconRight="open-in-new"
          onPress={onApply}
          loading={applying}
        />
        <Button title={t('offers.details')} variant="ghost" size="sm" onPress={onDetails} />
      </View>
    </Card>
  );
}

export function NotEligibleRow({ offer }: { offer: Offer }) {
  return (
    <View style={styles.ne}>
      <LenderMark lender={offer.lender} size={36} />
      <View style={{ flex: 1, gap: 2 }}>
        <Txt v="smallStrong">{offer.lender.name}</Txt>
        {offer.reasons.slice(0, 2).map((r) => (
          <Txt key={r} v="caption">
            • {r}
          </Txt>
        ))}
      </View>
      <Badge label={offer.lender.type} />
    </View>
  );
}

const styles = StyleSheet.create({
  ribbon: {
    position: 'absolute',
    top: 0,
    right: 0,
    zIndex: 2,
    flexDirection: 'row',
    gap: 4,
    alignItems: 'center',
    backgroundColor: colors.saffron,
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderBottomLeftRadius: radius.md,
  },
  hero: { flexDirection: 'row', backgroundColor: colors.bg, borderRadius: radius.md, padding: 14, gap: 12 },
  vr: { width: 1, backgroundColor: colors.line },
  ne: { flexDirection: 'row', gap: 12, alignItems: 'flex-start', paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: colors.line },
});
