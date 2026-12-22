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
  title: 'Il consenso è necessario per usare Tara',
  message:
    'Puoi uscire e mantenere i dati sul dispositivo, oppure uscire e cancellarli: in questo caso quelli non ancora sincronizzati vanno persi. Quelli già sincronizzati restano nel tuo account finché non lo elimini da «Scarica o elimina i tuoi dati».',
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
  title: 'Uscire e cancellare i dati?',
  message:
    'I tuoi dati vengono cancellati dal dispositivo, ma restano nel tuo account e tornano disponibili al prossimo accesso. Per eliminarli definitivamente usa «Elimina l’account».',
  buttons: [CANCEL, { text: 'Esci e cancella', style: 'destructive', action: 'signOutAndWipe' }],
};

/**
 * "Revoca il consenso" in Privacy e consensi. La schermata successiva è quella del consenso:
 * da lì "Scarica o elimina i tuoi dati" apre l'export e l'eliminazione dell'account.
 */
export const REVOKE_PROMPT: Prompt = {
  title: 'Revocare il consenso?',
  message:
    'Senza consenso non puoi usare Tara finché non lo fornisci di nuovo. I tuoi dati restano sul dispositivo e sul server: dalla schermata successiva puoi scaricarli o eliminare l’account.',
  buttons: [CANCEL, { text: 'Revoca', style: 'destructive', action: 'revoke' }],
};

/**
 * "Elimina l'account" (`PersonalDataActions`), prima conferma; la seconda chiede di scrivere
 * ELIMINA (`accountDeletion.ts`).
 */
export const DELETE_ACCOUNT_PROMPT: Prompt = {
  title: 'Eliminare l’account?',
  message:
    'Il tuo account e tutti i dati collegati vengono eliminati dal server e dal dispositivo e non si possono recuperare. Per conservarne una copia, scarica prima i tuoi dati.',
  buttons: [CANCEL, { text: 'Continua', style: 'destructive', action: 'deleteAccount' }],
};
