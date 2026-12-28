import { useFocusEffect, useRouter } from 'expo-router';
import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import { Alert, BackHandler, Linking, Platform, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { DayRulerCard } from '@/components/profilo/DayRulerCard';
import { FirstTimesSheet } from '@/components/profilo/FirstTimesSheet';
import { TimeSheet } from '@/components/profilo/TimeSheet';
import { BackHeader } from '@/components/ui/BackHeader';
import { Button } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { PressableScale } from '@/components/ui/PressableScale';
import { ReadNotice } from '@/components/ui/ReadNotice';
import { SwitchCard } from '@/components/ui/SwitchCard';
import { TaraText } from '@/components/ui/TaraText';
import { useReadView } from '@/components/ui/useReadView';
import { ensureMealSlots } from '@/data/diaryStore';
import { setMealSlotTime } from '@/data/mealSlotsStore';
import {
  changeReminderSettings,
  reminderSettings,
  setSupplementReminders,
  supplementRemindersOn,
} from '@/data/remindersStore';
import { supplementInputs } from '@/data/supplementsStore';
import { type DayType, ensureDayTypes } from '@/data/targetsStore';
import { toLocalDate } from '@/domain/diary';
import type { ReminderDay, ReminderSettings } from '@/domain/reminders';
import {
  dayRuler,
  quietBands,
  quietText,
  type ReminderSlot,
  reminderSlots,
} from '@/domain/remindersPage';
import { useDatabase } from '@/providers/DatabaseProvider';
import { useReminders } from '@/providers/RemindersProvider';
import { useSession } from '@/providers/SessionProvider';
import { useSync } from '@/providers/SyncProvider';
import { radius, space, touch } from '@/theme/layout';
import { useTheme } from '@/theme/useTheme';

interface Page {
  on: boolean;
  settings: ReminderSettings;
  today: ReminderDay;
  types: DayType[];
}

const READ = 'promemoria';

/** Il foglio aperto; `first`: aperto da quello degli orari, e lì si torna. */
type Sheet = { kind: 'times' } | { kind: 'quiet' } | { kind: 'slot'; key: string; first: boolean };

/**
 * Promemoria (RF-150, RF-157), da Impostazioni e da Integratori: la giornata su un righello, gli
 * integratori con i loro orari e come arrivano. Accendendoli si vedono prima gli orari, poi la
 * domanda di Android; se il permesso manca le scelte restano e la pagina lo dice.
 */
export default function RemindersScreen() {
  const db = useDatabase();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const { session } = useSession();
  const userId = session?.user.id;
  const { access, askNotifications, askExactAlarms } = useReminders();
  const [page, setPage] = useState<Page | null>(null);
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const [busy, setBusy] = useState(false);
  const locked = useRef(false);
  const { view, succeed, fail, retry } = useReadView(READ);

  const load = useCallback(async () => {
    if (userId === undefined) return;
    const read = async (): Promise<Page> => {
      const now = new Date();
      await ensureMealSlots(db, userId, now);
      const types = await ensureDayTypes(db, userId, now);
      const [on, settings, [today]] = await Promise.all([
        supplementRemindersOn(db, userId),
        reminderSettings(db, userId),
        supplementInputs(db, userId, [toLocalDate(now)]),
      ]);
      return { on, settings, today: today!, types };
    };
    await read()
      .then((next) => {
        setPage(next);
        succeed(READ);
      })
      .catch((error: unknown) => {
        console.error('Promemoria non letti', error);
        fail(READ);
      });
  }, [db, userId, succeed, fail]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );
  // Un giro di sincronizzazione può portare orari e integratori da un altro telefono.
  const { lastSuccessAt } = useSync().state;
  useEffect(() => {
    if (lastSuccessAt !== null) void load();
  }, [lastSuccessAt, load]);

  // Il tasto indietro chiude il foglio, non la pagina.
  const closeSheet = useCallback(
    () => setSheet((open) => (open?.kind === 'slot' && open.first ? { kind: 'times' } : null)),
    [],
  );
  const open = sheet !== null;
  useEffect(() => {
    if (!open) return undefined;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      closeSheet();
      return true;
    });
    return () => subscription.remove();
  }, [open, closeSheet]);

  /** Una scrittura alla volta; poi la pagina si rilegge, anche se è fallita a metà. */
  async function act(task: (owner: string) => Promise<void>, failure: string): Promise<boolean> {
    if (userId === undefined || locked.current) return false;
    locked.current = true;
    setBusy(true);
    try {
      await task(userId);
      return true;
    } catch (error: unknown) {
      console.error(failure, error);
      Alert.alert(failure, 'Riprova.');
      return false;
    } finally {
      await load();
      locked.current = false;
      setBusy(false);
    }
  }
  const change = (next: Partial<ReminderSettings>, failure = 'Impossibile salvare la scelta') =>
    act((owner) => changeReminderSettings(db, owner, next, new Date()), failure);

  const saveTime = async (slot: ReminderSlot, time: string | null) => {
    const failure = 'Impossibile salvare l’orario';
    const { moment, meal } = slot;
    const saved =
      moment === 'meal'
        ? await act((owner) => setMealSlotTime(db, owner, meal ?? '', time, new Date()), failure)
        : await change({ [moment]: time }, failure);
    if (saved) closeSheet();
  };

  const start = async () => {
    const started = await act(async (owner) => {
      await setSupplementReminders(db, owner, true);
      await askNotifications();
    }, 'Impossibile attivare i promemoria');
    if (started) setSheet(null);
  };

  const toggle = (on: boolean) => {
    if (on) setSheet({ kind: 'times' });
    else {
      void act(
        (owner) => setSupplementReminders(db, owner, false),
        'Impossibile disattivare i promemoria',
      );
    }
  };

  const cardStyle = [styles.card, { backgroundColor: colors.surface, borderColor: colors.border }];
  const granted = access?.granted ?? true;
  const slots = page
    ? reminderSlots({ ...page.today, types: page.types, settings: page.settings, today: page.today.date })
    : [];
  const editing = sheet?.kind === 'slot' ? slots.find(({ key }) => key === sheet.key) : undefined;

  return (
    <View style={[styles.screen, { backgroundColor: colors.background, paddingTop: insets.top }]}>
      <BackHeader title="Promemoria" testID="promemoria-indietro" />
      <ScrollView
        testID="promemoria"
        contentContainerStyle={[styles.content, { paddingBottom: space.xxxl + insets.bottom }]}
      >
        {page === null ? (
          <ReadNotice
            view={view}
            waiting="Caricamento dei promemoria in corso…"
            error="Impossibile caricare i promemoria."
            onRetry={() => void retry(load)}
          />
        ) : (
          <>
            {page.on && !granted ? (
              <View style={cardStyle} testID="promemoria-negati">
                <View style={styles.notice}>
                  <Icon name="alert" color="error" size={22} />
                  <View style={styles.text}>
                    <TaraText variant="bodyStrong">Notifiche di Tara disattivate</TaraText>
                    <TaraText variant="caption" color="textSecondary">
                      I promemoria non arrivano. Orari e scelte restano salvati.
                    </TaraText>
                  </View>
                </View>
                <Button
                  kind="secondary"
                  label="Apri impostazioni"
                  testID="apri-impostazioni"
                  onPress={() => void Linking.openSettings()}
                />
              </View>
            ) : null}
            {page.on ? (
              <DayRulerCard
                day={dayRuler(page.today, page.settings, page.types, granted)}
                quiet={quietBands(page.settings)}
                quietText={
                  quietBands(page.settings).length === 0
                    ? 'Nessuna fascia di silenzio'
                    : `Silenzio ${quietText(page.settings)}`
                }
                granted={granted}
              />
            ) : null}

            <View style={cardStyle}>
              <SwitchCard
                bare
                testID="promemoria-integratori"
                title="Integratori"
                purpose="Un promemoria per ogni momento, nei giorni previsti."
                on={page.on}
                disabled={busy}
                onChange={toggle}
              />
              {page.on ? (
                slots.length === 0 ? (
                  <Row
                    testID="gestisci-integratori"
                    title="Nessun integratore in uso"
                    detail="Gestisci integratori"
                    spoken="Nessun integratore in uso, gestisci integratori"
                    onPress={() => router.push('/integratori')}
                  />
                ) : (
                  <View>
                    {slots.map((slot) => (
                      <Row
                        key={slot.key}
                        testID={`momento-${slot.name}`}
                        time={slot.time}
                        title={slot.name}
                        detail={slot.time === null ? `Scegli l’orario · ${slot.detail}` : slot.detail}
                        spoken={`${slot.name}, ${slot.time ?? 'nessun orario'}, ${slot.detail}`}
                        onPress={() => setSheet({ kind: 'slot', key: slot.key, first: false })}
                      />
                    ))}
                  </View>
                )
              ) : null}
            </View>

            {page.on ? (
              <View style={styles.group}>
                <TaraText variant="minimum" color="textSecondary" accessibilityRole="header">
                  Come arrivano
                </TaraText>
                <View style={cardStyle}>
                  <Row
                    first
                    testID="fascia-di-silenzio"
                    title="Fascia di silenzio"
                    detail="Senza suono né vibrazione"
                    value={quietText(page.settings)}
                    spoken={`Fascia di silenzio, ${quietText(page.settings)}, senza suono né vibrazione`}
                    onPress={() => setSheet({ kind: 'quiet' })}
                  />
                  <View style={[styles.divided, { borderColor: colors.border }]}>
                    <SwitchCard
                      bare
                      testID="nomi-integratori"
                      title="Nomi degli integratori"
                      purpose="Visibili nelle notifiche, anche a schermo bloccato"
                      on={page.settings.names}
                      disabled={busy}
                      onChange={(names) => void change({ names })}
                    />
                  </View>
                  {Platform.OS === 'android' ? (
                    <Row
                      testID="orario-preciso"
                      title="Orario preciso"
                      detail={
                        access?.exact
                          ? 'Attivo: i promemoria arrivano all’ora scelta'
                          : 'Disattivato: possibile ritardo fino a un’ora'
                      }
                      spoken={`Orario preciso, ${access?.exact ? 'attivo' : 'disattivato, possibile ritardo fino a un’ora'}`}
                      onPress={() =>
                        void (access?.exact ? Linking.openSettings() : askExactAlarms()).catch(
                          (error: unknown) => {
                            console.error('Impostazioni non aperte', error);
                            Alert.alert('Impossibile aprire le impostazioni', 'Riprova.');
                          },
                        )
                      }
                    />
                  ) : null}
                </View>
              </View>
            ) : null}
          </>
        )}
      </ScrollView>

      {sheet?.kind === 'times' ? (
        <FirstTimesSheet
          slots={slots}
          busy={busy}
          onPick={(slot) => setSheet({ kind: 'slot', key: slot.key, first: true })}
          onStart={() => void start()}
          onClose={closeSheet}
        />
      ) : null}
      {editing ? (
        <TimeSheet
          title={editing.name}
          note={
            editing.moment === 'meal'
              ? 'Vale anche in «Pasti della giornata» e può cambiare l’ordine dei pasti'
              : 'Uguale in tutti i giorni previsti'
          }
          fields={[{ label: editing.name, start: editing.time }]}
          onSave={([time]) => void saveTime(editing, time ?? null)}
          onRemove={editing.time === null ? undefined : () => void saveTime(editing, null)}
          onClose={closeSheet}
        />
      ) : null}
      {sheet?.kind === 'quiet' && page ? (
        <TimeSheet
          title="Fascia di silenzio"
          note="Con inizio e fine uguali non c’è silenzio"
          fields={[
            { label: 'Inizio', start: page.settings.quiet_from },
            { label: 'Fine', start: page.settings.quiet_to },
          ]}
          onSave={([quiet_from, quiet_to]) =>
            void change({ quiet_from, quiet_to }).then((saved) => saved && closeSheet())
          }
          onClose={closeSheet}
        />
      ) : null}
    </View>
  );
}

