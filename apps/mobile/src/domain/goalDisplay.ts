/**
 * Gli obiettivi di Oggi in parole (RF-45, RF-162): "Registrato" mostra quanto c'è contro il
 * target, "Rimanente" quanto manca. Oltre il target "Rimanente" dice solo di quanto ("+12 g"),
 * senza rosso né rimproveri. Senza target i due modi sono uguali: non c'è niente da cui togliere.
 */

import type { GoalDisplay } from './appearance';
import { formatTotal, type Total } from './diary';
import { formatAmount } from './format';
import { goalFigures, remaining, remainingText, roundedLeft } from './targets';
import { formatLitres, spokenLitres, waterFigures, waterLeft, waterText } from './water';

export interface GoalText {
  /** In evidenza: "49" o "191". */
  value: string;
  /** Accanto, attenuato: " / 240" o " g rimasti". */
  rest: string;
  /** Per il lettore dello schermo, senza il nome della riga. */
  spoken: string;
}

/**
 * Il segno davanti a un valore ricavato da un totale che è un minimo: quello che resta è al
 * massimo tanto, quello in più almeno tanto.
 */
function bound(incomplete: boolean, over: boolean): { sign: string; spoken: string } {
  if (!incomplete) return { sign: '', spoken: '' };
  return over ? { sign: '≥ ', spoken: 'almeno ' } : { sign: '≤ ', spoken: 'al massimo ' };
}

/** Una riga dei macro, in grammi. */
export function macroGoal(display: GoalDisplay, logged: Total, target: number | null): GoalText {
  if (display === 'logged' || target === null) {
    const targetText = target === null ? null : formatAmount(target, 'grams');
    return {
      ...goalFigures(formatTotal(logged, 'macro'), targetText),
      spoken: `${formatAmount(logged.amount, 'grams')} di ${targetText ?? '–'} grammi`,
    };
  }
  const left = roundedLeft(target, logged.amount);
  const goal = formatAmount(target, 'grams');
  const amount = formatAmount(Math.abs(left), 'grams');
  const { sign, spoken } = bound(logged.incomplete, left < 0);
  const one = Math.abs(left) === 1;
  if (left < 0) {
    return {
      value: `${sign}+${amount}`,
      rest: ' g',
      spoken: `${spoken}${amount} ${one ? 'grammo' : 'grammi'} oltre il target di ${goal}`,
    };
  }
  return {
    value: `${sign}${amount}`,
    rest: one ? ' g rimasto' : ' g rimasti',
    spoken: `${spoken}${amount} ${one ? 'grammo rimasto' : 'grammi rimasti'} di ${goal}`,
  };
}

export interface KcalText extends GoalText {
  /** A destra delle kcal: l'altro numero e il previsto dal piano. */
  note: string | null;
  /** Il superamento da segnare con il colore; mai con "Rimanente". */
  over: boolean;
}

/** La prima riga degli obiettivi, con quanto è ancora previsto dal piano. */
export function kcalGoal(
  display: GoalDisplay,
  logged: Total,
  target: number | null,
  planned: number,
): KcalText {
  const loggedText = formatTotal(logged, 'kcal');
  const plannedText = planned > 0 ? `previste ${formatAmount(planned, 'kcal')}` : null;
  const withNote = (figures: GoalText, first: string | null, over: boolean): KcalText => {
    const note = [first, plannedText].filter((part) => part !== null).join(' · ') || null;
    const spoken = note === null ? figures.spoken : `${figures.spoken}, ${note}`;
    return { ...figures, spoken, note, over };
  };
  if (display === 'logged' || target === null) {
    const goal = target === null ? null : formatAmount(target, 'kcal');
    const left = remaining(target, logged.amount);
    const spoken = `${loggedText} kcal${goal === null ? '' : ` di ${goal}`}`;
    // Un target con i macro ma senza kcal: le kcal si mostrano da sole, senza "/ –".
    return withNote(
      { ...goalFigures(loggedText, goal, 'kcal', 'omit'), spoken },
      remainingText(left, 'kcal'),
      left !== null && left < 0,
    );
  }
  const left = roundedLeft(target, logged.amount);
  const goal = formatAmount(target, 'kcal');
  const amount = formatAmount(Math.abs(left), 'kcal');
  const { sign, spoken } = bound(logged.incomplete, left < 0);
  const word = left === 1 ? 'rimasta' : 'rimaste';
  const figures: GoalText =
    left < 0
      ? {
          value: `${sign}+${amount}`,
          rest: ' kcal',
          spoken: `${spoken}${amount} kcal oltre il target di ${goal}`,
        }
      : {
          value: `${sign}${amount}`,
          rest: ` kcal ${word}`,
          spoken: `${spoken}${amount} kcal ${word} di ${goal}`,
        };
  return withNote(figures, `registrate ${loggedText}`, false);
}

/** La riga dell'acqua, in litri. */
export function waterGoal(display: GoalDisplay, ml: number, target: number | null): GoalText {
  if (display === 'logged' || target === null) {
    return { ...waterFigures(ml, target), spoken: waterText(ml, target) };
  }
  const left = waterLeft(target, ml);
  const { value } = waterFigures(Math.abs(left), null);
  const spoken = spokenLitres(Math.abs(left));
  const goal = formatLitres(target);
  return left < 0
    ? { value: `+${value}`, rest: ' l', spoken: `${spoken} oltre il target di ${goal}` }
    : { value, rest: ' l rimasti', spoken: `${spoken} rimasti di ${goal}` };
}
