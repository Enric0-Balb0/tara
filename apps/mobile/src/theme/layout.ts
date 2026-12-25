/** Spazi, raggi e dimensioni dei tocchi (docs/design.md, "Spazi, raggi, dimensioni"). */

/** Griglia da 4. */
export const space = { xs: 4, s: 8, m: 12, l: 16, xl: 20, xxl: 24, xxxl: 32 } as const;

export const radius = { label: 4, field: 10, key: 12, button: 14, panel: 16, sheet: 24 } as const;

/** Altezze minime: ogni elemento toccabile almeno 44 × 44. */
export const touch = { min: 44, key: 54, primary: 52 } as const;

/** Colonne delle righe, uguali in ogni lista: il nome prende lo spazio che resta. */
export const columns = { weight: 56, kcal: 44, macro: 44, gap: 8 } as const;

/**
 * Righe degli obiettivi di Oggi: etichetta del macro a larghezza fissa, barra sottile che prende
 * lo spazio che resta, valore "49 / 240" a destra. Le stesse in ogni riga, acqua compresa.
 */
export const goals = { label: 92, value: 84, gap: 8 } as const;

/**
 * Densità della scheda degli obiettivi, presa dalla tavola "Bilancia con i colori dei dischi":
 * 10 tra una riga e l'altra, 12 sopra e 14 sotto. Fuori dalla griglia da 4 per scelta: le righe
 * non si toccano (i tocchi, l'acqua e l'invito al Piano, restano da 44 con hitSlop).
 */
export const goalsCard = { rowGap: 10, paddingTop: 12, paddingBottom: 14 } as const;

/** Diametro degli avatar: intestazione di Oggi, scelta, in cima al Profilo, anteprima. */
export const avatarSize = { header: 28, option: 48, profile: 72, preview: 96 } as const;

/** Larghezza minima di un campo dei target nel Piano, con il testo non ingrandito. */
export const targetField = 88;

/** Testo ingrandito oltre il quale TaraText non scala più (docs/design.md, "Carattere"). */
export const MAX_FONT_SCALE = 1.3;

/**
 * Le colonne degli obiettivi con il testo ingrandito dal telefono: crescono con il testo, fino
 * al 130%, sulla griglia da 4. Così nome e valore non si tagliano e le barre restano in colonna.
 */
export function goalColumns(fontScale: number): { label: number; value: number } {
  return { label: grown(goals.label, fontScale), value: grown(goals.value, fontScale) };
}

/**
 * Le colonne di peso, kcal e macro (RF-162) con il testo ingrandito dal telefono, una sola fonte per
 * voci, voci previste, totali e legenda del pasto: crescono con il testo fino al 130%, sulla
 * griglia da 4, così "1250 g", "1250" e "125,5" non si tagliano mai. Lo spazio resta 8.
 */
export function entryColumns(fontScale: number): {
  weight: number;
  kcal: number;
  macro: number;
  gap: number;
} {
  return {
    weight: grown(columns.weight, fontScale),
    kcal: grown(columns.kcal, fontScale),
    macro: grown(columns.macro, fontScale),
    gap: columns.gap,
  };
}

/**
 * La larghezza minima di un campo dei target nel Piano ("2790 kcal", "376 g"): cresce con il
 * testo. Tre campi stanno in riga su un telefono da 360 dp; con meno spazio vanno a capo invece
 * di tagliare il numero.
 */
export function targetFieldWidth(fontScale: number): number {
  return grown(targetField, fontScale);
}

/**
 * Il margine ai lati della griglia del calendario: 12 se c'è posto, meno sugli schermi stretti
 * perché i sette giorni restino larghi almeno 44 (a 320 dp è 6).
 */
export function calendarInset(width: number): number {
  return Math.max(0, Math.min(space.m, Math.floor((width - 7 * touch.min) / 2)));
}

/**
 * La larghezza minima di una delle tre azioni in fila nel menù di una voce: "Sposta" con la freccia
 * (49 di testo, il resto fisso). A 360 dp stanno in riga, con meno spazio o il testo grande vanno
 * a capo intere.
 */
export function menuThird(fontScale: number): number {
  return Math.ceil(48 + 49 * Math.min(Math.max(fontScale, 1), MAX_FONT_SCALE));
}

/** Una larghezza cresciuta con il testo, tra il 100% e il 130%, arrotondata alla griglia da 4. */
function grown(width: number, fontScale: number): number {
  const scale = Math.min(Math.max(fontScale, 1), MAX_FONT_SCALE);
  return Math.ceil((width * scale) / 4) * 4;
}

/**
 * La colonna dei valori degli obiettivi: almeno quella del documento (cresciuta con il testo),
 * e se un valore è più largo, larga quanto il più largo, sulla griglia da 4. Tutte le righe
 * usano la stessa, così le barre finiscono alla stessa x anche con il testo ingrandito.
 */
export function fitColumn(base: number, widths: readonly number[]): number {
  return widths.reduce((widest, width) => Math.max(widest, Math.ceil(width / 4) * 4), base);
}

/**
 * Il tocco esteso a 44 solo in verticale, per un elemento basso a vista: in orizzontale gli
 * elementi vicini sono a 4 dp e il tocco di uno coprirebbe l'altro.
 */
export function verticalSlop(height: number): { top: number; bottom: number } {
  const slop = Math.max(0, (touch.min - height) / 2);
  return { top: slop, bottom: slop };
}