/** Una riga che apre qualcosa: l'orario davanti, o il valore in fondo. */
function Row({
  title,
  detail,
  spoken,
  time,
  value,
  first = false,
  onPress,
  testID,
}: {
  title: string;
  detail: ReactNode;
  spoken: string;
  /** Con la colonna degli orari; null se è da scegliere. */
  time?: string | null;
  value?: string;
  first?: boolean;
  onPress: () => void;
  testID: string;
}) {
  const { colors } = useTheme();
  return (
    <PressableScale
      testID={testID}
      onPress={onPress}
      accessibilityLabel={spoken}
      style={[styles.row, first ? null : [styles.line, { borderColor: colors.border }]]}
    >
      {time === undefined ? null : (
        <TaraText
          variant="figure"
          color={time === null ? 'textSecondary' : 'text'}
          style={styles.time}
        >
          {time ?? '--:--'}
        </TaraText>
      )}
      <View style={styles.text}>
        <TaraText>{title}</TaraText>
        <TaraText variant="caption" color="textSecondary">
          {detail}
        </TaraText>
      </View>
      {value === undefined ? null : <TaraText variant="number">{value}</TaraText>}
      <Icon name="chevronRight" color="textSecondary" size={20} />
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { paddingHorizontal: space.l, paddingTop: space.s, gap: space.m },
  card: {
    borderRadius: radius.panel,
    borderWidth: 1,
    paddingHorizontal: space.l,
    paddingVertical: space.m,
    gap: space.m,
  },
  group: { gap: space.s },
  notice: { flexDirection: 'row', gap: space.m },
  text: { flex: 1, minWidth: 0 },
  row: {
    minHeight: touch.primary,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.s,
    paddingVertical: space.s,
  },
  line: { borderTopWidth: StyleSheet.hairlineWidth },
  divided: { borderTopWidth: StyleSheet.hairlineWidth, paddingTop: space.m },
  // Cresce con il testo ingrandito: "07:30" non va mai a capo.
  time: { minWidth: 70 },
});
