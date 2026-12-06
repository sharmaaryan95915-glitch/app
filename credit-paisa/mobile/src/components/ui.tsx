import { MaterialCommunityIcons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import type { ComponentProps, ReactNode } from 'react';
import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
  type StyleProp,
  type TextInputProps,
  type TextStyle,
  type ViewStyle,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { colors, fonts, radius, shadow, statusTone } from '@/lib/theme';

export type IconName = ComponentProps<typeof MaterialCommunityIcons>['name'];

export function Icon({ name, size = 22, color = colors.ink, style }: { name: IconName | string; size?: number; color?: string; style?: StyleProp<TextStyle> }) {
  return <MaterialCommunityIcons name={name as IconName} size={size} color={color} style={style} />;
}

export function tap() {
  if (Platform.OS !== 'web') void Haptics.selectionAsync().catch(() => undefined);
}

// ---------------------------------------------------------------- text

type Variant = 'display' | 'h1' | 'h2' | 'h3' | 'body' | 'bodyStrong' | 'small' | 'smallStrong' | 'caption' | 'label' | 'number';

const TEXT: Record<Variant, TextStyle> = {
  display: { fontFamily: fonts.display, fontSize: 30, lineHeight: 40, color: colors.ink },
  h1: { fontFamily: fonts.heading, fontSize: 24, lineHeight: 33, color: colors.ink },
  h2: { fontFamily: fonts.heading, fontSize: 20, lineHeight: 28, color: colors.ink },
  h3: { fontFamily: fonts.heading, fontSize: 17, lineHeight: 24, color: colors.text },
  body: { fontFamily: fonts.body, fontSize: 16, lineHeight: 24, color: colors.text },
  bodyStrong: { fontFamily: fonts.bodySemi, fontSize: 16, lineHeight: 24, color: colors.text },
  small: { fontFamily: fonts.body, fontSize: 14, lineHeight: 21, color: colors.muted },
  smallStrong: { fontFamily: fonts.bodySemi, fontSize: 14, lineHeight: 21, color: colors.text },
  caption: { fontFamily: fonts.bodyMedium, fontSize: 12.5, lineHeight: 18, color: colors.muted },
  label: { fontFamily: fonts.bodySemi, fontSize: 15, lineHeight: 22, color: colors.text },
  number: { fontFamily: fonts.heading, fontSize: 22, lineHeight: 30, color: colors.ink },
};

export function Txt({
  v = 'body',
  color,
  center,
  style,
  children,
  numberOfLines,
}: {
  v?: Variant;
  color?: string;
  center?: boolean;
  style?: StyleProp<TextStyle>;
  children: ReactNode;
  numberOfLines?: number;
}) {
  return (
    <Text
      numberOfLines={numberOfLines}
      style={[TEXT[v], color ? { color } : null, center ? { textAlign: 'center' } : null, style]}
      maxFontSizeMultiplier={1.4}
    >
      {children}
    </Text>
  );
}

// ---------------------------------------------------------------- layout

export function Screen({
  children,
  scroll = true,
  padded = true,
  bg = colors.bg,
  header,
  footer,
  edges = ['top'],
  contentStyle,
  refreshControl,
}: {
  children: ReactNode;
  scroll?: boolean;
  padded?: boolean;
  bg?: string;
  header?: ReactNode;
  footer?: ReactNode;
  edges?: ('top' | 'bottom')[];
  contentStyle?: StyleProp<ViewStyle>;
  refreshControl?: ComponentProps<typeof ScrollView>['refreshControl'];
}) {
  const body = scroll ? (
    <ScrollView
      contentContainerStyle={[padded && styles.padded, { paddingBottom: 32 }, contentStyle]}
      keyboardShouldPersistTaps="handled"
      showsVerticalScrollIndicator={false}
      refreshControl={refreshControl}
    >
      {children}
    </ScrollView>
  ) : (
    <View style={[{ flex: 1 }, padded && styles.padded, contentStyle]}>{children}</View>
  );
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: bg }} edges={edges}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        {header}
        {body}
        {footer}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

