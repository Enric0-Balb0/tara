# Testo del consenso

Versione dell'informativa: 2026-12-27 (`CURRENT_POLICY_VERSION` in `apps/mobile/src/domain/consent.ts`).

## Quando compare

Dopo l'accesso, prima di qualsiasi altra schermata, se l'utente non ha un consenso valido: nessun consenso, consenso revocato o dato a una versione diversa dell'informativa (`needsConsent`). Finché manca, nessuna tab è raggiungibile: dalla schermata del consenso si può solo acconsentire, uscire, leggere l'informativa o aprire "Scarica o elimina i tuoi dati".

Con più righe vale quella attiva per la versione corrente, in qualunque ordine siano arrivate (`latestConsent`): su un telefono nuovo i consensi vecchi arrivano dal server dopo quello appena dato, e non devono prenderne il posto. La revoca segna tutte le righe attive che il telefono conosce e vale anche per quelle date prima su un altro telefono e non ancora arrivate: una riga con una revoca successiva non conta. L'altro telefono si ferma quando riceve la revoca, non prima. Il confronto usa le ore dei telefoni; `created_at` di un consenso nuovo non viene mai prima dell'ultima revoca nota, `granted_at` resta l'ora letta sul telefono.

Una revoca fatta su un telefono arriva agli altri al loro prossimo giro di sincronizzazione, e lì l'app torna da sola alla schermata del consenso. Vale anche quando la revoca ha chiuso tutte le righe: il server non manda più dati, ma insieme al rifiuto manda le righe del consenso. Al primo giro di un telefono nuovo i dati in attesa partono solo se il consenso vale ancora dopo aver ricevuto quelli del server; altrimenti restano in coda sul telefono finché non si acconsente di nuovo.

Limiti noti con più telefoni:

- Se su un telefono si è ridato il consenso e un altro, che non lo sa, revoca dopo, per il server quel consenso è ancora attivo: il primo telefono si ferma quando riceve la revoca, e le modifiche che invia in quello stesso giro vengono ancora salvate.
- Le revoche si confrontano con le ore dei telefoni. Se l'altro telefono ha l'orologio avanti, una revoca fatta davvero dopo può sembrare precedente a quella già registrata: il server la rifiuta e non arriva agli altri.

## Schermata "I tuoi dati"

I testi sono in `apps/mobile/src/domain/consentPage.ts`; un test controlla che siano tutti anche qui.

> Tara usa dati relativi alla tua salute, solo per il funzionamento dell’app.

Sotto, quattro punti chiusi: titolo e riga breve sono sempre in vista, le frasi intere si aprono sul posto con un tocco.

**Quali dati** · Diario, peso, integratori e dati personali

> Tara conserva il tuo diario, il peso, l’acqua, gli integratori, i tuoi obiettivi e i dati che scegli di fornire: sesso, età, altezza e allenamenti.

**A che cosa servono** · Solo al funzionamento dell’app

> Registrare pasti, acqua, integratori e peso, mostrare totali e andamenti, proporre i target. Ricordare gli integratori, solo se attivi i promemoria.
>
> Niente pubblicità, e i dati non vengono venduti.

**Dove stanno** · Sul dispositivo e su server nell’UE

> Sul dispositivo stanno in un database cifrato. Dopo il consenso, con la sincronizzazione, una copia va su server nell’Unione europea, a Francoforte: serve a ritrovarli su un altro dispositivo.
>
> I promemoria, se li attivi, sono affidati ad Android, fuori dal database cifrato.
>
> I fornitori sono elencati nell’informativa.

**Come cambiare idea** · Revoca ed eliminazione in ogni momento

> In Profilo → Privacy e consensi si revoca il consenso, si scaricano i dati e si elimina l’account.
>
> Copia ed eliminazione sono disponibili anche senza consenso, da questa pagina.

