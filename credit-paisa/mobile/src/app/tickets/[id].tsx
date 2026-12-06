import { useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, TextInput, View, type ScrollViewInstance } from 'react-native';

import { Badge, Banner, Header, Icon, Loading, Row, Screen, Txt, tap } from '@/components/ui';
import { useLang, useT } from '@/i18n';
import { api, ApiError } from '@/lib/api';
import { shortDate, timeAgo } from '@/lib/format';
import { colors, fonts, radius, shadow } from '@/lib/theme';
import type { Ticket, TicketMessage } from '@/lib/types';

/** A support request: the conversation with the Credit Paisa team, replies and a rating. */
export default function TicketDetail() {
  const t = useT();
  const lang = useLang();
  const { id, created } = useLocalSearchParams<{ id: string; created?: string }>();
  const [ticket, setTicket] = useState<Ticket | null>(null);
  const [messages, setMessages] = useState<TicketMessage[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [reply, setReply] = useState('');
  const [sending, setSending] = useState(false);
  const [rated, setRated] = useState(false);
  const scroller = useRef<ScrollViewInstance>(null);

  const load = useCallback(async () => {
    try {
      const res = await api.ticket(id);
      setTicket(res.ticket);
      setMessages(res.messages);
      setError(null);
    } catch (e) {
      setError((e as ApiError).isNetwork ? t('common.error_network') : (e as Error).message);
    }
  }, [id, t]);

  // Refresh while open: staff replies arrive from the admin dashboard.
  useFocusEffect(
    useCallback(() => {
      void load();
      const timer = setInterval(() => void load(), 15000);
      return () => clearInterval(timer);
    }, [load]),
  );

  const send = async () => {
    const body = reply.trim();
    if (!body) return;
    setSending(true);
    try {
      const res = await api.replyTicket(id, body);
      setReply('');
      setTicket(res.ticket);
      setMessages((m) => [...m, res.message]);
      setTimeout(() => scroller.current?.scrollToEnd({ animated: true }), 80);
    } catch (e) {
      setError((e as ApiError).isNetwork ? t('common.error_network') : (e as Error).message);
    } finally {
      setSending(false);
    }
  };

  const rate = async (score: number) => {
    try {
      const res = await api.rateTicket(id, score);
      setTicket(res.ticket);
      setRated(true);
    } catch {
      // ignore
    }
  };

  const header = <Header title={ticket?.subject ?? t('help.my_tickets')} subtitle={ticket ? `${ticket.ref_no} · ${t(`ticket.cat.${ticket.category}`)}` : undefined} />;
  if (!ticket)
    return (
      <Screen scroll={!!error} header={header}>
        {error ? <Banner tone="danger">{error}</Banner> : <Loading />}
      </Screen>
    );

  const done = ticket.status === 'resolved' || ticket.status === 'closed';
  return (
    <Screen scroll={false} padded={false} edges={['top', 'bottom']} header={header}>
      <ScrollView ref={scroller} contentContainerStyle={{ padding: 20, gap: 12 }} onContentSizeChange={() => scroller.current?.scrollToEnd({ animated: false })}>
        {created ? <Banner tone="success">{t('ticket.created', { ref: ticket.ref_no })}</Banner> : null}
        <Row style={{ justifyContent: 'space-between' }}>
          <Badge label={t(`ticket.status.${ticket.status}`)} status={ticket.status} />
          <Txt v="caption">{shortDate(ticket.created_at, lang)}</Txt>
        </Row>
        {messages.map((m) =>
          m.author_type === 'system' ? (
            <Txt key={m.id} v="caption" center>
              {m.body}
            </Txt>
          ) : (
            <View key={m.id} style={[styles.bubble, m.author_type === 'customer' ? styles.mine : styles.theirs]}>
              {m.author_type === 'staff' ? (
                <Txt v="caption" color={colors.green} style={{ fontFamily: fonts.bodyBold }}>
                  {m.author_name || t('chat.staff')}
                </Txt>
              ) : null}
              <Txt v="body">{m.body}</Txt>
              <Txt v="caption" style={{ alignSelf: 'flex-end' }}>
                {timeAgo(m.created_at, t)}
              </Txt>
            </View>
          ),
        )}
        {done && !ticket.csat && !rated ? (
          <View style={styles.rate}>
            <Txt v="h3" center>
              {t('ticket.rate')}
            </Txt>
            <Row gap={10} style={{ justifyContent: 'center' }}>
              {[1, 2, 3, 4, 5].map((n) => (
                <Pressable
                  key={n}
                  onPress={() => {
                    tap();
                    void rate(n);
                  }}
                  hitSlop={6}
                  accessibilityRole="button"
                  accessibilityLabel={`${n}/5`}
                >
                  <Icon name="star-outline" size={36} color={colors.gold} />
                </Pressable>
              ))}
            </Row>
          </View>
        ) : null}
        {rated || ticket.csat ? (
          <Row gap={6} style={{ justifyContent: 'center' }}>
            {[1, 2, 3, 4, 5].map((n) => (
              <Icon key={n} name={n <= (ticket.csat ?? 0) ? 'star' : 'star-outline'} size={20} color={colors.gold} />
            ))}
            {rated ? <Txt v="caption">{t('ticket.thanks')}</Txt> : null}
          </Row>
        ) : null}
        {error ? <Banner tone="danger">{error}</Banner> : null}
      </ScrollView>
      <Row gap={8} style={styles.composer}>
        <TextInput
          value={reply}
          onChangeText={setReply}
          placeholder={t('ticket.reply_placeholder')}
          placeholderTextColor={colors.faint}
          multiline
          style={styles.input}
          maxLength={4000}
        />
        <Pressable
          onPress={() => {
            tap();
            void send();
          }}
          disabled={sending || !reply.trim()}
          style={[styles.send, (sending || !reply.trim()) && { opacity: 0.5 }]}
          accessibilityRole="button"
          accessibilityLabel={t('common.send')}
        >
          <Icon name="send" color="#fff" />
        </Pressable>
      </Row>
    </Screen>
  );
}

const styles = StyleSheet.create({
  bubble: { maxWidth: '86%', padding: 12, borderRadius: 16, gap: 4 },
  mine: { alignSelf: 'flex-end', backgroundColor: colors.saffronSoft, borderTopRightRadius: 6 },
  theirs: { alignSelf: 'flex-start', backgroundColor: '#fff', borderTopLeftRadius: 6, ...shadow.card },
  rate: { backgroundColor: '#fff', borderRadius: radius.lg, padding: 16, gap: 10, ...shadow.card },
  composer: { paddingHorizontal: 16, paddingVertical: 10, borderTopWidth: 1, borderTopColor: colors.line, backgroundColor: colors.bg, alignItems: 'flex-end' },
  input: {
    flex: 1,
    minHeight: 48,
    maxHeight: 120,
    borderRadius: radius.md,
    borderWidth: 1.5,
    borderColor: colors.lineCool,
    backgroundColor: '#fff',
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontFamily: fonts.body,
    fontSize: 16,
    color: colors.text,
  },
  send: { width: 48, height: 48, borderRadius: 24, backgroundColor: colors.saffron, alignItems: 'center', justifyContent: 'center' },
});
