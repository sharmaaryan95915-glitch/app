import { router } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { RefreshControl, View } from 'react-native';

import { Card, EmptyState, Header, Icon, Loading, Row, Screen, Txt } from '@/components/ui';
import { useT } from '@/i18n';
import { api } from '@/lib/api';
import { timeAgo } from '@/lib/format';
import { routeForLink } from '@/lib/push';
import { colors } from '@/lib/theme';
import type { AppNotification } from '@/lib/types';

const CHANNEL_ICON: Record<string, string> = {
  push: 'bell-ring-outline',
  sms: 'message-text-outline',
  whatsapp: 'whatsapp',
  email: 'email-outline',
};

/** Reminders and updates sent to the customer (push, SMS, WhatsApp, email). */
export default function Notifications() {
  const t = useT();
  const [items, setItems] = useState<AppNotification[] | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(
    () =>
      api.notifications().then(
        (r) => setItems(r.notifications),
        () => setItems((prev) => prev ?? []),
      ),
    [],
  );

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <Screen
      header={<Header title={t('notif.title')} />}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          tintColor={colors.saffron}
          onRefresh={async () => {
            setRefreshing(true);
            await load();
            setRefreshing(false);
          }}
        />
      }
    >
      {items === null ? <Loading /> : null}
      {items?.length === 0 ? <EmptyState icon="bell-sleep-outline" title={t('notif.empty')} /> : null}
      {items?.map((n) => {
        const route = routeForLink(n.link);
        return (
          <Card key={n.id} style={{ marginBottom: 10 }} onPress={route ? () => router.push(route as never) : undefined}>
            <Row gap={12} style={{ alignItems: 'flex-start' }}>
              <View style={{ width: 40, height: 40, borderRadius: 12, backgroundColor: colors.saffronSoft, alignItems: 'center', justifyContent: 'center' }}>
                <Icon name={CHANNEL_ICON[n.channel] ?? 'bell-outline'} size={20} color={colors.saffronDark} />
              </View>
              <View style={{ flex: 1, gap: 2 }}>
                {n.subject ? <Txt v="smallStrong">{n.subject}</Txt> : null}
                <Txt v="small" color={colors.text}>
                  {n.body}
                </Txt>
                <Row style={{ justifyContent: 'space-between', marginTop: 4 }}>
                  <Txt v="caption">{timeAgo(n.created_at, t)}</Txt>
                  {route ? (
                    <Txt v="caption" color={colors.saffronDark} style={{ fontWeight: '600' }}>
                      {t('notif.open')} ›
                    </Txt>
                  ) : null}
                </Row>
              </View>
            </Row>
          </Card>
        );
      })}
    </Screen>
  );
}
