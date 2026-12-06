import { router } from 'expo-router';
import type { BottomTabBarProps } from 'expo-router/js-tabs';
import { Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useT } from '@/i18n';
import { colors, fonts, shadow } from '@/lib/theme';

import { Icon, tap, Txt } from './ui';

const TABS: Record<string, { icon: string; active: string; label: string }> = {
  home: { icon: 'home-variant-outline', active: 'home-variant', label: 'tab.home' },
  loans: { icon: 'file-document-multiple-outline', active: 'file-document-multiple', label: 'tab.loans' },
  help: { icon: 'lifebuoy', active: 'lifebuoy', label: 'tab.help' },
  profile: { icon: 'account-circle-outline', active: 'account-circle', label: 'tab.profile' },
};

/**
 * Bottom navigation: Home · My Loans · [Bolo] · Help · Profile.
 * The raised saffron "Bolo" button in the middle opens the voice journey from
 * anywhere in the app, so speaking is always one tap away.
 */
export function TabBar({ state, emitter, navigateToTab }: BottomTabBarProps) {
  const t = useT();
  const insets = useSafeAreaInsets();
  const routes = state.routes.filter((r) => TABS[r.name]);
  const left = routes.slice(0, 2);
  const right = routes.slice(2);

  const renderTab = (route: (typeof routes)[number]) => {
    const focused = state.routes[state.index]?.key === route.key;
    const meta = TABS[route.name];
    return (
      <Pressable
        key={route.key}
        accessibilityRole="tab"
        accessibilityState={{ selected: focused }}
        accessibilityLabel={t(meta.label)}
        onPress={() => {
          tap();
          const event = emitter.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
          if (!focused && !event.defaultPrevented) navigateToTab(route.key);
        }}
        style={styles.tab}
      >
        <View style={[styles.iconWrap, focused && { backgroundColor: colors.saffronSoft }]}>
          <Icon name={focused ? meta.active : meta.icon} size={24} color={focused ? colors.saffronDark : colors.muted} />
        </View>
        <Txt
          v="caption"
          numberOfLines={1}
          color={focused ? colors.ink : colors.muted}
          style={{ fontFamily: focused ? fonts.bodyBold : fonts.bodyMedium, fontSize: 12 }}
        >
          {t(meta.label)}
        </Txt>
      </Pressable>
    );
  };

  return (
    <View style={[styles.bar, { paddingBottom: Math.max(insets.bottom, 8) }]}>
      {left.map(renderTab)}
      <View style={styles.center}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('tab.bolo')}
          onPress={() => {
            tap();
            router.push('/voice');
          }}
          style={({ pressed }) => [styles.bolo, pressed && { transform: [{ scale: 0.95 }] }]}
        >
          <Icon name="microphone" size={34} color="#fff" />
        </Pressable>
        <Txt v="caption" color={colors.saffronDark} style={{ fontFamily: fonts.bodyBold, fontSize: 12, marginTop: 2 }}>
          {t('tab.bolo')}
        </Txt>
      </View>
      {right.map(renderTab)}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    backgroundColor: '#fff',
    paddingTop: 6,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    ...shadow.card,
    shadowOffset: { width: 0, height: -4 },
  },
  tab: { flex: 1, alignItems: 'center', gap: 2, paddingVertical: 4, minHeight: 56 },
  iconWrap: { width: 52, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
  center: { flex: 1.1, alignItems: 'center', paddingBottom: 4 },
  bolo: {
    width: 68,
    height: 68,
    borderRadius: 34,
    marginTop: -30,
    backgroundColor: colors.saffron,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 5,
    borderColor: '#fff',
    ...shadow.raised,
  },
});