export function Header({
  title,
  subtitle,
  right,
  onBack,
  back = true,
  tone = 'light',
}: {
  title?: string;
  subtitle?: string;
  right?: ReactNode;
  onBack?: () => void;
  back?: boolean;
  tone?: 'light' | 'dark';
}) {
  const fg = tone === 'dark' ? '#fff' : colors.ink;
  return (
    <View style={styles.header}>
      {back ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Back"
          hitSlop={12}
          onPress={onBack ?? (() => (router.canGoBack() ? router.back() : router.replace('/')))}
          style={[styles.headerBtn, tone === 'dark' && { backgroundColor: 'rgba(255,255,255,0.14)' }]}
        >
          <Icon name="arrow-left" color={fg} />
        </Pressable>
      ) : null}
      <View style={{ flex: 1 }}>
        {title ? (
          <Txt v="h2" color={fg} numberOfLines={1}>
            {title}
          </Txt>
        ) : null}
        {subtitle ? (
          <Txt v="caption" color={tone === 'dark' ? 'rgba(255,255,255,0.8)' : colors.muted} numberOfLines={1}>
            {subtitle}
          </Txt>
        ) : null}
      </View>
      {right}
    </View>
  );
}

export function Row({ children, gap = 8, style, wrap }: { children: ReactNode; gap?: number; style?: StyleProp<ViewStyle>; wrap?: boolean }) {
  return <View style={[{ flexDirection: 'row', alignItems: 'center', gap }, wrap && { flexWrap: 'wrap' }, style]}>{children}</View>;
}

export function Gap({ h = 12 }: { h?: number }) {
  return <View style={{ height: h }} />;
}

export function Divider({ style }: { style?: StyleProp<ViewStyle> }) {
  return <View style={[{ height: 1, backgroundColor: colors.line, marginVertical: 12 }, style]} />;
}

export function Card({ children, style, onPress, accessibilityLabel }: { children: ReactNode; style?: StyleProp<ViewStyle>; onPress?: () => void; accessibilityLabel?: string }) {
  if (onPress)
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel}
        onPress={() => {
          tap();
          onPress();
        }}
        style={({ pressed }) => [styles.card, pressed && { transform: [{ scale: 0.985 }], opacity: 0.96 }, style]}
      >
        {children}
      </Pressable>
    );
  return <View style={[styles.card, style]}>{children}</View>;
}

export function SectionTitle({ children, action, onAction }: { children: ReactNode; action?: string; onAction?: () => void }) {
  return (
    <Row style={{ justifyContent: 'space-between', marginTop: 24, marginBottom: 12 }}>
      <Txt v="h3" color={colors.ink}>
        {children}
      </Txt>
      {action ? (
        <Pressable onPress={onAction} hitSlop={10} accessibilityRole="button">
          <Txt v="smallStrong" color={colors.saffronDark}>
            {action}
          </Txt>
        </Pressable>
      ) : null}
    </Row>
  );
}

// ---------------------------------------------------------------- buttons

type BtnVariant = 'primary' | 'ink' | 'outline' | 'ghost' | 'danger' | 'light';

export function Button({
  title,
  onPress,
  variant = 'primary',
  size = 'lg',
  icon,
  iconRight,
  loading,
  disabled,
  style,
  full = true,
  accessibilityLabel,
}: {
  title: string;
  onPress?: () => void;
  variant?: BtnVariant;
  size?: 'lg' | 'md' | 'sm';
  icon?: IconName | string;
  iconRight?: IconName | string;
  loading?: boolean;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
  full?: boolean;
  accessibilityLabel?: string;
}) {
  const palette: Record<BtnVariant, { bg: string; fg: string; border?: string }> = {
    primary: { bg: colors.saffron, fg: '#fff' },
    ink: { bg: colors.ink, fg: '#fff' },
    outline: { bg: 'transparent', fg: colors.ink, border: colors.ink },
    ghost: { bg: 'transparent', fg: colors.saffronDark },
    danger: { bg: colors.dangerSoft, fg: colors.danger },
    light: { bg: '#fff', fg: colors.ink },
  };
  const p = palette[variant];
  const height = size === 'lg' ? 56 : size === 'md' ? 48 : 40;
  const off = disabled || loading;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? title}
      accessibilityState={{ disabled: !!off, busy: !!loading }}
      disabled={off}
      onPress={() => {
        tap();
        onPress?.();
      }}
      style={({ pressed }) => [
        styles.btn,
        { height, backgroundColor: p.bg, borderColor: p.border ?? 'transparent', borderWidth: p.border ? 2 : 0 },
        full && { alignSelf: 'stretch' },
        !full && { paddingHorizontal: size === 'sm' ? 14 : 20 },
        variant === 'primary' && !off && shadow.raised,
        off && { opacity: 0.5 },
        pressed && { transform: [{ scale: 0.98 }] },
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator color={p.fg} />
      ) : (
        <>
          {icon ? <Icon name={icon} size={size === 'sm' ? 18 : 22} color={p.fg} /> : null}
          <Txt
            v={size === 'sm' ? 'smallStrong' : 'bodyStrong'}
            color={p.fg}
            style={{ fontFamily: fonts.bodyBold, fontSize: size === 'lg' ? 17 : size === 'md' ? 16 : 14 }}
            numberOfLines={1}
          >
            {title}
          </Txt>
          {iconRight ? <Icon name={iconRight} size={20} color={p.fg} /> : null}
        </>
      )}
    </Pressable>
  );
}

