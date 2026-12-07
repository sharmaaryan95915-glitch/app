import * as Linking from 'expo-linking';
import { useCallback, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { useLang, useT } from '@/i18n';
import { api } from '@/lib/api';
import { inr, shortDate, timeAgo } from '@/lib/format';
import { colors, fonts, radius, shadow } from '@/lib/theme';
import type { LenderStep, TrackedLender } from '@/lib/types';

import { LenderMark } from './OfferCard';
import { Badge, Button, Icon, Row, tap, Txt } from './ui';

const STAGES = ['clicked', 'applied', 'approved', 'disbursed'] as const;

const STEP_ICONS: Record<string, string> = {
  kyc: 'card-account-details-outline',
  video_kyc: 'video-outline',
  documents: 'file-upload-outline',
  selfie: 'camera-outline',
  bank_verification: 'bank-outline',
  nach: 'bank-transfer',
  emandate: 'file-sign',
  agreement: 'file-document-edit-outline',
  reference: 'account-multiple-outline',
  physical_verification: 'home-search-outline',
  other: 'progress-check',
};

/** The four-stop rail from "opened the lender" to "money received". */
function StageRail({ stage, status }: { stage: TrackedLender['stage']; status: string }) {
  const t = useT();
  if (stage.rejected)
    return (
      <Row gap={8} style={styles.rejected}>
        <Icon name="close-circle-outline" size={18} color={colors.danger} />
        <Txt v="smallStrong" color={colors.danger} style={{ flex: 1 }}>
          {t('click.rejected')}
        </Txt>
      </Row>
    );
  return (
    <View style={styles.rail} accessibilityRole="progressbar" accessibilityLabel={t(`click.${status}`)}>
      {STAGES.map((s, i) => {
        const reached = i <= stage.index;
        return (
          <View key={s} style={styles.railCell}>
            <Row gap={0} style={{ alignItems: 'center' }}>
              <View style={[styles.line, { backgroundColor: i === 0 ? 'transparent' : reached ? colors.green : colors.line }]} />
              <View style={[styles.dot, reached && styles.dotOn, i === stage.index && styles.dotNow]}>
                {reached ? <Icon name="check" size={11} color="#fff" /> : null}
              </View>
              <View style={[styles.line, { backgroundColor: i === STAGES.length - 1 ? 'transparent' : i < stage.index ? colors.green : colors.line }]} />
            </Row>
            <Txt v="caption" center color={reached ? colors.green : colors.faint} style={{ fontSize: 10.5, marginTop: 3 }}>
              {t(`click.${s}`)}
            </Txt>
          </View>
        );
      })}
    </View>
  );
}

/** One thing the lender is waiting for, with its link. */
function StepRow({ step, onChanged }: { step: LenderStep; onChanged: () => void }) {
  const t = useT();
  const [busy, setBusy] = useState(false);
  const done = step.status === 'done' || step.status === 'not_needed';

  const open = useCallback(async () => {
    if (!step.open_url) return;
    tap();
    setBusy(true);
    try {
      await api.stepOpened(step.id);
    } catch {
      // Opening the lender's link matters more than recording that we did.
    }
    setBusy(false);
    onChanged();
    void Linking.openURL(step.open_url);
  }, [step.id, step.open_url, onChanged]);

  const markDone = useCallback(async () => {
    tap();
    setBusy(true);
    try {
      await api.stepDone(step.id);
      onChanged();
    } finally {
      setBusy(false);
    }
  }, [step.id, onChanged]);

  return (
    <View style={[styles.step, done && { backgroundColor: colors.greenSoft, borderColor: colors.greenSoft }]}>
      <Row gap={10}>
        <View style={[styles.stepIcon, done && { backgroundColor: colors.green }]}>
          <Icon name={done ? 'check' : (STEP_ICONS[step.kind] ?? STEP_ICONS.other)} size={18} color={done ? '#fff' : colors.accentDark} />
        </View>
        <View style={{ flex: 1 }}>
          <Txt v="smallStrong" style={done ? { textDecorationLine: 'line-through', color: colors.muted } : undefined}>
            {step.title}
          </Txt>
          <Txt v="caption">
            {done
              ? t('track.step_done')
              : step.status === 'opened'
                ? t('track.step_opened')
                : step.open_url
                  ? t('track.step_pending')
                  : t('track.no_link')}
          </Txt>
        </View>
      </Row>
      {step.instructions ? (
        <Txt v="caption" style={{ marginTop: 6 }}>
          {step.instructions}
        </Txt>
      ) : null}
      {!done ? (
        <Row gap={8} style={{ marginTop: 10 }}>
          {step.open_url ? (
            <Button title={t('track.open')} icon="open-in-new" size="sm" loading={busy} style={{ flex: 1 }} onPress={() => void open()} />
          ) : null}
          <Button
            title={t('track.mark_done')}
            variant="outline"
            size="sm"
            loading={busy}
            style={{ flex: step.open_url ? 1 : undefined }}
            onPress={() => void markDone()}
          />
        </Row>
      ) : null}
    </View>
  );
}

/** One lender: how far the application got and what it still wants from the customer. */
export function LenderTrackerCard({
  row,
  onChanged,
  onReportStatus,
}: {
  row: TrackedLender;
  onChanged: () => void;
  onReportStatus?: () => void;
}) {
  const t = useT();
  const lang = useLang();
  const [open, setOpen] = useState(row.pending_count > 0);
  const pending = row.tasks.filter((s) => s.status !== 'done' && s.status !== 'not_needed');
  const finished = row.tasks.filter((s) => s.status === 'done' || s.status === 'not_needed');

  return (
    <View style={styles.card}>
      <Row gap={11}>
        {row.lender ? <LenderMark lender={row.lender} size={40} /> : null}
        <View style={{ flex: 1 }}>
          <Txt v="bodyStrong">{row.lender?.name ?? '—'}</Txt>
          <Txt v="caption">
            {inr(row.amount)} · {t('track.updated', { time: timeAgo(row.updated_at ?? row.applied_at ?? '', t) })}
          </Txt>
        </View>
        <Badge label={t(`click.${row.status}`)} status={row.status} />
      </Row>

      <StageRail stage={row.stage} status={row.status} />

      {row.tasks.length ? (
        <>
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ expanded: open }}
            onPress={() => {
              tap();
              setOpen((v) => !v);
            }}
            style={styles.needs}
          >
            <Icon
              name={pending.length ? 'alert-circle-outline' : 'check-circle-outline'}
              size={18}
              color={pending.length ? colors.accentDark : colors.green}
            />
            <Txt v="smallStrong" style={{ flex: 1 }} color={pending.length ? colors.accentDark : colors.green}>
              {pending.length ? t(pending.length === 1 ? 'track.pending_one' : 'track.pending_many', { n: pending.length }) : t('track.all_done')}
            </Txt>
            <Icon name={open ? 'chevron-up' : 'chevron-down'} color={colors.muted} />
          </Pressable>
          {open ? (
            <View style={{ gap: 8 }}>
              {[...pending, ...finished].map((s) => (
                <StepRow key={s.id} step={s} onChanged={onChanged} />
              ))}
              <Txt v="caption" style={{ marginTop: 2 }}>
                {t('track.help')}
              </Txt>
            </View>
          ) : null}
        </>
      ) : (
        <Txt v="caption">
          {t('track.waiting', { lender: row.lender?.name ?? '', date: shortDate(row.applied_at ?? '', lang) })}
        </Txt>
      )}

      {onReportStatus && row.status !== 'disbursed' && row.status !== 'rejected' ? (
        <Pressable accessibilityRole="button" onPress={onReportStatus} hitSlop={8} style={{ alignSelf: 'flex-start' }}>
          <Row gap={6}>
            <Icon name="pencil-outline" size={16} color={colors.ink} />
            <Txt v="caption" color={colors.ink} style={{ fontFamily: fonts.bodySemi }}>
              {t('loans.update_status')}
            </Txt>
          </Row>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: '#fff',
    borderRadius: radius.lg,
    padding: 14,
    gap: 12,
    borderWidth: 1,
    borderColor: colors.line,
    ...shadow.card,
  },
  rail: { flexDirection: 'row' },
  railCell: { flex: 1 },
  dot: {
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: colors.line,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dotOn: { backgroundColor: colors.green },
  dotNow: { borderWidth: 3, borderColor: colors.greenSoft },
  line: { flex: 1, height: 3 },
  rejected: { backgroundColor: '#FDECEC', borderRadius: radius.sm, padding: 10 },
  needs: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 2 },
  step: {
    borderWidth: 1,
    borderColor: colors.lineCool,
    borderRadius: radius.md,
    padding: 11,
    backgroundColor: colors.bg,
  },
  stepIcon: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: colors.accentSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
