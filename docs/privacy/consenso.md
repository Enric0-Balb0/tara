# Testo del consenso

Versione dell'informativa: 2026-12-19 (`CURRENT_POLICY_VERSION` in `apps/mobile/src/domain/consent.ts`).

## Quando compare

Dopo l'accesso, prima di qualsiasi altra schermata, se l'utente non ha un consenso valido: nessun consenso, consenso revocato o dato a una versione diversa dell'informativa (`needsConsent`). Finché manca, nessuna tab è raggiungibile.

## Schermata "I tuoi dati"

Testo:

> Tara tiene il tuo diario, il peso, l'acqua e i tuoi obiettivi.
>
> Sono dati sulla tua salute: li usiamo solo per far funzionare l'app.
>
> Stanno sul tuo telefono e, con la sincronizzazione, su server nell'Unione europea.

Link "Leggi l'informativa": apre `docs/privacy/informativa.md` sul repository GitHub (branch `main`), finché non c'è un URL stabile.

Due caselle, entrambe obbligatorie e mai già selezionate:

1. "Acconsento al trattamento dei miei dati di salute per usare Tara"
2. "Ho almeno 18 anni"

"Continua" è attivo solo con entrambe le caselle. "Rifiuto" chiede conferma ("Senza consenso non puoi usare Tara") con tre pulsanti: "Annulla"; "Esci", che esce dall'account e lascia i dati sul telefono; "Esci e cancella i dati", che esce e cancella dal telefono tutti i dati dell'utente, consensi compresi. Senza consenso il Profilo non è raggiungibile: la pulizia del telefono si offre qui.

## Cosa si registra

Una riga di `consent_record` sul telefono (migrazioni 15 e 16), sincronizzata con il server:

| Campo | Valore |
|---|---|
| `id` | UUIDv7 creato sul telefono |
| `user_id` | L'utente che ha acconsentito |
| `purpose` | `health_data` |
| `policy_version` | La versione dell'informativa accettata |
| `app_version` | La versione dell’app che ha registrato il consenso (NULL nei consensi dati prima della migrazione 16) |
| `age_confirmed` | 1: l'utente ha dichiarato di avere almeno 18 anni. Il vincolo `consent_health_needs_age` rifiuta un consenso ai dati di salute senza questa dichiarazione |
| `granted_at` | Data e ora del consenso |
| `revoked_at` | Data e ora della revoca, NULL finché vale |
| `created_at`, `updated_at`, `deleted_at` | Come le altre tabelle sincronizzate |

Le righe sono append-only: la revoca valorizza `revoked_at`, un nuovo consenso crea una riga nuova. Così resta la prova di chi ha acconsentito, a quale versione e quando (art. 7.1 GDPR). La prova sta sul telefono, nel database cifrato (il backup automatico di Android è disattivato con `allowBackup: false`), e sul server, dove resta finché esiste l'account: "Esci e cancella i dati" toglie solo la copia sul telefono. Senza un consenso attivo il server rifiuta gli altri dati (403) e accetta solo le righe del consenso, compresa la revoca.

## Revoca

Profilo → Privacy e consensi → "Revoca il consenso", con una conferma. Dopo la revoca l'app torna alla schermata del consenso e la sincronizzazione si ferma; i dati restano sul telefono e sul server. Per il telefono, da lì "Rifiuto" → "Esci e cancella i dati" li cancella. Nella stessa schermata c'è "Elimina l'account", che cancella i dati sul server e sul telefono, e "Scarica i miei dati" (RNF-09c).

## Finalità future

Le funzioni AI, l'uso delle foto delle etichette per le valutazioni e la diagnostica avranno ciascuna un consenso separato, con una finalità nuova in `purpose`, quando arriveranno.
