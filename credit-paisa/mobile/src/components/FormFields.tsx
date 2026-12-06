import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { optionLabel, useLang, useT } from '@/i18n';
import { api } from '@/lib/api';
import { amountWords, digitsOnly, groupIndian, inrShort } from '@/lib/format';
import { AMOUNT_PRESETS, type FieldDef, OPTION_ICONS, TENURE_PRESETS } from '@/lib/journey';
import { colors, fonts, radius } from '@/lib/theme';

import { Chip, Field, Icon, Input, Row, tap, Txt } from './ui';

/** Big tappable option tiles (2 per row), chips, or a vertical list. */
export function OptionPicker({
  field,
  options,
  value,
  onChange,
  layout = 'grid',
}: {
  field: string;
  options: string[];
  value: string | undefined;
  onChange: (v: string) => void;
  layout?: 'grid' | 'chips' | 'list';
}) {
  const lang = useLang();
  if (layout === 'chips')
    return (
      <Row wrap gap={10}>
        {options.map((o) => (
          <Chip key={o} label={optionLabel(lang, field, o)} selected={value === o} onPress={() => onChange(o)} />
        ))}
      </Row>
    );
  if (layout === 'list')
    return (
      <View style={{ gap: 10 }}>
        {options.map((o, i) => {
          const selected = value === o;
          const tone = field === 'credit_score_range' ? ['#138808', '#5E9E1E', '#C98A00', '#C62828', colors.muted][i] : colors.ink;
          return (
            <Pressable
              key={o}
              accessibilityRole="radio"
              accessibilityState={{ checked: selected }}
              onPress={() => {
                tap();
                onChange(o);
              }}
              style={[styles.listOpt, selected && { borderColor: colors.ink, backgroundColor: colors.inkSoft }]}
            >
              <View style={[styles.swatch, { backgroundColor: tone }]} />
              <Txt v="bodyStrong" style={{ flex: 1 }}>
                {optionLabel(lang, field, o)}
              </Txt>
              <Icon name={selected ? 'radiobox-marked' : 'radiobox-blank'} color={selected ? colors.ink : colors.faint} />
            </Pressable>
          );
        })}
      </View>
    );
  return (
    <View style={styles.grid}>
      {options.map((o) => {
        const selected = value === o;
        const icon = OPTION_ICONS[`${field}.${o}`];
        return (
          <Pressable
            key={o}
            accessibilityRole="radio"
            accessibilityState={{ checked: selected }}
            onPress={() => {
              tap();
              onChange(o);
            }}
            style={({ pressed }) => [styles.tile, selected && styles.tileOn, pressed && { opacity: 0.85 }]}
          >
            {icon ? (
              <View style={[styles.tileIcon, selected && { backgroundColor: colors.saffron }]}>
                <Icon name={icon} size={26} color={selected ? '#fff' : colors.ink} />
              </View>
            ) : null}
            <Txt v="smallStrong" center color={selected ? colors.ink : colors.text} style={{ fontSize: 14.5 }}>
              {optionLabel(lang, field, o)}
            </Txt>
            {selected ? (
              <View style={styles.tick}>
                <Icon name="check" size={14} color="#fff" />
              </View>
            ) : null}
          </Pressable>
        );
      })}
    </View>
  );
}

