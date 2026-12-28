import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { BackHeader } from '@/components/ui/BackHeader';
import { Button } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { PressableScale } from '@/components/ui/PressableScale';
import { ReadNotice } from '@/components/ui/ReadNotice';
import { TaraText } from '@/components/ui/TaraText';
import { useReadView } from '@/components/ui/useReadView';
import { useDatabase } from '@/providers/DatabaseProvider';
import { ensureMealSlots } from '@/data/diaryStore';
import { useSession } from '@/providers/SessionProvider';
import { markedSupplements, type Supplement, supplements } from '@/data/supplementsStore';
import { useSync } from '@/providers/SyncProvider';
import { ensureDayTypes } from '@/data/targetsStore';
import { addDays, toLocalDate } from '@/domain/diary';
import { type SupplementLines, supplementLines } from '@/domain/supplementDraft';
import { radius, space, touch } from '@/theme/layout';
import { useTheme } from '@/theme/useTheme';

interface Item extends SupplementLines {
  id: string;
  name: string;
  brand: string | null;
}

const READ = 'integratori';

/**
 * Integratori (RF-80, RF-81): che cosa si prende, quando e fino a quando. Si apre dal Piano e
 * dalla riga di Oggi; ogni voce apre la sua scheda. Tara non consiglia prodotti né dosi.
 */
export default function SupplementsScreen() {
  const db = useDatabase();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const { session } = useSession();
  const userId = session?.user.id;
  const [items, setItems] = useState<Item[]>([]);
  const { view, loaded, succeed, fail, retry } = useReadView(READ);

  const read = useCallback(
    async (owner: string): Promise<Item[]> => {
      const now = new Date();
      const today = toLocalDate(now);
      const [list, meals, types, marked] = await Promise.all([
        supplements(db, owner),
        ensureMealSlots(db, owner, now),
        ensureDayTypes(db, owner, now),
        markedSupplements(db, owner, today),
      ]);
      return list.map(({ id, name, brand, schedule }: Supplement) => ({
        id,
        name,
        brand,
        // Uno già segnato oggi si racconta da domani: sospeso stasera, risulta subito fermo.
        ...supplementLines(schedule, marked.has(id) ? addDays(today, 1) : today, meals, types),
      }));
    },
    [db],
  );

  const load = useCallback(async () => {
    if (userId === undefined) return;
    await read(userId)
      .then((next) => {
        setItems(next);
        succeed(READ);
      })
      .catch((error: unknown) => {
        console.error('Integratori non letti', error);
        fail(READ);
      });
  }, [read, userId, succeed, fail]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );
  // Un giro di sincronizzazione può portare integratori da un altro telefono.
  const { lastSuccessAt } = useSync().state;
  useEffect(() => {
    if (lastSuccessAt !== null) void load();
  }, [lastSuccessAt, load]);

  const groups = [
    { title: 'In uso', items: items.filter((item) => !item.stopped) },
    { title: 'Sospesi', items: items.filter((item) => item.stopped) },
  ].filter((group) => group.items.length > 0);

  return (
    <View style={[styles.screen, { backgroundColor: colors.background, paddingTop: insets.top }]}>
      <BackHeader title="Integratori" testID="integratori-indietro" />
      <ScrollView contentContainerStyle={styles.content} testID="integratori-elenco">
        {loaded === undefined ? (
          <ReadNotice
            view={view}
            waiting="Caricamento degli integratori in corso…"
            error="Impossibile caricare gli integratori."
            onRetry={() => void retry(load)}
          />
        ) : items.length === 0 ? (
          <TaraText color="textSecondary" testID="integratori-vuoto">
            Aggiungi gli integratori che prendi, con dose, momento e giorni. In Oggi basta una
            spunta per segnarli tutti.
          </TaraText>
        ) : (
          groups.map((group) => (
            <View
              key={group.title}
              style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}
            >
              <TaraText variant="section" accessibilityRole="header" style={styles.heading}>
                {group.title}
              </TaraText>
              {group.items.map((item) => (
                <SupplementItem
                  key={item.id}
                  item={item}
                  onPress={() => router.push({ pathname: '/integratore', params: { id: item.id } })}
                />
              ))}
            </View>
          ))
        )}
        {items.length === 0 ? null : (
          <PressableScale
            testID="integratori-promemoria"
            onPress={() => router.push('/promemoria')}
            accessibilityLabel="Promemoria: orari e notifiche"
            style={[
              styles.card,
              styles.reminders,
              { backgroundColor: colors.surface, borderColor: colors.border },
            ]}
          >
            <View style={styles.text}>
              <TaraText>Promemoria</TaraText>
              <TaraText variant="caption" color="textSecondary">
                Orari e notifiche
              </TaraText>
            </View>
            <Icon name="chevronRight" color="textSecondary" />
          </PressableScale>
        )}
      </ScrollView>
      <View style={[styles.footer, { paddingBottom: space.l + insets.bottom }]}>
        <Button
          label="Aggiungi integratore"
          onPress={() => router.push('/aggiungi-integratore')}
          testID="aggiungi-integratore"
        />
      </View>
    </View>
  );
}

function SupplementItem({ item, onPress }: { item: Item; onPress: () => void }) {
  const { colors } = useTheme();
  const { name, brand, dose, when, warning } = item;
  const spoken = [name, brand, dose, when, warning].filter(Boolean).join(', ');
  return (
    <PressableScale
      testID={`voce-${name}`}
      onPress={onPress}
      accessibilityLabel={spoken}
      style={[styles.item, { borderColor: colors.border }]}
    >
      <View style={styles.text}>
        <TaraText variant="bodyStrong">{name}</TaraText>
        {[brand, dose, when].map((line, index) =>
          line ? (
            <TaraText key={index} variant="caption" color="textSecondary">
              {line}
            </TaraText>
          ) : null,
        )}
        {warning === null ? null : (
          <View style={styles.warning}>
            <Icon name="alert" color="error" size={16} />
            <TaraText variant="caption" color="error" style={styles.text}>
              {warning}
            </TaraText>
          </View>
        )}
      </View>
      <Icon name="chevronRight" color="text" size={20} />
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { padding: space.l, gap: space.m },
  card: { borderRadius: radius.panel, borderWidth: 1, paddingHorizontal: space.l },
  reminders: {
    minHeight: touch.primary,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.s,
    paddingVertical: space.s,
  },
  heading: { paddingVertical: space.m },
  item: {
    minHeight: touch.primary,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.s,
    paddingVertical: space.m,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  text: { flex: 1, minWidth: 0 },
  warning: { flexDirection: 'row', gap: space.xs, paddingTop: space.xs },
  footer: { paddingHorizontal: space.l, paddingTop: space.m },
});
