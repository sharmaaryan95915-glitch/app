import { Redirect } from 'expo-router';
import { Tabs } from 'expo-router/js-tabs';

import { TabBar } from '@/components/TabBar';
import { useApp } from '@/lib/store';
import { colors } from '@/lib/theme';

export default function TabsLayout() {
  const token = useApp((s) => s.token);
  if (!token) return <Redirect href="/login" />;
  return (
    <Tabs tabBar={(props) => <TabBar {...props} />} screenOptions={{ headerShown: false, sceneStyle: { backgroundColor: colors.bg } }}>
      <Tabs.Screen name="home" />
      <Tabs.Screen name="loans" />
      <Tabs.Screen name="help" />
      <Tabs.Screen name="profile" />
    </Tabs>
  );
}
