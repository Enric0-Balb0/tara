/**
 * Le notifiche di Android per i promemoria: colla con expo-notifications, la logica sta in
 * `reminderNotifications.ts`. Solo notifiche locali: nessun token e nessun server (RNF-11).
 */

import {
  AndroidImportance,
  cancelAllScheduledNotificationsAsync,
  cancelScheduledNotificationAsync,
  dismissAllNotificationsAsync,
  dismissNotificationAsync,
  getAllScheduledNotificationsAsync,
  getExactAlarmPermissionsAsync,
  getPermissionsAsync,
  getPresentedNotificationsAsync,
  requestExactAlarmPermissionsAsync,
  requestPermissionsAsync,
  SchedulableTriggerInputTypes,
  scheduleNotificationAsync,
  setNotificationChannelAsync,
} from 'expo-notifications';
import { Platform } from 'react-native';

import type { NotificationPorts } from './reminderNotifications';

/** Un canale non cambia suono dopo la creazione: ne servono due. */
const CHANNELS = { sound: 'promemoria', silent: 'promemoria-silenziosi' } as const;

/** Android li vuole prima della prima notifica; crearli di nuovo non cambia niente. */
async function createChannels(): Promise<void> {
  if (Platform.OS !== 'android') return;
  await setNotificationChannelAsync(CHANNELS.sound, {
    name: 'Promemoria',
    importance: AndroidImportance.HIGH,
    // Di base expo crea il canale senza vibrazione.
    enableVibrate: true,
  });
  await setNotificationChannelAsync(CHANNELS.silent, {
    name: 'Promemoria nella fascia di silenzio',
    importance: AndroidImportance.LOW,
    sound: null,
    enableVibrate: false,
  });
}
let channels: Promise<void> | null = null;
const channelsReady = () =>
  (channels ??= createChannels().catch((error: unknown) => {
    channels = null;
    throw error;
  }));

export interface NotificationAccess {
  granted: boolean;
  /** Se i promemoria possono arrivare all'ora esatta («Sveglie e promemoria»). */
  exact: boolean;
}

async function access(): Promise<NotificationAccess> {
  const [{ granted }, exact] = await Promise.all([
    getPermissionsAsync(),
    Platform.OS === 'android'
      ? getExactAlarmPermissionsAsync().then((answer) => answer.granted)
      : true,
  ]);
  return { granted, exact };
}

/** La domanda di Android; dopo più rifiuti non compare più e la risposta resta no. */
export async function askNotifications(): Promise<void> {
  await channelsReady();
  await requestPermissionsAsync();
}

/** Apre la pagina di Android per «Sveglie e promemoria»; finisce tornando in Tara. */
export async function askExactAlarms(): Promise<void> {
  await requestExactAlarmPermissionsAsync();
}

/** Quanto dista «subito»: una sveglia già scaduta Android la butta via. */
const SOON_MS = 5_000;

export const notificationPorts: NotificationPorts = {
  access,
  waiting: async () =>
    (await getAllScheduledNotificationsAsync()).map(({ identifier }) => identifier),
  shown: async () =>
    (await getPresentedNotificationsAsync()).map(
      ({ request }) => request.identifier,
    ),
  schedule: async ({ id, at, silent, title, body }) => {
    await channelsReady();
    await scheduleNotificationAsync({
      identifier: id,
      content: { title, body, sound: !silent },
      trigger: {
        type: SchedulableTriggerInputTypes.DATE,
        date: Math.max(at, Date.now() + SOON_MS),
        channelId: silent ? CHANNELS.silent : CHANNELS.sound,
      },
    });
  },
  remove: async (id) => {
    await cancelScheduledNotificationAsync(id);
    await dismissNotificationAsync(id);
  },
  clear: async () => {
    await cancelAllScheduledNotificationsAsync();
    await dismissAllNotificationsAsync();
  },
};
