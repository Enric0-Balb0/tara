import { describe, expect, it } from 'vitest';

import { DELETE_ACCOUNT_PROMPT, REFUSE_PROMPT, REVOKE_PROMPT, WIPE_PROMPT } from './privacyPrompts';

describe('rifiuto del consenso', () => {
  it('offre di uscire tenendo i dati o cancellandoli, oltre ad annullare', () => {
    expect(REFUSE_PROMPT.buttons.map(({ text, action }) => [text, action])).toEqual([
      ['Annulla', 'cancel'],
      ['Esci', 'signOut'],
      ['Esci e cancella i dati', 'signOutAndWipe'],
    ]);
    // Solo il telefono: i dati sincronizzati restano, e senza consenso il resto si perde.
    expect(REFUSE_PROMPT.message).toMatch(/non ancora sincronizzati vanno persi/);
    expect(REFUSE_PROMPT.message).toMatch(/restano nel tuo account finché non lo elimini/);
    expect(REFUSE_PROMPT.message).not.toMatch(/per sempre/);
    // Android mostra al massimo tre pulsanti in un Alert.
    expect(REFUSE_PROMPT.buttons).toHaveLength(3);
  });
});

describe('Esci e cancella dal Profilo', () => {
  it('dice che i dati restano nell’account e come eliminarli davvero', () => {
    expect(WIPE_PROMPT.message).toBe(
      'I tuoi dati vengono cancellati dal dispositivo, ma restano nel tuo account e tornano disponibili al prossimo accesso. Per eliminarli definitivamente usa «Elimina l’account».',
    );
    expect(WIPE_PROMPT.buttons.map(({ text, action }) => [text, action])).toEqual([
      ['Annulla', 'cancel'],
      ['Esci e cancella', 'signOutAndWipe'],
    ]);
  });
});

describe('revoca del consenso', () => {
  it('dice dove restano i dati e che dopo si possono scaricare o si può eliminare l’account', () => {
    expect(REVOKE_PROMPT.message).toBe(
      'Senza consenso non puoi usare Tara finché non lo fornisci di nuovo. I tuoi dati restano sul dispositivo e sul server: dalla schermata successiva puoi scaricarli o eliminare l’account.',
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
