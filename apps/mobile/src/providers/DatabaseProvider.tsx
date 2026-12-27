/**
 * Il database dell'app, cifrato (RNF-15), per tutte le schermate: `useDatabase()`.
 * Prima della prima schermata prepara database e sessione (`databaseBoot.ts`); poi
 * `SQLiteProvider` apre `tara.db` e `initAppDatabase` mette la chiave e migra lo schema.
 * Colla React, verificata sul telefono: la logica è in `databaseBoot.ts`.
 *
 * Unico modulo che usa `useSQLiteContext` (regola di ESLint): le transazioni esclusive di
 * expo-sqlite aprono una connessione senza chiave, quella di `keyedDatabase` la mette.
 */
import {
  openDatabaseAsync,
  type SQLiteDatabase,
  SQLiteProvider,
  useSQLiteContext,
} from 'expo-sqlite';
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
import { Alert, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button } from '@/components/ui/Button';
import { firstScreenReady } from '@/components/ui/splash';
import { TaraText } from '@/components/ui/TaraText';
import { space } from '@/theme/layout';
import { useTheme } from '@/theme/useTheme';

import { appDatabase, createBoot, initAppDatabase } from '@/data/database/databaseBoot';
import { bootNotice } from '@/data/database/databaseStatus';
import { DB_NAME, type PrepareOutcome, prepareDatabase } from '@/data/database/dbEncryption';
import { dbEncryptionPorts } from '@/data/database/dbEncryptionPorts';
import type { SqlDatabase } from '@/data/database/sql';
import { AUTH_STORAGE_KEY, authStorage } from '@/data/account/supabase';
import { type WriteGate, writeGate } from '@/data/database/writeGate';

/** Un avvio per volta in tutto il processo (vedi `createBoot`). */
const boot = createBoot({
  prepareDatabase: () => prepareDatabase(dbEncryptionPorts),
  loadSession: () => authStorage.load([AUTH_STORAGE_KEY]),
});

type BootState =
  | { kind: 'pending' }
  | { kind: 'ready'; key: string | null; outcome: PrepareOutcome }
  | { kind: 'failed' };

/** Com'è andato l'avvio del database: per la riga di stato in Privacy e consensi. */
export interface DatabaseStatus {
  outcome: PrepareOutcome;
}

/** Una connessione nuova a `tara.db`, per le transazioni esclusive; la chiave la mette chi chiama. */
function connectionOpener(raw: SQLiteDatabase): () => Promise<SQLiteDatabase> {
  return () => openDatabaseAsync(DB_NAME, { ...raw.options, useNewConnection: true });
}

const WriteGateContext = createContext<WriteGate | null>(null);
const DatabaseStatusContext = createContext<DatabaseStatus | null>(null);

/**
 * Gate d'avvio: finché database e sessione non sono pronti non mostra niente, e resta la
 * schermata di avvio. Se qualcosa fallisce (SecureStore, chiave, file, apertura del database)
 * mostra una schermata con "Riprova", che ripete l'avvio da capo.
 */
export function DatabaseProvider({ children }: { children: ReactNode }) {
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<BootState>({ kind: 'pending' });
  // SQLiteProvider può chiamare onError a ogni render: un solo log per tentativo.
  const openErrorLogged = useRef(false);

  useEffect(() => {
    let active = true;
    boot().then(
      ({ key, outcome }) => {
        if (!active) return;
        // Solo l'esito: mai la chiave nei log.
        if (__DEV__) console.info(`Database sul telefono: ${outcome}`);
        setState({ kind: 'ready', key, outcome });
        // Una volta per avvio: il seguente trova la chiave nuova e non avvisa più.
        const notice = bootNotice(outcome);
        if (notice !== null) Alert.alert(notice.title, notice.message);
      },
      (error: unknown) => {
        if (!active) return;
        console.error('Avvio dei dati non riuscito', error instanceof Error ? error.message : error);
        setState({ kind: 'failed' });
      },
    );
    return () => {
      active = false;
    };
  }, [attempt]);

  const retry = useCallback(() => {
    openErrorLogged.current = false;
    setState({ kind: 'pending' });
    setAttempt((n) => n + 1);
  }, []);

  // SQLiteProvider chiama onError durante il proprio render: lo stato si cambia dopo.
  const openFailed = useCallback((error: Error) => {
    void Promise.resolve().then(() => {
      if (!openErrorLogged.current) {
        openErrorLogged.current = true;
        console.error('Apertura del database non riuscita', error.message);
      }
      setState({ kind: 'failed' });
    });
  }, []);

  // Solo l'esito, mai la chiave, nel contesto.
  const outcome = state.kind === 'ready' ? state.outcome : null;
  const status = useMemo(() => (outcome === null ? null : { outcome }), [outcome]);

  if (state.kind === 'pending') return null;
  if (state.kind === 'failed') return <BootFailure onRetry={retry} />;
  return (
    <DatabaseStatusContext.Provider value={status}>
      <OpenDatabase dbKey={state.key} onError={openFailed}>
        {children}
      </OpenDatabase>
    </DatabaseStatusContext.Provider>
  );
}

