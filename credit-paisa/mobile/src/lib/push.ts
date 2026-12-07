import Constants from 'expo-constants';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import { AndroidImportance } from 'expo-notifications';
import { Platform } from 'react-native';

import { api } from './api';

if (Platform.OS !== 'web') {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
    }),
  });
}

/**
 * Asks for notification permission (only after the customer has started an
 * application, never on first launch) and registers the Expo push token so
 * resume-journey reminders and offer updates can reach the phone.
 */
export async function registerForPush(): Promise<string | null> {
  try {
    if (Platform.OS === 'web' || !Device.isDevice) return null;
    const extra = Constants.expoConfig?.extra as { eas?: { projectId?: string } } | undefined;
    const projectId = extra?.eas?.projectId ?? Constants.easConfig?.projectId;
    if (!projectId) return null; // set after `eas init`
    if (Platform.OS === 'android') {
      await Notifications.setNotificationChannelAsync('default', {
        name: 'Loan updates',
        importance: AndroidImportance.DEFAULT,
        lightColor: '#F05000',
      });
    }
    let { status } = await Notifications.getPermissionsAsync();
    if (status !== 'granted') status = (await Notifications.requestPermissionsAsync()).status;
    if (status !== 'granted') return null;
    const token = (await Notifications.getExpoPushTokenAsync({ projectId })).data;
    await api.updateMe({ push_token: token });
    return token;
  } catch {
    return null;
  }
}

/** Turns a link from a notification or SMS into an in-app route. */
export function routeForLink(url: string | null | undefined): string | null {
  if (!url) return null;
  const m = url.match(/\/r\/([A-Za-z0-9_-]+)/) ?? url.match(/resume\/([A-Za-z0-9_-]+)/);
  if (m) return `/resume/${m[1]}`;
  return null;
}
