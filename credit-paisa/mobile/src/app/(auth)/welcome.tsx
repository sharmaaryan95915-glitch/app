import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Logo } from '@/components/Logo';
import { Button, Icon, Row, Txt } from '@/components/ui';
import { useT } from '@/i18n';
import { useApp } from '@/lib/store';
import { colors, fonts, radius } from '@/lib/theme';

const GREETINGS = [
  { text: 'नमस्ते', top: 18, left: 8 },
  { text: 'வணக்கம்', top: 6, right: 4 },
  { text: 'নমস্কার', top: 118, left: 0 },
  { text: 'ನಮಸ್ಕಾರ', top: 132, right: 0 },
  { text: 'Namaste', top: 196, left: 56 },
];

/** Step 2 of onboarding: what Credit Paisa does, in one screen. */
export default function Welcome() {
  const t = useT();
  const lenders = useApp((s) => s.config?.partner_lenders) ?? 12;
  const points = [
    { icon: 'account-voice', text: t('welcome.point1') },
    { icon: 'bank-outline', text: t('welcome.point2', { n: lenders }) },
    { icon: 'shield-check-outline', text: t('welcome.point3') },
  ];
  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <LinearGradient colors={[colors.ink, '#143C93']} style={styles.top}>
        <SafeAreaView edges={['top']}>
          <View style={{ paddingHorizontal: 20, paddingTop: 8 }}>
            <Logo size={34} tone="dark" tagline={t('brand.tagline')} />
          </View>
          <View style={styles.art}>
            <View style={[styles.circle, { width: 210, height: 210, opacity: 0.12 }]} />
            <View style={[styles.circle, { width: 150, height: 150, opacity: 0.2 }]} />
            <View style={styles.mic}>
              <Icon name="microphone" size={46} color="#fff" />
            </View>
            {GREETINGS.map((g) => (
              <View key={g.text} style={[styles.bubble, { top: g.top, left: g.left, right: g.right }]}>
                <Txt v="smallStrong" color={colors.ink} style={{ fontFamily: fonts.heading }}>
                  {g.text}
                </Txt>
              </View>
            ))}
          </View>
        </SafeAreaView>
      </LinearGradient>
      <SafeAreaView edges={['bottom']} style={{ flex: 1 }}>
        <View style={{ flex: 1, paddingHorizontal: 20, paddingTop: 22 }}>
          <Txt v="display" style={{ fontSize: 27, lineHeight: 37 }}>
            {t('welcome.title')}
          </Txt>
          <Txt v="small" style={{ marginTop: 6 }}>
            {t('welcome.subtitle')}
          </Txt>
          <View style={{ gap: 12, marginTop: 18 }}>
            {points.map((p) => (
              <Row key={p.text} gap={12}>
                <View style={styles.pointIcon}>
                  <Icon name={p.icon} size={20} color={colors.saffronDark} />
                </View>
                <Txt v="bodyStrong" style={{ flex: 1, fontSize: 15 }}>
                  {p.text}
                </Txt>
              </Row>
            ))}
          </View>
          <View style={{ flex: 1 }} />
          <Txt v="caption" center style={{ marginBottom: 10 }}>
            {t('welcome.for_whom')}
          </Txt>
          <Button
            title={t('welcome.cta')}
            iconRight="arrow-right"
            onPress={async () => {
              await useApp.getState().markOnboarded();
              router.replace('/login');
            }}
            style={{ marginBottom: 12 }}
          />
        </View>
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  top: { borderBottomLeftRadius: 32, borderBottomRightRadius: 32, paddingBottom: 22 },
  art: { height: 236, alignItems: 'center', justifyContent: 'center', marginTop: 8, marginHorizontal: 28 },
  circle: { position: 'absolute', borderRadius: 999, backgroundColor: '#fff' },
  mic: {
    width: 96,
    height: 96,
    borderRadius: 48,
    backgroundColor: colors.saffron,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 6,
    borderColor: 'rgba(255,255,255,0.25)',
  },
  bubble: {
    position: 'absolute',
    backgroundColor: '#fff',
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: radius.md,
    borderBottomLeftRadius: 4,
  },
  pointIcon: { width: 40, height: 40, borderRadius: 12, backgroundColor: colors.saffronSoft, alignItems: 'center', justifyContent: 'center' },
});
