/**
 * La logica di `MacroColorsProvider` (RF-59), senza React: le scelte sui colori dei macro sopra
 * `createSettingController`, che decide letture, coda delle scritture ed errori.
 */

import { createSettingController } from '@/data/settingController';

import type { MacroToken } from './colors';
import type { MacroColorChoice } from './macroColors';

export interface MacroColorsDeps {
  read: (userId: string) => Promise<MacroColorChoice>;
  write: (userId: string, choice: MacroColorChoice) => Promise<void>;
  /** La scelta da mostrare è cambiata. */
  onChange: (choice: MacroColorChoice) => void;
  onError: (kind: 'read' | 'write', error: unknown) => void;
}

export interface MacroColorsController {
  /** L'account corrente (undefined: nessuno, quindi i predefiniti). */
  setUser: (userId: string | undefined) => Promise<void>;
  /** Rilegge la scelta, dopo un giro di sincronizzazione. */
  refresh: () => Promise<void>;
  /** La tinta di un macro (null: il predefinito), mostrata subito e salvata in coda. */
  choose: (macro: MacroToken, tintId: string | null) => Promise<void>;
  /** Tutti i macro al predefinito. */
  reset: () => Promise<void>;
  choice: () => MacroColorChoice;
}

const EMPTY: MacroColorChoice = {};

export function createMacroColorsController(deps: MacroColorsDeps): MacroColorsController {
  const { read, onChange, onError } = deps;
  const setting = createSettingController({ empty: EMPTY, read, onChange, onError });
  return {
    setUser: setting.setUser,
    refresh: setting.refresh,
    choose: (macro, tintId) =>
      setting.save(
        ({ [macro]: _previous, ...rest }) =>
          tintId === null ? rest : { ...rest, [macro]: tintId },
        deps.write,
      ),
    reset: () => setting.save(() => EMPTY, deps.write),
    choice: setting.value,
  };
}
