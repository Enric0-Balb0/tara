import {
  clearLastNotificationResponse,
  DEFAULT_ACTION_IDENTIFIER,
  useLastNotificationResponse,
} from 'expo-notifications';
import { useRouter } from 'expo-router';
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { AppState } from 'react-native';

import {
  askExactAlarms,
  askNotifications,
  type NotificationAccess,
  notificationPorts,
} from '@/data/notificationPorts';
import {
  createReminderRunner,
  refreshReminders,
  type ReminderRunner,
} from '@/data/reminderNotifications';
import { reminderDay } from '@/domain/reminderNotices';

import { useConsent } from './ConsentProvider';
import { useDatabase, useOnWrite } from './DatabaseProvider';
import { useSession } from './SessionProvider';

interface RemindersContextValue {
  /** I permessi di Android; null finché non si sono letti. */
  access: NotificationAccess | null;
  /** Chiede il permesso delle notifiche: solo dalla pagina «Promemoria». */
  askNotifications: () => Promise<void>;
  askExactAlarms: () => Promise<void>;
}

const RemindersContext = createContext<RemindersContextValue | null>(null);

/**
 * Promemoria (RF-150, RNF-11): le notifiche di Android seguono le dosi. Si ricalcola all'avvio,
 * tornando in Tara, dopo ogni scrittura (delle schermate o della sincronizzazione) e quando
 * cambiano utente, consenso o permessi; senza utente o consenso si tolgono tutte. La logica è in
 * `reminderNotifications.ts`.
 */
export function RemindersProvider({ children }: { children: ReactNode }) {
  const db = useDatabase();
  const onWrite = useOnWrite();
  const { session, setClearReminders } = useSession();
  const { needed } = useConsent();
  const userId = session?.user.id ?? null;
  const user = useRef(userId);
  const runner = useRef<ReminderRunner | null>(null);
  const [access, setAccess] = useState<NotificationAccess | null>(null);

  useEffect(() => {
    const created = createReminderRunner({
      refresh: (rearm) =>
        refreshReminders(db, user.current, notificationPorts, new Date(), rearm),
      clear: notificationPorts.clear,
    });
    runner.current = created;
    setClearReminders(created.clear);
    const stop = onWrite(created.written);
    return () => {
      stop();
      setClearReminders(null);
      runner.current = null;
    };
  }, [db, onWrite, setClearReminders]);

  // Dopo l'effetto qui sopra: all'avvio il primo ricalcolo parte da qui.
  useEffect(() => {
    user.current = userId;
    void runner.current?.run();
  }, [db, userId, needed]);

  /** Rilegge i permessi, che si cambiano anche fuori da Tara, e ricalcola. */
  const update = useCallback(
    () =>
      notificationPorts
        .access()
        .then((next) =>
          setAccess((shown) =>
            shown?.granted === next.granted && shown.exact === next.exact ? shown : next,
          ),
        )
        .catch((error: unknown) => console.warn('Permesso delle notifiche non letto', error))
        .then(() => runner.current?.run()),
    [],
  );

  useEffect(() => {
    void update();
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') void update();
      else runner.current?.leaving();
    });
    return () => subscription.remove();
  }, [update]);

  const value = useMemo(
    () => ({
      access,
      askNotifications: () => askNotifications().finally(update),
      askExactAlarms: () => askExactAlarms().finally(update),
    }),
    [access, update],
  );
  return <RemindersContext.Provider value={value}>{children}</RemindersContext.Provider>;
}

export function useReminders(): RemindersContextValue {
  const value = useContext(RemindersContext);
  if (value === null) throw new Error('useReminders va usato dentro RemindersProvider');
  return value;
}

/**
 * Il tocco su un promemoria apre Oggi sul giorno delle sue dosi, che dopo mezzanotte può essere
 * ieri: da qualunque schermata e anche con Tara chiusa. `open` è false finché l'app non è
 * raggiungibile (accesso, consenso, primo accesso).
 */
export function useReminderTap(open: boolean): void {
  const router = useRouter();
  const response = useLastNotificationResponse();
  useEffect(() => {
    if (!open || response?.actionIdentifier !== DEFAULT_ACTION_IDENTIFIER) return;
    clearLastNotificationResponse();
    const giorno = reminderDay(response.notification.request.identifier);
    // `tocco` cambia ogni volta: anche due notifiche dello stesso giorno riportano lì.
    if (giorno) router.dismissTo({ pathname: '/', params: { giorno, tocco: String(Date.now()) } });
  }, [open, response, router]);
}