export function IconButton({
  icon,
  onPress,
  label,
  color = colors.ink,
  bg = '#fff',
  size = 44,
  badge,
}: {
  icon: IconName | string;
  onPress: () => void;
  label: string;
  color?: string;
  bg?: string;
  size?: number;
  badge?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={8}
      onPress={() => {
        tap();
        onPress();
      }}
      style={({ pressed }) => [
        { width: size, height: size, borderRadius: size / 2, backgroundColor: bg, alignItems: 'center', justifyContent: 'center' },
        pressed && { opacity: 0.8 },
      ]}
    >
      <Icon name={icon} color={color} size={size * 0.5} />
      {badge ? <View style={styles.dot} /> : null}
    </Pressable>
  );
}

export function Chip({
  label,
  selected,
  onPress,
  icon,
  tone = 'default',
  style,
}: {
  label: string;
  selected?: boolean;
  onPress?: () => void;
  icon?: IconName | string;
  tone?: 'default' | 'dark';
  style?: StyleProp<ViewStyle>;
}) {
  const dark = tone === 'dark';
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected: !!selected }}
      onPress={() => {
        tap();
        onPress?.();
      }}
      style={({ pressed }) => [
        styles.chip,
        dark && { backgroundColor: 'rgba(255,255,255,0.12)', borderColor: 'rgba(255,255,255,0.28)' },
        selected && { backgroundColor: colors.ink, borderColor: colors.ink },
        pressed && { opacity: 0.85 },
        style,
      ]}
    >
      {icon ? <Icon name={icon} size={18} color={selected || dark ? '#fff' : colors.ink} /> : null}
      <Txt v="smallStrong" color={selected || dark ? '#fff' : colors.ink} style={{ fontSize: 15 }}>
        {label}
      </Txt>
    </Pressable>
  );
}

export function Badge({ label, status, color, bg }: { label: string; status?: string; color?: string; bg?: string }) {
  const tone = status ? statusTone[status] ?? statusTone.draft : { fg: color ?? colors.ink, bg: bg ?? colors.inkSoft };
  return (
    <View style={[styles.badge, { backgroundColor: tone.bg }]}>
      <Txt v="caption" color={tone.fg} style={{ fontFamily: fonts.bodySemi }}>
        {label}
      </Txt>
    </View>
  );
}

export function ProgressBar({ pct, color = colors.saffron, track = colors.line, height = 8 }: { pct: number; color?: string; track?: string; height?: number }) {
  const [anim] = useState(() => new Animated.Value(0));
  useEffect(() => {
    Animated.timing(anim, { toValue: Math.max(0, Math.min(100, pct)), duration: 500, useNativeDriver: false }).start();
  }, [pct, anim]);
  return (
    <View style={{ height, borderRadius: height, backgroundColor: track, overflow: 'hidden' }}>
      <Animated.View
        style={{
          height,
          borderRadius: height,
          backgroundColor: color,
          width: anim.interpolate({ inputRange: [0, 100], outputRange: ['0%', '100%'] }),
        }}
      />
    </View>
  );
}

// ---------------------------------------------------------------- inputs