Link "Leggi l'informativa": apre l'informativa dentro Tara, una pagina con le 12 sezioni che si aprono (`leggi-informativa.tsx`; con il consenso la stessa pagina è in Profilo → Privacy e consensi, `informativa.tsx`). Il testo è una copia identica di `informativa.md` compresa nell'app (`src/domain/policyText.ts`): si legge senza rete ed è sempre la versione per cui si chiede il consenso, mentre un sito mostra l'ultima. Dopo una modifica al documento si lancia `npm run policy` in `apps/mobile`: un test fallisce se testo o versione non coincidono. Tornando indietro le caselle restano com'erano.

Due caselle, entrambe obbligatorie e mai già selezionate:

1. "Acconsento al trattamento dei miei dati di salute per usare Tara"
2. "Ho almeno 18 anni"

"Continua" è attivo solo con entrambe le caselle. "Rifiuto" gli sta accanto, con la stessa misura, e chiede conferma ("Il consenso è necessario per usare Tara") con tre pulsanti: "Annulla"; "Esci", che esce dall'account e lascia i dati sul telefono; "Esci e cancella i dati", che esce e cancella dal telefono tutti i dati dell'utente, consensi compresi. L'avviso dice che quelli non ancora sincronizzati si perdono e che gli altri restano nell'account finché non lo si elimina. Senza consenso il Profilo non è raggiungibile: la pulizia del telefono si offre qui.

"Scarica o elimina i tuoi dati", sotto i due pulsanti, apre la schermata descritta più avanti. C'è sempre, anche prima del primo consenso: l'account esiste già dal primo accesso.

### Se l'informativa è cambiata

Chi aveva accettato una versione precedente legge "L’informativa è cambiata. Per continuare serve di nuovo il consenso.", con la data dell'ultimo consenso, e poi "Che cosa è cambiato": tutte le modifiche arrivate dopo la versione accettata, anche di più versioni, dalla più recente. I quattro punti stanno in una riga che si apre, "Il resto in breve", con le stesse frasi intere. Le due caselle restano entrambe da spuntare, perché ogni riga del consenso registra anche i 18 anni.

| Versione | Che cosa è cambiato | Testo |
|---|---|---|
| 2026-12-27 | Promemoria degli integratori | Un uso in più dei dati, disattivato finché non lo attivi. |
| 2026-12-27 | Dove stanno i promemoria | Quelli dei prossimi 14 giorni sono affidati ad Android, fuori dal database cifrato di Tara. |
| 2026-12-27 | Chi può leggerli | Chi vede lo schermo, anche bloccato, e le app o gli orologi con accesso alle notifiche. I nomi degli integratori compaiono solo se li attivi. |
| 2026-12-25 | Integratori | Dati in più, solo se li inserisci: nome, marca, dose, periodo, nota, valori dell’etichetta e, giorno per giorno, se li hai presi. |
| 2026-12-22 | Nome | Può comparire in tutta l’app, non solo nel Profilo. Mai nell’immagine della giornata condivisa. |
| 2026-12-20 | Obiettivo e dati personali | Dati in più, solo se scegli di fornirli: obiettivo, sesso, età, altezza, allenamenti a settimana e nome. |
| 2026-12-20 | Target proposti | Un uso in più dei dati: il calcolo di calorie e macronutrienti, fatto sul dispositivo. |
| 2026-12-19 | Copia sul server | Dopo il consenso i dati si sincronizzano: una copia va su server nell’Unione europea, a Francoforte. |
| 2026-12-19 | Lettore di codici a barre | Le immagini restano sul dispositivo. La libreria di Google che le legge invia a Google metriche tecniche. |
| 2026-12-19 | Codice di accesso | Lo invia Brevo, che riceve l’indirizzo email e il codice. |

Una versione nuova dell'informativa aggiunge le sue righe in cima a `POLICY_CHANGES`: un test fallisce se mancano. Prima del 19/12/2026 c'è solo la versione iniziale, del 28/11/2026.

Dopo una revoca si vede la pagina normale, con "Consenso revocato il …". La forma si sceglie quando la schermata si apre: se intanto la sincronizzazione porta un consenso vecchio, la pagina non cambia mentre si legge.

## Dopo il consenso: obiettivo e misure

