import { describe, expect, it } from 'vitest';

import { DELETE_ACCOUNT_PROMPT, REFUSE_PROMPT, REVOKE_PROMPT, WIPE_PROMPT } from './privacyPrompts';

describe('rifiuto del consenso', () => {
  it('offre di uscire tenendo i dati o cancellandoli, oltre ad annullare', () => {
    expect(REFUSE_PROMPT.buttons.map(({ text, action }) => [text, action])).toEqual([
      ['Annulla', 'cancel'],
      ['Esci', 'signOut'],
      ['Esci e cancella i dati', 'signOutAndWipe'],
    ]);
    // Android mostra al massimo tre pulsanti in un Alert.
    expect(REFUSE_PROMPT.buttons).toHaveLength(3);
  });
});

describe('Esci e cancella dal Profilo', () => {
  it('dice che oggi si perde tutto, senza promettere una sincronizzazione che non c’è', () => {
    expect(WIPE_PROMPT.message).toBe(
      'Tutti i tuoi dati di Tara su questo telefono verranno cancellati per sempre: diario, peso, acqua, ricette e impostazioni. Non si possono recuperare.',
    );
    expect(WIPE_PROMPT.message).not.toMatch(/sincronizz/i);
    expect(WIPE_PROMPT.buttons.map(({ text, action }) => [text, action])).toEqual([
      ['Annulla', 'cancel'],
      ['Esci e cancella', 'signOutAndWipe'],
    ]);
  });
});

describe('revoca del consenso', () => {
  it('dice dove restano i dati e che dopo si possono scaricare o si può eliminare l’account', () => {
    expect(REVOKE_PROMPT.message).toBe(
      'Senza consenso Tara si ferma finché non lo dai di nuovo. I tuoi dati restano su questo telefono e sul server: dalla schermata successiva puoi scaricarli o eliminare l’account.',
    );
    expect(REVOKE_PROMPT.buttons.map(({ text, action }) => [text, action])).toEqual([
      ['Annulla', 'cancel'],
      ['Revoca', 'revoke'],
    ]);
  });
});

describe('eliminazione dell’account', () => {
  it('la prima conferma avverte che è definitiva e porta alla seconda', () => {
    expect(DELETE_ACCOUNT_PROMPT.message).toMatch(/non si possono recuperare/i);
    expect(DELETE_ACCOUNT_PROMPT.buttons.map(({ text, action }) => [text, action])).toEqual([
      ['Annulla', 'cancel'],
      ['Continua', 'deleteAccount'],
    ]);
  });
});
