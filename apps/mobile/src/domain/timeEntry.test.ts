import { describe, expect, it } from 'vitest';

import type { TimeKey } from './timeEntry';
import { pressTimeKey, shownTime, startTimeInput, timeFromInput } from './timeEntry';

const type = (keys: string, start: string | null = null) =>
  [...keys].reduce(
    (input, key) => pressTimeKey(input, key === '<' ? 'delete' : (key as TimeKey)),
    startTimeInput(start),
  );
const read = (keys: string, start: string | null = null) => {
  const input = type(keys, start);
  return [shownTime(input), timeFromInput(input)];
};

describe('tastierino degli orari', () => {
  it('quattro cifre, e i due punti si mettono da soli', () => {
    expect(read('')).toEqual(['--:--', null]);
    expect(read('1')).toEqual(['1-:--', null]);
    expect(read('173')).toEqual(['17:3-', null]);
    expect(read('1730')).toEqual(['17:30', '17:30']);
    expect(read('0005')).toEqual(['00:05', '00:05']);
  });

  it('una cifra che può essere solo un’ora intera prende lo zero davanti', () => {
    expect(read('730')).toEqual(['07:30', '07:30']);
  });

  it('le sole ore valgono all’ora in punto', () => {
    expect(read('22')).toEqual(['22:--', '22:00']);
    expect(read('7')).toEqual(['07:--', '07:00']);
  });

  it('una cifra che darebbe un orario che non esiste non conta', () => {
    expect(read('25')).toEqual(['2-:--', null]);
    expect(read('236')).toEqual(['23:--', '23:00']);
    expect(read('17305')).toEqual(['17:30', '17:30']);
  });

  it('parte dall’orario salvato: la prima cifra lo sostituisce, cancella toglie l’ultima', () => {
    expect(read('', '07:30')).toEqual(['07:30', '07:30']);
    expect(read('1', '07:30')).toEqual(['1-:--', null]);
    expect(read('<', '07:30')).toEqual(['07:3-', null]);
    expect(read('<5', '07:30')).toEqual(['07:35', '07:35']);
    expect(read('<', null)).toEqual(['--:--', null]);
  });
});
