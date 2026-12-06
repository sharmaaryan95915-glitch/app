import { router } from 'expo-router';
import { View } from 'react-native';

import { Emblem } from '@/components/Logo';
import { Button, Screen, Txt } from '@/components/ui';
import { useT } from '@/i18n';

export default function NotFound() {
  const t = useT();
  return (
    <Screen>
      <View style={{ alignItems: 'center', paddingTop: 80, gap: 14 }}>
        <Emblem size={72} />
        <Txt v="h1" center>
          {t('notfound.title')}
        </Txt>
        <Txt v="small" center>
          {t('notfound.sub')}
        </Txt>
        <Button title={t('resume.go_home')} icon="home-outline" onPress={() => router.replace('/')} style={{ marginTop: 12 }} />
      </View>
    </Screen>
  );
}
