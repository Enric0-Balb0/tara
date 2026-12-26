import { describe, expect, it } from 'vitest';

import { SYNC_TABLES } from '@/data/sync/syncContract';

import {
  describeSync,
  failureDetail,
  rejectionReason,
  type SyncView,
  tableLabel,
  UNSENT_PROMPT,
} from './syncText';

// Mezzogiorno UTC: in qualunque fuso europeo è lo stesso giorno locale.
const NOW = new Date('2026-12-17T12:00:00.000Z');
const TODAY = new Date('2026-12-17T09:42:00.000Z');

const view = (patch: Partial<SyncView> = {}): SyncView => ({
  phase: 'idle',
  lastSuccessAt: TODAY.toISOString(),
  pending: 0,
  rejected: 0,
  lastFailure: null,
  ...patch,
});

const hhmm = (date: Date) =>
  `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;

describe('describeSync', () => {
  it('says everything is saved with the time of the last round', () => {
    expect(describeSync(view(), NOW)).toBe(`Dati aggiornati · ${hhmm(TODAY)}`);
  });

  it('adds the day when the last round was not today', () => {
    const before = new Date('2026-12-15T09:42:00.000Z');
    expect(describeSync(view({ lastSuccessAt: before.toISOString() }), NOW)).toBe(
      `Dati aggiornati · 15/12 ${hhmm(before)}`,
    );
  });

  it('counts the changes to send', () => {
    expect(describeSync(view({ pending: 3 }), NOW)).toBe('3 modifiche da inviare');
    expect(describeSync(view({ pending: 1 }), NOW)).toBe('1 modifica da inviare');
  });

  it('says a failed round will be retried', () => {
    for (const reason of ['offline', 'server', 'invalid']) {
      expect(describeSync(view({ pending: 3, rejected: 1, lastFailure: reason }), NOW)).toBe(
        'Non riuscita, nuovo tentativo a breve',
      );
    }
  });

  it('names the stops that a retry cannot fix', () => {
    const text = (reason: string) => describeSync(view({ lastFailure: reason }), NOW);
    expect(text('consent')).toBe('Sospesa: consenso mancante');
    expect(text('upgrade')).toBe('Aggiorna l’app per sincronizzare');
    expect(text('unauthorized')).toBe('Sospesa: accesso da rinnovare');
    expect(text('gone')).toBe('Account eliminato');
  });

  it('counts the changes the server did not accept before the ones to send', () => {
    expect(describeSync(view({ rejected: 1, pending: 2 }), NOW)).toBe(
      '1 modifica non accettata dal server',
    );
    expect(describeSync(view({ rejected: 2 }), NOW)).toBe('2 modifiche non accettate dal server');
  });

  it('before the first round says what is happening', () => {
    expect(describeSync(view({ lastSuccessAt: null, phase: 'running' }), NOW)).toBe(
      'Sincronizzazione in corso…',
    );
    expect(describeSync(view({ lastSuccessAt: null }), NOW)).toBe('Dati non ancora sincronizzati');
  });
});

describe('failureDetail', () => {
  it('explains every reason in Italian', () => {
    const reasons = ['offline', 'server', 'invalid', 'upgrade', 'consent', 'unauthorized', 'gone'];
    const texts = reasons.map(failureDetail);
    expect(new Set(texts).size).toBe(reasons.length);
    expect(failureDetail('upgrade')).toMatch(/aggiorna/i);
    expect(failureDetail('consent')).toMatch(/consenso/i);
    expect(failureDetail('qualcosa')).toBe(failureDetail('server'));
  });
});

describe('tableLabel and rejectionReason', () => {
  it('has an Italian name for every synced table', () => {
    for (const table of SYNC_TABLES) expect(tableLabel(table), table).not.toBe('Dato');
  });

  it('names the tables in Italian', () => {
    expect(tableLabel('diary_entry')).toBe('Registrazione del diario');
    expect(tableLabel('meal_slot')).toBe('Pasto');
    expect(tableLabel('sconosciuta')).toBe('Dato');
  });

  it('explains the server reasons', () => {
    expect(rejectionReason('unique:meal_slot_name_once')).toBe(
      'Esiste già un pasto con questo nome.',
    );
    expect(rejectionReason('unique:altro')).toBe('Sul server esiste già un dato uguale.');
    expect(rejectionReason('clock_ahead')).toMatch(/ora del dispositivo/);
    expect(rejectionReason('sconosciuto')).toBe('Modifica non accettata dal server.');
  });
});

describe('UNSENT_PROMPT', () => {
  it('offers retry, leave and cancel', () => {
    expect(UNSENT_PROMPT).toEqual({
      title: 'Modifiche non inviate',
      retry: 'Riprova',
      leave: 'Esci comunque',
      stay: 'Annulla',
    });
  });
});
