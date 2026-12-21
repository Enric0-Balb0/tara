/**
 * Un'impostazione salvata come oggetto JSON (`user_setting`): si legge senza fidarsi del testo,
 * perché può averlo scritto una versione diversa dell'app su un altro telefono.
 */

/** L'oggetto JSON salvato, con tutti i suoi campi; null se manca o non è un oggetto. */
export function storedObject(text: string | null): Record<string, unknown> | null {
  if (text === null) return null;
  try {
    const value: unknown = JSON.parse(text);
    return typeof value === 'object' && value !== null && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

/** La chiave dell'opzione salvata, se è ancora una di quelle che ci sono. */
export const oneOf = <T extends string>(options: readonly { key: T }[], value: unknown): T | null =>
  options.find(({ key }) => key === value)?.key ?? null;
