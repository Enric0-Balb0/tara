/**
 * Conferme delle azioni sulla privacy (RNF-09a, RNF-09b): testi e pulsanti in un posto solo,
 * così si provano senza schermate. Le schermate li mostrano con un Alert e collegano ogni
 * `action` alla sua funzione.
 */

export type PromptAction = 'cancel' | 'signOut' | 'signOutAndWipe' | 'revoke' | 'deleteAccount';

export interface PromptButton {
  text: string;
  style: 'cancel' | 'default' | 'destructive';
  action: PromptAction;
}

export interface Prompt {
  title: string;
  message: string;
  buttons: readonly PromptButton[];
}

const CANCEL: PromptButton = { text: 'Annulla', style: 'cancel', action: 'cancel' };

/**
 * "Rifiuto" nella schermata del consenso: si esce, tenendo o togliendo i dati dal telefono. Senza
 * consenso non si sincronizza: ciò che non era ancora partito esiste solo qui.
 */
export const REFUSE_PROMPT: Prompt = {
  title: 'Senza consenso non puoi usare Tara',
  message:
    'Puoi uscire e tenere i dati su questo telefono, oppure toglierli: quelli non ancora sincronizzati si perdono. Quelli già sincronizzati restano nel tuo account finché non lo elimini da «Scarica o elimina i tuoi dati».',
  buttons: [
    CANCEL,
    { text: 'Esci', style: 'default', action: 'signOut' },
    { text: 'Esci e cancella i dati', style: 'destructive', action: 'signOutAndWipe' },
  ],
};

/**
 * "Esci e cancella i dati da questo telefono" nel Profilo. Con la sincronizzazione i dati restano
 * sul server e tornano al prossimo accesso: l'avviso lo dice, così nessuno lo scambia per
 * l'eliminazione dell'account (successo a Enrico il 20/12/2026).
 */
export const WIPE_PROMPT: Prompt = {
  title: 'Esci e cancella i dati',
  message:
    'I tuoi dati spariscono da questo telefono, ma restano nel tuo account: li ritrovi quando rientri. Per cancellarli del tutto usa «Elimina l’account».',
  buttons: [CANCEL, { text: 'Esci e cancella', style: 'destructive', action: 'signOutAndWipe' }],
};

/**
 * "Revoca il consenso" in Privacy e consensi. La schermata successiva è quella del consenso:
 * da lì "Scarica o elimina i tuoi dati" apre l'export e l'eliminazione dell'account.
 */
export const REVOKE_PROMPT: Prompt = {
  title: 'Revocare il consenso?',
  message:
    'Senza consenso Tara si ferma finché non lo dai di nuovo. I tuoi dati restano su questo telefono e sul server: dalla schermata successiva puoi scaricarli o eliminare l’account.',
  buttons: [CANCEL, { text: 'Revoca', style: 'destructive', action: 'revoke' }],
};

/**
 * "Elimina l'account" (`PersonalDataActions`), prima conferma; la seconda chiede di scrivere
 * ELIMINA (`accountDeletion.ts`).
 */
export const DELETE_ACCOUNT_PROMPT: Prompt = {
  title: 'Eliminare l’account?',
  message:
    'Cancelliamo il tuo account e tutti i dati collegati, sul server e su questo telefono. Non si possono recuperare. Se vuoi tenerli, prima scarica i tuoi dati.',
  buttons: [CANCEL, { text: 'Continua', style: 'destructive', action: 'deleteAccount' }],
};
