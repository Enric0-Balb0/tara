import { dayAndMonth } from '@/domain/diary';

/** Giorno e commit della build, scritti da plugins/withAppVersion.js in `extra.build`. */
interface BuildInfo {
  date: string;
  commit: string;
  dirty: boolean;
}

function isBuildInfo(value: unknown): value is BuildInfo {
  if (typeof value !== 'object' || value === null) return false;
  const { date, commit, dirty } = value as Partial<Record<keyof BuildInfo, unknown>>;
  return (
    typeof date === 'string' &&
    /^\d{4}-\d{2}-\d{2}$/.test(date) &&
    typeof commit === 'string' &&
    typeof dirty === 'boolean'
  );
}

/**
 * La riga in fondo al Profilo che dice quale APK è installato (RF-165):
 * "Versione 0.2.1 · 27/12/2026 · 9257f50". Data e commit ci sono solo nelle build fatte con gli
 * script; in sviluppo resta "Versione 0.2.1". Null se la versione non si conosce.
 */
export function describeVersion(
  version: string | undefined,
  build: unknown,
): { text: string; spoken: string } | null {
  if (version === undefined) return null;
  const name = `Versione ${version}`;
  if (!isBuildInfo(build)) return { text: name, spoken: name };
  const [year, month, day] = build.date.split('-');
  const spokenDay = dayAndMonth(build.date);
  const of =
    spokenDay.day === 1
      ? 'del 1°'
      : spokenDay.day === 8 || spokenDay.day === 11
        ? `dell’${spokenDay.day}`
        : `del ${spokenDay.day}`;
  const changes = build.dirty ? ' con modifiche' : '';
  return {
    text: `${name} · ${day}/${month}/${year} · ${build.commit}${changes}`,
    // Il commit una cifra alla volta: letto intero sembrerebbe un numero.
    spoken: `${name}, ${of} ${spokenDay.month} ${year}, codice ${[...build.commit].join(' ')}${changes}`,
  };
}