/** Rupee amount with Indian digit grouping, words ("1.5 lakh") and quick picks. */
export function AmountInput({
  value,
  onChange,
  presets,
  invalid,
  placeholder,
}: {
  value: number | undefined;
  onChange: (v: number | undefined) => void;
  presets?: number[];
  invalid?: boolean;
  placeholder?: string;
}) {
  const lang = useLang();
  const [text, setText] = useState(value != null ? groupIndian(value) : '');
  // When the value changes from outside (a preset, Saathi, a server fix), show it,
  // unless it is what the customer is already typing.
  const [shown, setShown] = useState(value);
  if (value !== shown) {
    setShown(value);
    const current = digitsOnly(text);
    if ((value ?? '') !== (current === '' ? '' : Number(current))) setText(value != null ? groupIndian(value) : '');
  }
  return (
    <View>
      <Input
        big
        invalid={invalid}
        keyboardType="number-pad"
        inputMode="numeric"
        value={text}
        placeholder={placeholder ?? '0'}
        prefix={<Txt v="number" color={colors.saffronDark} style={{ fontSize: 24 }}>₹</Txt>}
        suffix={value ? <Txt v="smallStrong" color={colors.muted}>{amountWords(value, lang)}</Txt> : null}
        onChangeText={(s) => {
          const d = digitsOnly(s).slice(0, 9);
          setText(d ? groupIndian(Number(d)) : '');
          onChange(d ? Number(d) : undefined);
        }}
        maxLength={12}
        accessibilityLabel="Amount in rupees"
      />
      {presets?.length ? (
        <Row wrap gap={8} style={{ marginTop: 10 }}>
          {presets.map((p) => (
            <Chip key={p} label={inrShort(p).replace('.0K', 'K')} selected={value === p} onPress={() => onChange(p)} />
          ))}
        </Row>
      ) : null}
    </View>
  );
}

export function YesNo({ value, onChange }: { value: boolean | undefined; onChange: (v: boolean) => void }) {
  const t = useT();
  return (
    <Row gap={10}>
      <Chip label={t('common.yes')} icon="check" selected={value === true} onPress={() => onChange(true)} style={{ flex: 1, justifyContent: 'center' }} />
      <Chip label={t('common.no')} icon="close" selected={value === false} onPress={() => onChange(false)} style={{ flex: 1, justifyContent: 'center' }} />
    </Row>
  );
}