Al primo accesso, dopo il consenso, Tara chiede obiettivo, sesso, età, altezza, peso, allenamenti a settimana e pasti al giorno per proporre i target (RF-160). Il nome è facoltativo. Sono dati di salute coperti da questo stesso consenso, perché servono alla stessa finalità: far funzionare l'app. Non sono obbligatori: "Salta" apre l'app senza darli, e si registra solo la data in cui si è saltato. Dal 20/12/2026 sono nell'informativa, quindi il consenso si chiede di nuovo a tutti.

## Integratori

Dal 25/12/2026 l'informativa comprende gli integratori (RF-80, RF-81, RF-82): sono dati di salute con la stessa finalità, far funzionare l'app, quindi non c'è un consenso separato, ma la versione è nuova e il consenso si chiede una volta a tutti. Un telefono non aggiornato non conosce la versione nuova e continua a chiedere la sua: i telefoni della stessa persona vanno aggiornati insieme.

## Promemoria

Dal 27/12/2026 l'informativa comprende i promemoria degli integratori (RF-150, RF-157): una finalità in più, ricordare, e una parte dei dati che Android conserva fuori dal database cifrato e mostra sullo schermo. Non c'è un consenso separato, perché i promemoria sono spenti finché l'utente non li attiva e chiedono il permesso di Android; la versione però è nuova e il consenso si chiede una volta a tutti. Senza un consenso valido non si programma niente, e ciò che era programmato si cancella.

## Schermata "Scarica o elimina i tuoi dati"

Si raggiunge solo senza un consenso valido (`i-tuoi-dati.tsx`); con il consenso le stesse azioni sono in Profilo → Privacy e consensi. Non mostra il diario né altri dati di salute.

Testo:

> Il consenso non è necessario per scaricare i tuoi dati o eliminare l'account.
>
> I dati presenti su questo dispositivo restano qui; quelli sincronizzati restano sul server finché non elimini l'account.
>
> Il file scaricato contiene solo i dati di questo dispositivo. Subito dopo l'accesso possono mancare quelli presenti sul server: se elimini l'account, vanno persi.

Due azioni, le stesse di Privacy e consensi:

- "Scarica i miei dati" (RNF-09c): il file JSON con i dati che stanno su questo telefono, anche senza connessione. Non scarica niente dal server: su un telefono nuovo, senza consenso, la sincronizzazione non ha ancora portato i dati e il file può essere quasi vuoto. La schermata lo dice prima delle due azioni.
- "Elimina l'account" (RNF-09b): due conferme, poi cancella i dati sul server e sul telefono. Serve la connessione. Il server non chiede un consenso attivo per l'eliminazione.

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

Le righe sono append-only: la revoca valorizza `revoked_at`, un nuovo consenso crea una riga nuova. Se due telefoni revocano la stessa riga vale la revoca più recente: `revoked_at` può solo andare avanti, mai indietro o di nuovo vuoto, e l'ora della prima revoca non si conserva. Così resta la prova di chi ha acconsentito, a quale versione e quando (art. 7.1 GDPR). La prova sta sul telefono, nel database cifrato (il backup automatico di Android è disattivato con `allowBackup: false`), e sul server, dove resta finché esiste l'account: "Esci e cancella i dati" toglie solo la copia sul telefono. Senza un consenso attivo il server rifiuta gli altri dati (403) e accetta solo le righe del consenso, compresa la revoca; ai telefoni dell'utente manda solo quelle.

## Revoca

Profilo → Privacy e consensi → "Revoca il consenso", con una conferma che dice dove restano i dati e che cosa si può fare dopo. Dopo la revoca l'app torna alla schermata del consenso e la sincronizzazione si ferma (parte solo la revoca); i dati restano sul telefono e sul server. Da lì, senza dare di nuovo il consenso:

- "Scarica o elimina i tuoi dati" apre "Scarica i miei dati" ed "Elimina l'account", che cancella i dati sul server e sul telefono;
- "Rifiuto" → "Esci e cancella i dati" li cancella solo dal telefono.

## Finalità future

Le funzioni AI, l'uso delle foto delle etichette per le valutazioni e la diagnostica avranno ciascuna un consenso separato, con una finalità nuova in `purpose`, quando arriveranno.
