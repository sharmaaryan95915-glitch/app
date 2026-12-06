import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { Logo } from '@/components/Logo';
import { Badge, Button, Icon, Screen, tap, Txt } from '@/components/ui';
import { LANGUAGES, translate } from '@/i18n';
import { track } from '@/lib/analytics';
import { useApp } from '@/lib/store';
import { colors, fonts, radius } from '@/lib/theme';
import type { LangCode } from '@/lib/types';

/** Step 1 of onboarding: pick a language. Every later screen, and Saathi, uses it. */
export default function LanguageScreen() {
  const { from } = useLocalSearchParams<{ from?: string }>();
  const current = useApp((s) => s.language);
  const onboarded = useApp((s) => s.onboarded);
  const token = useApp((s) => s.token);
  const [picked, setPicked] = useState<LangCode>(current);
  const t = (k: string) => translate(picked, k);

  const done = async () => {
    await useApp.getState().setLanguage(picked);
    track('language_selected', { language: picked, from: from ?? 'onboarding' });
    if (from === 'profile' && router.canGoBack()) router.back();
    else router.replace(token ? '/home' : onboarded ? '/login' : '/welcome');
  };

  return (
    <Screen
      footer={
        <View style={styles.footer}>
          <Button title={t('common.continue')} iconRight="arrow-right" onPress={done} />
        </View>
      }
    >
      <View style={{ paddingTop: 16, gap: 6 }}>
        <Logo size={36} />
        <Txt v="h1" style={{ marginTop: 22 }}>
          {t('lang.title')}
        </Txt>
        {picked !== 'en' ? <Txt v="small">Choose your language</Txt> : null}
        <Txt v="small" style={{ marginTop: 4 }}>
          {t('lang.subtitle')}
        </Txt>
      </View>
      <View style={styles.grid}>
        {LANGUAGES.map((l) => {
          const on = picked === l.code;
          return (
            <Pressable
              key={l.code}
              accessibilityRole="radio"
              accessibilityState={{ checked: on }}
              accessibilityLabel={`${l.native}, ${l.name}`}
              onPress={() => {
                tap();
                setPicked(l.code);
              }}
              style={({ pressed }) => [styles.tile, on && styles.tileOn, pressed && { opacity: 0.85 }]}
            >
              <Txt v="h2" color={on ? colors.ink : colors.text} style={{ fontFamily: fonts.heading, fontSize: 22, lineHeight: 34 }}>
                {l.native}
              </Txt>
              <Txt v="caption">{l.name}</Txt>
              {on ? (
                <View style={styles.tick}>
                  <Icon name="check" size={14} color="#fff" />
                </View>
              ) : l.code === current && !useApp.getState().languageChosen ? (
                <View style={{ position: 'absolute', top: 8, right: 8 }}>
                  <Badge label={t('lang.suggested')} />
                </View>
              ) : null}
            </Pressable>
          );
        })}
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, marginTop: 24 },
  tile: {
    width: '47%',
    flexGrow: 1,
    minHeight: 92,
    borderRadius: radius.lg,
    backgroundColor: '#fff',
    borderWidth: 2,
    borderColor: colors.lineCool,
    paddingHorizontal: 16,
    paddingVertical: 12,
    justifyContent: 'center',
  },
  tileOn: { borderColor: colors.saffron, backgroundColor: colors.saffronSoft },
  tick: {
    position: 'absolute',
    top: 10,
    right: 10,
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: colors.saffron,
    alignItems: 'center',
    justifyContent: 'center',
  },
  footer: { paddingHorizontal: 20, paddingTop: 10, paddingBottom: 20, backgroundColor: colors.bg },
});
