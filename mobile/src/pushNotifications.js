
import * as Device from 'expo-device';
import Constants from 'expo-constants';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import { registerBackgroundVoiceAlerts } from './backgroundVoiceAlerts';

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: false,
    shouldShowList: false,
    shouldPlaySound: false,
    shouldSetBadge: false,
  }),
});

export async function getQFlowPushToken() {
  if (Platform.OS !== 'android' || !Device.isDevice) {
    throw Error('Phone notifications require a physical Android device.');
  }

  await Notifications.setNotificationChannelAsync('qflow-turn', {
    name: 'QFlow Turn Alerts',
    importance: Notifications.AndroidImportance.MAX,
    vibrationPattern: [0, 300, 200, 300],
    enableVibrate: true,
    sound: 'default',
  });

  const existing = await Notifications.getPermissionsAsync();

  const permission = existing.granted
    ? existing
    : await Notifications.requestPermissionsAsync();

  if (!permission.granted) {
    throw Error(
      'Notification permission was not granted. Enable notifications in Android settings to receive turn alerts.'
    );
  }

  const projectId =
    Constants.easConfig?.projectId ||
    Constants.expoConfig?.extra?.eas?.projectId;

  if (!projectId) {
    throw Error(
      'EAS project ID is missing. Link the QFlow Expo project before testing notifications.'
    );
  }

  await registerBackgroundVoiceAlerts();

  const result = await Notifications.getExpoPushTokenAsync({
    projectId,
  });

  if (!result.data) {
    throw Error('Expo did not return a notification token.');
  }

  return result.data;
}
