import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Alert, ScrollView, StyleSheet, View } from 'react-native';

import { Button } from '@/components/ui/Button';
import { TaraText } from '@/components/ui/TaraText';
import { useDatabase } from '@/providers/DatabaseProvider';
import { useSession } from '@/providers/SessionProvider';
import { discardRejected, type RejectedEntry, rejectedEntries } from '@/data/sync/syncOutbox';
import { useSync } from '@/providers/SyncProvider';
import { formatDate, formatTime } from '@/domain/format';
import { describeSync, failureDetail, rejectionReason, tableLabel } from '@/domain/syncText';
import { radius, space } from '@/theme/layout';
import { useTheme } from '@/theme/useTheme';

/**
 * Sincronizzazione (RNF-03, spec 6.13), dalla riga in Impostazioni: lo stato, "Sincronizza ora" e
 * le modifiche che il server non ha accettato, con il motivo. "Scarta la modifica" toglie la
 * voce dalla coda; il giro dopo riscarica tutto e riporta la riga com'è sul server.
 */
export default function SyncScreen() {
  const { colors } = useTheme();
  const db = useDatabase();
  const { session } = useSession();
  const { state, syncNow } = useSync();
  const userId = session?.user.id ?? null;
  const [rejected, setRejected] = useState<RejectedEntry[]>([]);
  const panel = [styles.panel, { backgroundColor: colors.surface, borderColor: colors.border }];

  const load = useCallback(async () => {
    if (userId === null) return;
    const entries = await rejectedEntries(db, userId);
    setRejected(entries);
  }, [db, userId]);

  // Si rilegge all'arrivo sulla schermata, quando cambia il conteggio e a ogni fine giro.
  const { rejected: rejectedCount, phase } = state;
  useFocusEffect(
    useCallback(() => {
      if (phase === 'running') return;
      if (rejectedCount === 0) {
        setRejected([]);
        return;
      }
      void load().catch((error: unknown) => console.error('Modifiche rifiutate non lette', error));
    }, [load, rejectedCount, phase]),
  );

  const last = state.lastSuccessAt === null ? null : new Date(state.lastSuccessAt);
  const detail =
    state.lastFailure !== null
      ? failureDetail(state.lastFailure)
      : last !== null
        ? `Ultima sincronizzazione completata il ${formatDate(last)} alle ${formatTime(last)}.`
        : null;

  const discard = (entry: RejectedEntry) =>
    Alert.alert(
      'Scartare la modifica?',
      'Sul dispositivo viene ripristinata la versione del server. Se il dato non è presente sul server, viene rimosso.',
      [
        { text: 'Annulla', style: 'cancel' },
        {
          text: 'Scarta',
          style: 'destructive',
          onPress: () => {
            if (userId === null) return;
            void discardRejected(db, userId, entry.table, entry.rowKey)
              .then(load)
              .then(() => syncNow())
              .catch((error: unknown) => {
                console.error('Modifica non scartata', error);
                Alert.alert('Impossibile scartare la modifica', 'Riprova.');
              });
          },
        },
      ],
    );

  return (
    <ScrollView
      style={{ backgroundColor: colors.background }}
      contentContainerStyle={styles.content}
    >
      <View style={styles.section}>
        <View accessible style={panel} testID="stato-sincronizzazione">
          <TaraText variant="bodyStrong">{describeSync(state, new Date())}</TaraText>
          {detail !== null ? (
            <TaraText variant="caption" color="textSecondary">
              {detail}
            </TaraText>
          ) : null}
        </View>
        <Button
          kind="secondary"
          label="Sincronizza ora"
          onPress={() => void syncNow()}
          loading={state.phase === 'running'}
          testID="sincronizza-ora"
        />
        <TaraText variant="caption" color="textSecondary">
          La sincronizzazione è automatica all’apertura dell’app e poco dopo ogni modifica.
        </TaraText>
      </View>

      {rejected.length > 0 ? (
        <View style={styles.section}>
          <TaraText variant="minimum" color="textSecondary">
            Modifiche non accettate
          </TaraText>
          {rejected.map((entry) => (
            <View key={`${entry.table}|${entry.rowKey}`} style={panel} testID="modifica-rifiutata">
              <TaraText variant="bodyStrong">{tableLabel(entry.table)}</TaraText>
              <TaraText variant="caption" color="textSecondary">
                {rejectionReason(entry.reason)}
              </TaraText>
              <Button
                kind="quiet"
                label="Scarta la modifica"
                onPress={() => discard(entry)}
                accessibilityLabel={`Scarta la modifica: ${tableLabel(entry.table)}`}
              />
            </View>
          ))}
        </View>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: space.l, gap: space.l },
  section: { gap: space.s },
  panel: {
    borderRadius: radius.button,
    borderWidth: 1,
    paddingHorizontal: space.l,
    paddingVertical: space.m,
    gap: space.xs,
  },
});
