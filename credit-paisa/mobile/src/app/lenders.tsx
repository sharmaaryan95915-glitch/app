import * as WebBrowser from 'expo-web-browser';
import { useEffect, useState } from 'react';
import { View } from 'react-native';

import { LenderMark } from '@/components/OfferCard';
import { Badge, Banner, Card, EmptyState, Header, Icon, Loading, Row, Screen, Txt } from '@/components/ui';
import { useT } from '@/i18n';
import { api, ApiError } from '@/lib/api';
import { inrShort } from '@/lib/format';
import { useApp } from '@/lib/store';
import { colors } from '@/lib/theme';
import type { LenderPublic } from '@/lib/types';

/** Every partner lender (the regulated entity that lends), as RBI asks LSPs to disclose. */
export default function Lenders() {
  const t = useT();
  const config = useApp((s) => s.config);
  const [lenders, setLenders] = useState<LenderPublic[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .lenders()
      .then((r) => setLenders(r.lenders))
      .catch((e: ApiError) => setError(e.isNetwork ? t('common.error_network') : e.message));
  }, [t]);

  return (
    <Screen header={<Header title={t('lenders.title')} />}>
      <Txt v="small" style={{ marginBottom: 16 }}>
        {t('lenders.subtitle')}
      </Txt>
      {error ? <Banner tone="danger">{error}</Banner> : null}
      {!lenders && !error ? <Loading /> : null}
      {lenders?.length === 0 ? <EmptyState icon="bank-outline" title={t('lenders.empty')} /> : null}
      {lenders?.map((l) => (
        <Card key={l.id} style={{ marginBottom: 12, gap: 10 }} onPress={l.kfs_url ? () => void WebBrowser.openBrowserAsync(l.kfs_url!) : undefined}>
          <Row gap={12}>
            <LenderMark lender={l} />
            <View style={{ flex: 1 }}>
              <Txt v="h3">{l.name}</Txt>
              <Txt v="caption">{l.rbi_reg_no ? t('offers.rbi', { no: l.rbi_reg_no }) : l.type}</Txt>
            </View>
            <Badge label={l.type} />
          </Row>
          <Row gap={16} wrap>
            <Row gap={6}>
              <Icon name="percent-outline" size={16} color={colors.muted} />
              <Txt v="caption">{t('lenders.rate', { min: l.interest_min, max: l.interest_max })}</Txt>
            </Row>
            <Row gap={6}>
              <Icon name="cash" size={16} color={colors.muted} />
              <Txt v="caption">{t('lenders.amount', { min: inrShort(l.min_amount), max: inrShort(l.max_amount) })}</Txt>
            </Row>
            <Row gap={6}>
              <Icon name="lightning-bolt-outline" size={16} color={colors.muted} />
              <Txt v="caption">{l.disbursal_time}</Txt>
            </Row>
          </Row>
          {l.products?.length ? (
            <Row gap={6} wrap>
              {l.products.slice(0, 4).map((p) => (
                <Badge key={p} label={p.replace(/_/g, ' ')} color={colors.saffronDark} bg={colors.saffronSoft} />
              ))}
            </Row>
          ) : null}
        </Card>
      ))}
      {config?.legal.lenders_url ? (
        <Card onPress={() => void WebBrowser.openBrowserAsync(config.legal.lenders_url)} style={{ marginTop: 6 }}>
          <Row gap={10}>
            <Icon name="open-in-new" size={20} color={colors.saffronDark} />
            <Txt v="smallStrong" color={colors.saffronDark}>
              {t('lenders.title')} · creditpaisa
            </Txt>
          </Row>
        </Card>
      ) : null}
    </Screen>
  );
}
