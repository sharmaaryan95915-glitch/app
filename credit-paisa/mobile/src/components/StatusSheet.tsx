import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { AmountInput } from '@/components/FormFields';
import { Banner, Button, Icon, Sheet, Txt, tap } from '@/components/ui';
import { useT } from '@/i18n';
import { track } from '@/lib/analytics';
import { api, ApiError } from '@/lib/api';
import { colors, radius } from '@/lib/theme';
import type { LenderRedirect } from '@/lib/types';

type Choice = 'applied' | 'approved' | 'disbursed' | 'rejected' | 'not_applied';

const CHOICES: { key: Choice; icon: string; label: string }[] = [
  { key: 'applied', icon: 'file-check-outline', label: 'click.applied' },
  { key: 'approved', icon: 'check-decagram-outline', label: 'click.approved' },
  { key: 'disbursed', icon: 'cash-check', label: 'click.disbursed' },
  { key: 'rejected', icon: 'close-octagon-outline', label: 'click.rejected' },
  { key: 'not_applied', icon: 'clock-outline', label: 'click.not_applied' },
];

/**
 * "What happened with the lender?" Lenders also report back by postback; this
 * lets the customer tell us too, so reminders stop and the team sees progress.
 */
export function StatusSheet({ click, onClose, onSaved }: { click: LenderRedirect | null; onClose: () => void; onSaved: () => void }) {
  const t = useT();
  const [choice, setChoice] = useState<Choice | null>(null);
  const [amount, setAmount] = useState<number | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // A different lender redirect opens a clean form.
  const [shownFor, setShownFor] = useState(click);
  if (click !== shownFor) {
    setShownFor(click);
    setChoice(null);
    setAmount(click?.amount ?? undefined);
    setError(null);
  }

  const save = async () => {
    if (!click || !choice) return;
    setBusy(true);
    setError(null);
    try {
      await api.clickStatus(click.id, choice, choice === 'disbursed' ? amount : undefined);
      track('lender_status_reported', { status: choice });
      onSaved();
      onClose();
    } catch (e) {
      const err = e as ApiError;
      setError(err.isNetwork ? t('common.error_network') : err.message);
    } finally {
      setBusy(false);
    }
  };

  const lender = click?.lender?.name.replace(/\s*\(Demo\)/, '') ?? '';
  return (
    <Sheet visible={!!click} onClose={onClose} title={t('loans.status_question', { lender })}>
      <View style={{ gap: 10 }}>
        {CHOICES.map((c) => {
          const on = choice === c.key;
          return (
            <Pressable
              key={c.key}
              accessibilityRole="radio"
              accessibilityState={{ selected: on }}
              onPress={() => {
                tap();
                setChoice(c.key);
              }}
              style={[styles.opt, on && styles.optOn]}
            >
              <Icon name={c.icon} color={on ? '#fff' : colors.ink} />
              <Txt v="bodyStrong" color={on ? '#fff' : colors.text}>
                {t(c.label)}
              </Txt>
            </Pressable>
          );
        })}
        {choice === 'disbursed' ? <AmountInput value={amount} onChange={setAmount} /> : null}
        {error ? <Banner tone="danger">{error}</Banner> : null}
        <Button title={t('common.save')} onPress={save} disabled={!choice} loading={busy} style={{ marginTop: 6 }} />
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  opt: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 52,
    paddingHorizontal: 16,
    borderRadius: radius.md,
    backgroundColor: '#fff',
    borderWidth: 1.5,
    borderColor: colors.lineCool,
  },
  optOn: { backgroundColor: colors.ink, borderColor: colors.ink },
});