export function Field({
  label,
  hint,
  error,
  optional,
  optionalLabel,
  right,
  children,
}: {
  label: string;
  hint?: string;
  error?: string | null;
  optional?: boolean;
  optionalLabel?: string;
  right?: ReactNode;
  children: ReactNode;
}) {
  return (
    <View style={{ marginBottom: 22 }}>
      <Row style={{ justifyContent: 'space-between', marginBottom: 8 }}>
        <View style={{ flex: 1 }}>
          <Txt v="label">
            {label}
            {optional && optionalLabel ? <Txt v="caption">{`  · ${optionalLabel}`}</Txt> : null}
          </Txt>
        </View>
        {right}
      </Row>
      {children}
      {error ? (
        <Row gap={6} style={{ marginTop: 6 }}>
          <Icon name="alert-circle-outline" size={16} color={colors.danger} />
          <Txt v="caption" color={colors.danger} style={{ flex: 1 }}>
            {error}
          </Txt>
        </Row>
      ) : hint ? (
        <Txt v="caption" style={{ marginTop: 6 }}>
          {hint}
        </Txt>
      ) : null}
    </View>
  );
}

export function Input({
  prefix,
  suffix,
  invalid,
  style,
  big,
  ...props
}: TextInputProps & { prefix?: ReactNode; suffix?: ReactNode; invalid?: boolean; big?: boolean }) {
  return (
    <View style={[styles.input, invalid && { borderColor: colors.danger }, big && { height: 64 }]}>
      {prefix}
      <TextInput
        placeholderTextColor={colors.faint}
        selectionColor={colors.saffron}
        style={[
          { flex: 1, fontFamily: big ? fonts.heading : fonts.bodyMedium, fontSize: big ? 24 : 17, color: colors.text, paddingVertical: 0 },
          Platform.OS === 'web' ? ({ outlineStyle: 'none' } as object) : null,
          style,
        ]}
        {...props}
      />
      {suffix}
    </View>
  );
}

export function ToggleRow({
  label,
  sub,
  value,
  onChange,
  icon,
}: {
  label: string;
  sub?: string;
  value: boolean;
  onChange: (v: boolean) => void;
  icon?: IconName | string;
}) {
  return (
    <Row gap={12} style={{ paddingVertical: 12 }}>
      {icon ? <Icon name={icon} color={colors.ink} /> : null}
      <View style={{ flex: 1 }}>
        <Txt v="bodyStrong">{label}</Txt>
        {sub ? <Txt v="caption">{sub}</Txt> : null}
      </View>
      <Switch
        value={value}
        onValueChange={(v) => {
          tap();
          onChange(v);
        }}
        trackColor={{ true: colors.saffron, false: '#D5D9E2' }}
        thumbColor="#fff"
        {...({ activeThumbColor: '#fff' } as object)}
        accessibilityLabel={label}
      />
    </Row>
  );
}

export function CheckRow({ checked, onToggle, children }: { checked: boolean; onToggle: () => void; children: ReactNode }) {
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityState={{ checked }}
      onPress={() => {
        tap();
        onToggle();
      }}
      style={{ flexDirection: 'row', gap: 12, paddingVertical: 8, alignItems: 'flex-start' }}
    >
      <View style={[styles.check, checked && { backgroundColor: colors.saffron, borderColor: colors.saffron }]}>
        {checked ? <Icon name="check" size={18} color="#fff" /> : null}
      </View>
      <View style={{ flex: 1 }}>{children}</View>
    </Pressable>
  );
}

export function ListItem({
  icon,
  title,
  sub,
  onPress,
  right,
  danger,
}: {
  icon?: IconName | string;
  title: string;
  sub?: string;
  onPress?: () => void;
  right?: ReactNode;
  danger?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={() => {
        tap();
        onPress?.();
      }}
      style={({ pressed }) => [{ flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 14 }, pressed && { opacity: 0.7 }]}
    >
      {icon ? (
        <View style={[styles.listIcon, danger && { backgroundColor: colors.dangerSoft }]}>
          <Icon name={icon} size={20} color={danger ? colors.danger : colors.ink} />
        </View>
      ) : null}
      <View style={{ flex: 1 }}>
        <Txt v="bodyStrong" color={danger ? colors.danger : colors.text}>
          {title}
        </Txt>
        {sub ? <Txt v="caption">{sub}</Txt> : null}
      </View>
      {right ?? <Icon name="chevron-right" color={colors.faint} />}
    </Pressable>
  );
}

// ---------------------------------------------------------------- feedback

