import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Linking, Pressable, StyleSheet, View } from 'react-native';

import { Badge, Banner, Button, Card, Divider, Icon, ListItem, Row, Screen, SectionTitle, Txt, tap } from '@/components/ui';
import { useT } from '@/i18n';
import { api } from '@/lib/api';
import { digitsOnly, timeAgo } from '@/lib/format';
import { useApp } from '@/lib/store';
import { colors, radius } from '@/lib/theme';
import type { Ticket } from '@/lib/types';

const FAQ = [1, 2, 3, 4, 5, 6];

/** Tab 4: talk or chat with Saathi, raise a query or complaint, FAQs, contact and grievance officer. */
export default function Help() {
  const t = useT();
  const config = useApp((s) => s.config);
  const [tickets, setTickets] = useState<Ticket[] | null>(null);
  const [open, setOpen] = useState<number | null>(null);

  useFocusEffect(
    useCallback(() => {
      api
        .tickets()
        .then(({ tickets: list }) => setTickets(list))
        .catch(() => setTickets((prev) => prev ?? []));
    }, []),
  );

  const support = config?.support ?? {};
  const gro = config?.grievance_officer ?? {};
  const openUrl = (url: string) => void Linking.openURL(url).catch(() => undefined);

  return (
    <Screen>
      <View style={{ paddingTop: 12 }}>
        <Txt v="h1">{t('help.title')}</Txt>
        <Txt v="small">{t('help.subtitle')}</Txt>
      </View>

      <Row gap={12} style={{ marginTop: 18 }}>
        <Card style={[styles.tile, { backgroundColor: colors.ink }]} onPress={() => router.push('/voice')} accessibilityLabel={t('help.talk')}>
          <View style={[styles.tileIcon, { backgroundColor: colors.saffron }]}>
            <Icon name="microphone" color="#fff" size={26} />
          </View>
          <Txt v="h3" color="#fff">
            {t('help.talk')}
          </Txt>
          <Txt v="caption" color="rgba(255,255,255,0.8)">
            {t('help.talk_sub')}
          </Txt>
        </Card>
        <Card style={styles.tile} onPress={() => router.push('/chat')} accessibilityLabel={t('help.chat')}>
          <View style={[styles.tileIcon, { backgroundColor: colors.inkSoft }]}>
            <Icon name="chat-processing-outline" size={26} />
          </View>
          <Txt v="h3">{t('help.chat')}</Txt>
          <Txt v="caption">{t('help.chat_sub')}</Txt>
        </Card>
      </Row>

      <Button title={t('help.raise')} icon="clipboard-edit-outline" variant="outline" style={{ marginTop: 14 }} onPress={() => router.push('/tickets/new')} />

      <SectionTitle>{t('help.my_tickets')}</SectionTitle>
      <Card style={{ paddingVertical: 4 }}>
        {tickets === null ? (
          <Txt v="small" style={{ paddingVertical: 14 }}>
            {t('common.loading')}
          </Txt>
        ) : tickets.length === 0 ? (
          <Txt v="small" style={{ paddingVertical: 14 }}>
            {t('help.no_tickets')}
          </Txt>
        ) : (
          tickets.slice(0, 5).map((tk, i) => (
            <View key={tk.id}>
              {i > 0 ? <Divider style={{ marginVertical: 0 }} /> : null}
              <Pressable onPress={() => router.push(`/tickets/${tk.id}`)} style={styles.ticket} accessibilityRole="button">
                <View style={{ flex: 1, gap: 2 }}>
                  <Txt v="smallStrong" numberOfLines={1}>
                    {tk.subject}
                  </Txt>
                  <Txt v="caption">
                    {tk.ref_no} · {t(`ticket.cat.${tk.category}`)} · {t('help.updated', { time: timeAgo(tk.updated_at ?? tk.created_at, t) })}
                  </Txt>
                </View>
                <Badge label={t(`ticket.status.${tk.status}`)} status={tk.status} />
              </Pressable>
            </View>
          ))
        )}
      </Card>

      <SectionTitle>{t('help.faq')}</SectionTitle>
      <Card style={{ paddingVertical: 4 }}>
        {FAQ.map((n, i) => {
          const isOpen = open === n;
          return (
            <View key={n}>
              {i > 0 ? <Divider style={{ marginVertical: 0 }} /> : null}
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ expanded: isOpen }}
                onPress={() => {
                  tap();
                  setOpen(isOpen ? null : n);
                }}
                style={styles.faqQ}
              >
                <Txt v="bodyStrong" style={{ flex: 1 }}>
                  {t(`faq.q${n}`)}
                </Txt>
                <Icon name={isOpen ? 'chevron-up' : 'chevron-down'} color={colors.muted} />
              </Pressable>
              {isOpen ? (
                <Txt v="small" style={{ paddingBottom: 14 }}>
                  {t(`faq.a${n}`)}
                </Txt>
              ) : null}
            </View>
          );
        })}
      </Card>

      <SectionTitle>{t('help.contact')}</SectionTitle>
      <Card style={{ paddingVertical: 4 }}>
        {support.phone ? (
          <ListItem icon="phone-outline" title={t('help.call')} sub={support.phone} onPress={() => openUrl(`tel:${digitsOnly(support.phone!)}`)} />
        ) : null}
        {support.whatsapp ? (
          <ListItem icon="whatsapp" title={t('help.whatsapp')} sub={support.whatsapp} onPress={() => openUrl(`https://wa.me/${digitsOnly(support.whatsapp!)}`)} />
        ) : null}
        {support.email ? <ListItem icon="email-outline" title={t('help.email')} sub={support.email} onPress={() => openUrl(`mailto:${support.email}`)} /> : null}
        {support.hours ? (
          <Txt v="caption" style={{ paddingBottom: 12 }}>
            {t('help.hours', { hours: support.hours })}
          </Txt>
        ) : null}
      </Card>

      <SectionTitle>{t('help.grievance')}</SectionTitle>
      <Card style={{ gap: 6 }}>
        {gro.name ? <Txt v="bodyStrong">{gro.name}</Txt> : null}
        {gro.email ? (
          <Pressable onPress={() => openUrl(`mailto:${gro.email}`)} accessibilityRole="link">
            <Row gap={8}>
              <Icon name="email-outline" size={18} color={colors.saffronDark} />
              <Txt v="small" color={colors.saffronDark}>
                {gro.email}
              </Txt>
            </Row>
          </Pressable>
        ) : null}
        {gro.phone ? (
          <Pressable onPress={() => openUrl(`tel:${digitsOnly(gro.phone!)}`)} accessibilityRole="link">
            <Row gap={8}>
              <Icon name="phone-outline" size={18} color={colors.saffronDark} />
              <Txt v="small" color={colors.saffronDark}>
                {gro.phone}
              </Txt>
            </Row>
          </Pressable>
        ) : null}
        {gro.address ? <Txt v="caption">{gro.address}</Txt> : null}
        <Txt v="caption" style={{ marginTop: 6 }}>
          {t('help.grievance_note')}
        </Txt>
      </Card>

      <Banner tone="warning" style={{ marginTop: 20 }}>
        {t('faq.a6')}
      </Banner>
    </Screen>
  );
}

const styles = StyleSheet.create({
  tile: { flex: 1, gap: 6, minHeight: 150, borderRadius: radius.lg },
  tileIcon: { width: 48, height: 48, borderRadius: 16, alignItems: 'center', justifyContent: 'center', marginBottom: 6 },
  ticket: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 12 },
  faqQ: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 14, minHeight: 52 },
});
