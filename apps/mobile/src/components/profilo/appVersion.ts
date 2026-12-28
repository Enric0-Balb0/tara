import { ofDate } from '@/domain/diary';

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
 * La riga in fondo a Impostazioni che dice quale APK è installato (RF-165): "Versione 0.2.1" e
 * sotto "27/12/2026 · 9257f50". Data e commit ci sono solo nelle build fatte con gli script; in
 * sviluppo resta la versione. Null se la versione non si conosce.
 */
export function describeVersion(
  version: string | undefined,
  build: unknown,
): { title: string; detail: string | null; spoken: string } | null {
  if (version === undefined) return null;
  const name = `Versione ${version}`;
  if (!isBuildInfo(build)) return { title: name, detail: null, spoken: name };
  const [year, month, day] = build.date.split('-');
  const changes = build.dirty ? ' con modifiche' : '';
  return {
    title: name,
    detail: `${day}/${month}/${year} · ${build.commit}${changes}`,
    // Il commit una cifra alla volta: letto intero sembrerebbe un numero.
    spoken: `${name}, ${ofDate(build.date)}, codice ${[...build.commit].join(' ')}${changes}`,
  };
}