export function Banner({ tone = 'info', icon, children, style }: { tone?: 'info' | 'warning' | 'success' | 'danger'; icon?: IconName | string; children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const tones = {
    info: { bg: colors.inkSoft, fg: colors.ink, icon: 'information-outline' },
    warning: { bg: colors.warningSoft, fg: colors.warning, icon: 'shield-alert-outline' },
    success: { bg: colors.greenSoft, fg: colors.green, icon: 'check-circle' },
    danger: { bg: colors.dangerSoft, fg: colors.danger, icon: 'alert-circle-outline' },
  }[tone];
  return (
    <View style={[{ flexDirection: 'row', gap: 10, padding: 14, borderRadius: radius.md, backgroundColor: tones.bg }, style]}>
      <Icon name={icon ?? tones.icon} size={20} color={tones.fg} />
      <View style={{ flex: 1 }}>{typeof children === 'string' ? <Txt v="small" color={tones.fg}>{children}</Txt> : children}</View>
    </View>
  );
}

export function EmptyState({ icon, title, sub, action }: { icon: IconName | string; title: string; sub?: string; action?: ReactNode }) {
  return (
    <View style={{ alignItems: 'center', paddingVertical: 40, paddingHorizontal: 24, gap: 10 }}>
      <View style={{ width: 84, height: 84, borderRadius: 42, backgroundColor: colors.saffronSoft, alignItems: 'center', justifyContent: 'center' }}>
        <Icon name={icon} size={40} color={colors.saffron} />
      </View>
      <Txt v="h2" center>
        {title}
      </Txt>
      {sub ? (
        <Txt v="small" center>
          {sub}
        </Txt>
      ) : null}
      {action ? <View style={{ alignSelf: 'stretch', marginTop: 10 }}>{action}</View> : null}
    </View>
  );
}

export function Loading({ label }: { label?: string }) {
  return (
    <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12, padding: 24 }}>
      <ActivityIndicator size="large" color={colors.saffron} />
      {label ? (
        <Txt v="small" center>
          {label}
        </Txt>
      ) : null}
    </View>
  );
}

/** Bottom sheet built on Modal: no extra native dependency. */
export function Sheet({ visible, onClose, children, title }: { visible: boolean; onClose: () => void; children: ReactNode; title?: string }) {
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel="Close" />
      <View style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, 16) + 8 }]}>
        <View style={styles.grabber} />
        {title ? (
          <Txt v="h2" style={{ marginBottom: 12 }}>
            {title}
          </Txt>
        ) : null}
        {children}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  padded: { paddingHorizontal: 20 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingTop: 8, paddingBottom: 12 },
  headerBtn: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: '#fff', ...shadow.card },
  card: { backgroundColor: colors.surface, borderRadius: radius.lg, padding: 16, ...shadow.card },
  btn: { borderRadius: radius.md, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 10 },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 44,
    paddingHorizontal: 16,
    borderRadius: radius.pill,
    backgroundColor: '#fff',
    borderWidth: 1.5,
    borderColor: colors.lineCool,
  },
  badge: { paddingHorizontal: 10, paddingVertical: 3, borderRadius: radius.pill, alignSelf: 'flex-start' },
  input: {
    height: 56,
    borderRadius: radius.md,
    borderWidth: 1.5,
    borderColor: colors.lineCool,
    backgroundColor: '#fff',
    paddingHorizontal: 16,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  check: { width: 26, height: 26, borderRadius: 8, borderWidth: 2, borderColor: colors.faint, alignItems: 'center', justifyContent: 'center', marginTop: 2 },
  listIcon: { width: 40, height: 40, borderRadius: 12, backgroundColor: colors.inkSoft, alignItems: 'center', justifyContent: 'center' },
  dot: { position: 'absolute', top: 9, right: 10, width: 9, height: 9, borderRadius: 5, backgroundColor: colors.saffron, borderWidth: 1.5, borderColor: '#fff' },
  backdrop: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, backgroundColor: colors.overlay },
  sheet: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: colors.bg,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    paddingHorizontal: 20,
    paddingTop: 10,
    maxHeight: '88%',
  },
  grabber: { alignSelf: 'center', width: 44, height: 5, borderRadius: 3, backgroundColor: '#D9CFC4', marginBottom: 14 },
});