function PincodeInput({ value, onChange, invalid }: { value: string | undefined; onChange: (v: string | undefined) => void; invalid?: boolean }) {
  const t = useT();
  const [lookup, setLookup] = useState<{ pin: string; place: string } | null>(null);
  useEffect(() => {
    if (!value || value.length !== 6) return;
    let live = true;
    api
      .pincode(value)
      .then((r) => live && setLookup({ pin: value, place: r.city ? `${r.city}${r.state ? `, ${r.state}` : ''}` : t('form.pincode_unknown') }))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [value, t]);
  const place = lookup && lookup.pin === value ? lookup.place : null;
  return (
    <View>
      <Input
        keyboardType="number-pad"
        inputMode="numeric"
        maxLength={6}
        value={value ?? ''}
        invalid={invalid}
        placeholder="452001"
        prefix={<Icon name="map-marker-outline" color={colors.muted} />}
        onChangeText={(s) => onChange(digitsOnly(s).slice(0, 6) || undefined)}
        style={{ letterSpacing: 3 }}
      />
      {place ? (
        <Row gap={6} style={{ marginTop: 6 }}>
          <Icon name="check-circle" size={16} color={colors.green} />
          <Txt v="caption" color={colors.green}>
            {place}
          </Txt>
        </Row>
      ) : null}
    </View>
  );
}

/** One journey field with its label, the right input, and a mic to answer by voice. */
export function JourneyField({
  def,
  value,
  error,
  required,
  onChange,
  onMic,
  listening,
}: {
  def: FieldDef;
  value: any;
  error?: string | null;
  required: boolean;
  onChange: (v: any) => void;
  onMic?: () => void;
  listening?: boolean;
}) {
  const t = useT();
  const hint = def.hint ? t(`field.${def.key}_hint`) : undefined;
  const mic =
    onMic && def.kind !== 'bool' ? (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t('form.mic_hint')}
        onPress={() => {
          tap();
          onMic();
        }}
        hitSlop={8}
        style={[styles.mic, listening && { backgroundColor: colors.saffron }]}
      >
        <Icon name={listening ? 'stop' : 'microphone'} size={20} color={listening ? '#fff' : colors.saffronDark} />
      </Pressable>
    ) : null;

  let input: React.ReactNode = null;
  switch (def.kind) {
    case 'enum':
      input = <OptionPicker field={def.key} options={def.options ?? []} value={value} onChange={onChange} layout={def.layout} />;
      break;
    case 'amount':
      input = (
        <AmountInput
          value={value}
          onChange={onChange}
          invalid={!!error}
          presets={def.key === 'loan_amount' ? AMOUNT_PRESETS : def.key === 'existing_emi' ? [0, 2000, 5000, 10000] : undefined}
        />
      );
      break;
    case 'tenure':
      input = (
        <Row wrap gap={8}>
          {TENURE_PRESETS.map((m) => (
            <Chip key={m} label={t('common.months', { n: m })} selected={value === m} onPress={() => onChange(value === m ? undefined : m)} />
          ))}
        </Row>
      );
      break;
    case 'int':
    case 'float':
      input = (
        <Input
          keyboardType={def.kind === 'float' ? 'decimal-pad' : 'number-pad'}
          inputMode={def.kind === 'float' ? 'decimal' : 'numeric'}
          value={value == null ? '' : String(value)}
          invalid={!!error}
          maxLength={6}
          onChangeText={(s) => {
            const cleaned = def.kind === 'float' ? s.replace(/[^0-9.]/g, '') : digitsOnly(s);
            onChange(cleaned === '' ? undefined : def.kind === 'float' && cleaned.endsWith('.') ? cleaned : Number(cleaned));
          }}
        />
      );
      break;
    case 'pincode':
      input = <PincodeInput value={value} onChange={onChange} invalid={!!error} />;
      break;
    case 'bool':
      input = <YesNo value={value} onChange={onChange} />;
      break;
    case 'email':
      input = (
        <Input
          keyboardType="email-address"
          autoCapitalize="none"
          autoComplete="email"
          value={value ?? ''}
          invalid={!!error}
          placeholder="name@example.com"
          onChangeText={(s) => onChange(s.trim() || undefined)}
        />
      );
      break;
    case 'pan':
      input = (
        <Input
          autoCapitalize="characters"
          maxLength={10}
          value={value ?? ''}
          invalid={!!error}
          placeholder="ABCDE1234F"
          onChangeText={(s) => onChange(s.toUpperCase().replace(/[^A-Z0-9]/g, '') || undefined)}
          style={{ letterSpacing: 2, fontFamily: fonts.bodySemi }}
        />
      );
      break;
    default:
      input = (
        <Input
          value={value ?? ''}
          invalid={!!error}
          autoCapitalize="words"
          autoComplete={def.key === 'full_name' ? 'name' : 'off'}
          onChangeText={(s) => onChange(s || undefined)}
        />
      );
  }
  return (
    <Field label={t(`field.${def.key}`)} hint={hint} error={error} optional={!required} optionalLabel={t('common.optional')} right={mic}>
      {input}
    </Field>
  );
}

const styles = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  tile: {
    width: '48%',
    flexGrow: 1,
    minHeight: 104,
    borderRadius: radius.lg,
    backgroundColor: '#fff',
    borderWidth: 2,
    borderColor: colors.lineCool,
    padding: 12,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  tileOn: { borderColor: colors.saffron, backgroundColor: colors.saffronSoft },
  tileIcon: { width: 48, height: 48, borderRadius: 24, backgroundColor: colors.inkSoft, alignItems: 'center', justifyContent: 'center' },
  tick: {
    position: 'absolute',
    top: 8,
    right: 8,
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: colors.saffron,
    alignItems: 'center',
    justifyContent: 'center',
  },
  listOpt: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 56,
    paddingHorizontal: 16,
    borderRadius: radius.md,
    borderWidth: 2,
    borderColor: colors.lineCool,
    backgroundColor: '#fff',
  },
  swatch: { width: 10, height: 28, borderRadius: 5 },
  mic: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: colors.saffronSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