function OpenDatabase({
  dbKey,
  onError,
  children,
}: {
  dbKey: string | null;
  onError: (error: Error) => void;
  children: ReactNode;
}) {
  // Stabile: SQLiteProvider riapre il database quando onInit cambia.
  const onInit = useCallback(
    (raw: SQLiteDatabase) => initAppDatabase(raw, dbKey, connectionOpener(raw)),
    [dbKey],
  );
  return (
    <SQLiteProvider databaseName={DB_NAME} onInit={onInit} onError={onError}>
      <KeyedDatabase dbKey={dbKey}>{children}</KeyedDatabase>
    </SQLiteProvider>
  );
}

function KeyedDatabase({ dbKey, children }: { dbKey: string | null; children: ReactNode }) {
  const raw = useSQLiteContext();
  // Stabile finché il database è lo stesso: i provider lo usano nelle dipendenze degli effetti.
  // Il passaggio senza cast è la prova che expo-sqlite soddisfa KeyedSource (vedi anche
  // keyedDatabase.test.ts).
  const gate = useMemo(
    () => writeGate(appDatabase(raw, dbKey, connectionOpener(raw))),
    [raw, dbKey],
  );
  return <WriteGateContext.Provider value={gate}>{children}</WriteGateContext.Provider>;
}

function BootFailure({ onRetry }: { onRetry: () => void }) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <View
      style={[
        styles.failure,
        {
          backgroundColor: colors.background,
          paddingTop: insets.top + space.xxl,
          paddingBottom: insets.bottom + space.xxl,
        },
      ]}
      testID="avvio-fallito"
      // L'errore si vede: senza, la schermata di avvio lo coprirebbe.
      onLayout={firstScreenReady}
    >
      <TaraText variant="section" accessibilityRole="header" style={styles.center}>
        Impossibile aprire i dati sul dispositivo
      </TaraText>
      <TaraText color="textSecondary" style={styles.center}>
        I dati restano sul dispositivo e non vanno persi. Riprova tra qualche istante.
      </TaraText>
      <Button label="Riprova" onPress={onRetry} testID="avvio-riprova" />
    </View>
  );
}

/**
 * Il database dell'app; va usato dentro `DatabaseProvider`. Mentre i dati si cancellano le
 * scritture sono rifiutate con `WritesClosedError` (`writeGate.ts`).
 */
export function useDatabase(): SqlDatabase {
  return useWriteGate().db;
}

/** Per sapere quando qualcosa è stato scritto (`WriteGate.onWrite`), senza il cancello intero. */
export function useOnWrite(): WriteGate['onWrite'] {
  return useWriteGate().onWrite;
}

/** Il cancello delle scritture: solo per la sessione e il catalogo, il resto usa `useDatabase`. */
export function useWriteGate(): WriteGate {
  const gate = useContext(WriteGateContext);
  if (gate === null) throw new Error('useDatabase va usato dentro DatabaseProvider');
  return gate;
}

/** L'esito dell'avvio del database; va usato dentro `DatabaseProvider`. */
export function useDatabaseStatus(): DatabaseStatus {
  const status = useContext(DatabaseStatusContext);
  if (status === null) throw new Error('useDatabaseStatus va usato dentro DatabaseProvider');
  return status;
}

const styles = StyleSheet.create({
  failure: {
    flex: 1,
    justifyContent: 'center',
    paddingHorizontal: space.xxl,
    gap: space.l,
  },
  center: { textAlign: 'center' },
});
