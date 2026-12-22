import {
  createContext,
  type ReactNode,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useState,
} from 'react';
import { Alert, Appearance as Phone, AppState } from 'react-native';

import {
  changeAppearance,
  DEFAULT_PERSONALIZATION,
  type Personalization,
  renameProfile,
  rereadPersonalization,
  savedPersonalization,
} from '@/data/appearanceStore';
import { useDatabase } from '@/data/DatabaseProvider';
import { useSession } from '@/data/SessionProvider';
import { createSettingController } from '@/data/settingController';
import { useSync } from '@/data/SyncProvider';
import { WritesClosedError } from '@/data/writeGate';
import {
  type Appearance,
  DEFAULT_APPEARANCE,
  type FoodColumn,
  foodColumn,
  type ThemeChoice,
} from '@/domain/appearance';
import { cleanName } from '@/domain/profile';

interface AppearanceState extends Personalization {
  /** Cambia una o più scelte: si vedono subito e si salvano. */
  change: (patch: Partial<Appearance>) => void;
  /** Cambia il nome del profilo (RF-160), mentre si scrive; vuoto lo toglie. */
  rename: (name: string) => void;
  /** Salva adesso il nome che si sta scrivendo: si lascia il campo o la schermata. */
  saveName: () => void;
  /** Rilegge: il nome si cambia anche da "Obiettivo e misure". */
  refresh: () => void;
}

const AppearanceContext = createContext<AppearanceState | null>(null);

/**
 * Il solo tema, letto da `useTheme` in ogni componente: a parte, perché un nome che si sta
 * scrivendo o un'altra scelta non devono ridisegnare tutta l'app. Fuori dal provider (o prima
 * dell'accesso) è il predefinito.
 */
export const ThemeChoiceContext = createContext<ThemeChoice>(DEFAULT_APPEARANCE.theme);

/**
 * Avatar, nome, tema e aspetto di Oggi (RF-161, RF-162) per tutta l'app. La prima lettura è
 * sincrona: la prima schermata ha già il tema scelto, senza passare da quello del telefono. Senza un
 * account valgono i predefiniti. La logica sta in `settingController`.
 */
export function AppearanceProvider({ children }: { children: ReactNode }) {
  const db = useDatabase();
  const { session } = useSession();
  const userId = session?.user.id;
  const [value, setValue] = useState(DEFAULT_PERSONALIZATION);
  const [controller] = useState(() =>
    createSettingController<Personalization>({
      empty: DEFAULT_PERSONALIZATION,
      read: (user) => savedPersonalization(db, user),
      reread: (user) => rereadPersonalization(db, user),
      onChange: setValue,
      onError: (kind, error) => {
        if (kind === 'read') {
          console.error('Aspetto non letto', error);
          return;
        }
        // Il nome in attesa si salva da solo: mentre si cancella tutto non c'è niente da dire.
        if (error instanceof WritesClosedError) return;
        console.error('Aspetto non salvato', error);
        Alert.alert('Modifica non salvata', 'Il telefono non è riuscito a salvarla. Riprova.');
      },
    }),
  );

  // Prima che lo schermo si disegni, non dopo: altrimenti si vedrebbe il tema sbagliato.
  useLayoutEffect(() => {
    void controller.setUser(userId);
  }, [controller, userId]);

  // Un giro di sync può aver portato le scelte fatte su un altro telefono.
  const { lastSuccessAt } = useSync().state;
  useEffect(() => {
    if (lastSuccessAt !== null) void controller.refresh();
  }, [controller, lastSuccessAt]);

  // Dal secondo piano Android può chiudere l'app: il nome in attesa si salva prima.
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state !== 'active') void controller.flush();
    });
    return () => subscription.remove();
  }, [controller]);

  // Anche a ciò che disegna Android: avvisi, foglio di condivisione e, dove segue l'app, tastiera.
  const { theme } = value.appearance;
  useEffect(() => {
    Phone.setColorScheme(theme === 'system' ? 'auto' : theme);
  }, [theme]);

  // Stabili: chi le usa in un effetto non riparte a ogni scelta.
  const actions = useMemo(
    () => ({
      change: (patch: Partial<Appearance>) =>
        void controller.save(
          (current) => ({ ...current, appearance: { ...current.appearance, ...patch } }),
          (user) => changeAppearance(db, user, patch, new Date()),
        ),
      rename: (name: string) =>
        controller.saveLater(
          (current) => ({ ...current, name: cleanName(name) }),
          (user) => renameProfile(db, user, name, new Date()),
        ),
      saveName: () => void controller.flush(),
      refresh: () => void controller.refresh(),
    }),
    [controller, db],
  );
  const state = useMemo(() => ({ ...value, ...actions }), [value, actions]);
  return (
    <ThemeChoiceContext.Provider value={theme}>
      <AppearanceContext.Provider value={state}>{children}</AppearanceContext.Provider>
    </ThemeChoiceContext.Provider>
  );
}

export function useAppearance(): AppearanceState {
  const state = useContext(AppearanceContext);
  if (!state) throw new Error('useAppearance fuori da AppearanceProvider');
  return state;
}

/** Il macro accanto alle kcal negli elenchi di alimenti (RF-162). */
export function useFoodColumn(): FoodColumn {
  return foodColumn(useAppearance().appearance.column);
}
