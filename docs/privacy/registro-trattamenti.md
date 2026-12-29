# Registro delle attività di trattamento

Ultima revisione: 20/12/2026 (T2: obiettivo e misure); 19/12/2026 (misure comuni, T2, T3, T5 e T6); il resto è del 02/12/2026

> Bozza tecnica, non un parere legale. Va riletta da un professionista prima di aprire Tara ad altre persone.

Registro tenuto ai sensi dell'art. 30, paragrafo 1, GDPR. L'esenzione del paragrafo 5 non vale per Tara, perché tratta dati dell'art. 9. Finché l'unico utente è lo sviluppatore, che tratta i propri dati, probabilmente vale l'esenzione domestica (art. 2, paragrafo 2, lettera c): il registro si tiene comunque, per essere pronti alla F5.

## Titolare

| Campo | Valore |
| --- | --- |
| Titolare | [TITOLARE: nome e contatto da completare prima della F5, uguali all'informativa] |
| Rappresentante (art. 27) | Non serve: il titolare è in Italia |
| Responsabile della protezione dei dati (art. 37) | Non serve: nessun trattamento su larga scala |
| Contitolari | Nessuno |

## Misure di sicurezza comuni (art. 32)

Valgono per tutti i trattamenti, salvo dove indicato.

- **In transito:** HTTPS tra app, API e Supabase. Tra API e database `sslmode=verify-full`, con il certificato CA di Supabase (dall'08/12/2026).
- **Sul server:** sicurezza per riga attiva su ogni tabella, imposta da un test, con policy per utente; Data API di Supabase spenta, quindi l'app parla solo con l'API; token verificati con la chiave pubblica di Supabase (JWKS), senza segreti condivisi.
- **Isolamento tra utenti:** doppio. Nell'applicazione (`WHERE user_id = …`) e nel database: l'API usa il ruolo `tara_api`, che non possiede le tabelle, e le policy gli mostrano solo le righe dell'utente della richiesta. Lo verificano i test tra utenti diversi (`tests/test_rls.py`).
- **Sul telefono:** dati filtrati per utente; "Esci e cancella i dati dal dispositivo" e "Elimina l'account" tolgono davvero le righe dell'utente. Database cifrato con SQLCipher (chiave casuale da 256 bit in SecureStore, Android Keystore o iOS Keychain; migrazione dal database in chiaro con verifica prima dello scambio; se la migrazione non riesce il database resta in chiaro per quell'avvio, si riprova a ogni avvio e lo stato è visibile in Profilo > Privacy e consensi); sessione cifrata con AES-256-GCM (chiave in SecureStore); `allowBackup: false`; i file temporanei con dati personali (export, immagine della giornata) stanno in una sola cartella della cache, svuotata a ogni uscita e, per l'export, anche all'inizio dell'export seguente; la pulizia di "Esci e cancella" toglie anche i database messi da parte dalla cifratura (RNF-15). Verificato sull'emulatore il 13/12/2026 (file illeggibile fuori dall'app, migrazione riuscita); da ripetere sul telefono vero.
- **Log:** nessun dato personale (RNF-16). Una riga per richiesta con metodo, template della rotta, stato, durata e un id generato dal server; access log di uvicorn spento; parametri SQL nascosti negli errori.
- **Segreti:** solo nei segreti di GitHub e nelle variabili di Render; gitleaks su ogni commit e sulla storia completa. La chiave segreta di Supabase per la cancellazione sta solo su Render.
- **Accesso amministrativo:** regole in `docs/processo.md`, sezione "Accesso ai dati personali"; registro in `registro-accessi.md`.

## Trattamenti attivi

### T1. Account e accesso

| Campo | Contenuto |
| --- | --- |
| Finalità | Creare e gestire l'account; accedere con un codice via email |
| Base giuridica | Esecuzione del servizio richiesto (art. 6, paragrafo 1, lettera b) |
| Interessati | Utenti di Tara |
| Dati | Email; identificativo pseudonimo dell'utente (`user_id`, il `sub` di Supabase); data del primo accesso (`app_user`); token di sessione sul telefono; IP e orari nel registro di Supabase Auth |
| Destinatari | Supabase (Auth); il fornitore delle email (vedi T6) |
| Trasferimenti extra-UE | Dati in UE; accessi di assistenza di Supabase dagli Stati Uniti con le SCC del DPA (vedi `fornitori.md`) |
| Conservazione | Fino all'eliminazione dell'account. Registro di Supabase Auth secondo il piano di Supabase (da verificare) |
| Misure specifiche | Iscrizioni chiuse: gli account li crea lo sviluppatore. Nessuna password |

### T2. Diario e dati di salute

| Campo | Contenuto |
| --- | --- |
| Finalità | Registrare alimenti, quantità, peso, acqua, integratori, target, piano, ricette e pasti salvati; mostrare totali, andamenti e progressi; proporre i target di partenza da obiettivo e misure (RF-160); ricordare gli integratori agli orari scelti, se l'utente attiva i promemoria (RF-150) |
| Base giuridica | Consenso esplicito ai dati di salute (art. 9, paragrafo 2, lettera a) e art. 6, paragrafo 1, lettera b |
| Interessati | Utenti di Tara, maggiorenni per autodichiarazione |
| Dati | Dati relativi alla salute (art. 9): diario con alimenti, quantità, date e pasti; peso e proteine per chilo; acqua; integratori, con dose, momenti, durata, nota, valori dell'etichetta e assunzioni giorno per giorno (RF-80, RF-81, RF-82); obiettivo, sesso per il calcolo, anno di nascita, altezza e allenamenti a settimana, con il nome se l'utente lo scrive (RF-160, una riga di `user_setting` con chiave `profile`); tipi di giornata, target e piano; ricette, pasti salvati, alimenti personali, preferiti e impostazioni, trattati con le stesse misure perché possono rivelare salute o convinzioni |
| Destinatari | Supabase (database, copia sincronizzata dopo il consenso) e Render (in transito). Niente backup Android (`allowBackup: false`, RNF-15; una copia fatta da una versione precedente può restare nel backup Google dell'utente). Il codice a barre degli alimenti personali resta solo sul telefono. Con i promemoria attivi Android conserva e mostra le notifiche dei prossimi 14 giorni: momento e numero di integratori, i nomi solo se scelti, mai le dosi; nessun invio a server |
| Trasferimenti extra-UE | Come T1; per una vecchia copia nel backup Google dell'utente, secondo Google (da verificare) |
| Conservazione | Sul telefono fino a "Esci e cancella i dati dal dispositivo" o all'eliminazione dell'account; sul server fino all'eliminazione dell'account, anche dopo una revoca. Le righe eliminate restano come `deleted_at` e il server le toglie 30 giorni dopo averle ricevute, alla prima sincronizzazione utile (`sync_purge.py`): per un utente inattivo restano finché non c'è una pulizia periodica (prevista con il backup). Le righe di `user_setting` non scadono |
| Misure specifiche | Nessuna scrittura nel diario senza conferma dell'utente; le domande su obiettivo e misure si possono saltare, si tiene l'anno di nascita e non la data, il calcolo dei target si fa sul telefono e vale solo se confermato; il nome non va nei log né nell'immagine condivisa; database cifrato con SQLCipher e sessione con AES-256-GCM, chiavi in SecureStore (RNF-15); backup Android spento; cartella dei file condivisi svuotata e notifiche dei promemoria tolte a ogni uscita; niente promemoria senza un consenso valido; export in JSON (`tara-export`, versione 1) da Profilo > Privacy e consensi > Scarica i miei dati (RNF-09c), con il file temporaneo nella cache dell'app fino al prossimo export o all'uscita. Limiti noti in `dpia.md` |

### T3. Prova del consenso

| Campo | Contenuto |
| --- | --- |
| Finalità | Dimostrare chi ha acconsentito, a quale versione dell'informativa, quando e con quale versione dell'app (art. 7, paragrafo 1); applicare la revoca |
| Base giuridica | Obbligo di dimostrare il consenso (art. 7, paragrafo 1, con l'art. 6, paragrafo 1, lettera c). Da verificare con un professionista |
| Interessati | Utenti di Tara |
| Dati | `consent_record`: finalità (`health_data`), versione dell'informativa, dichiarazione di avere almeno 18 anni, data del consenso e della revoca, versione dell'app |
| Destinatari | Supabase (database) e Render (in transito), con la sincronizzazione |
| Trasferimenti extra-UE | Come T1; per una vecchia copia nel backup Google dell'utente, come T2 |
| Conservazione | Sul telefono fino a "Esci e cancella i dati dal dispositivo" o all'eliminazione dell'account; sul server finché esiste l'account |
| Misure specifiche | Righe append-only: la revoca valorizza `revoked_at`, un nuovo consenso crea una riga nuova |

### T4. Eliminazione dell'account e traccia delle eliminazioni

| Campo | Contenuto |
| --- | --- |
| Finalità | Eseguire la cancellazione (art. 17); riapplicarla se si ripristina un backup precedente; far rifiutare dagli endpoint che leggono o scrivono dati personali (oggi `/v1/me`) i token emessi prima dell'eliminazione, che restano validi fino alla scadenza |
| Base giuridica | Adempimento dell'obbligo di cancellazione (art. 17 con l'art. 6, paragrafo 1, lettera c) e legittimo interesse a non far rinascere un account cancellato (art. 6, paragrafo 1, lettera f). Da verificare con un professionista |
| Interessati | Utenti che hanno eliminato l'account |
| Dati | `account_deletion`: identificativo pseudonimo e data dell'eliminazione. Nessuna email, nessun dato di salute |
| Destinatari | Supabase (database; Admin API per togliere l'utente da Supabase Auth) |
| Trasferimenti extra-UE | Come T1 |
| Conservazione | Senza scadenza, finché può esistere un backup da cui l'account rinascerebbe e un token vecchio da rifiutare. Da rivedere quando i backup avranno una conservazione definita |
| Misure specifiche | `DELETE /v1/me` cancella in una transazione la riga di `app_user`, con a cascata i dati personali sul server, e scrive la traccia; poi cancella l'utente da Supabase Auth. Se l'ultimo passo fallisce la chiamata si ripete e arriva in fondo. Il telefono si pulisce solo dopo la conferma del server |

### T5. Ricerca di un prodotto per codice a barre

| Campo | Contenuto |
| --- | --- |
| Finalità | Trovare i valori nutrizionali e la categoria di un prodotto confezionato (RF-10, RF-05), anche in automatico per la categoria dei prodotti già salvati |
| Base giuridica | Art. 6, paragrafo 1, lettera b. Il codice a barre, legato all'utente che lo cerca, può rivelare abitudini alimentari: si tratta come T2 |
| Interessati | Utenti di Tara |
| Dati | Codice a barre nella richiesta all'API, insieme al token dell'utente |
| Destinatari | Open Food Facts riceve solo il codice a barre, dal server di Tara, con lo User-Agent del progetto: nessun token, email, `user_id` o IP dell'utente |
| Trasferimenti extra-UE | Nessuno |
| Conservazione | Cache in memoria per codice a barre, senza utente: 24 ore se il prodotto esiste, un'ora se non esiste. Non entra nei log di Tara; se i log del bordo di Render registrano il percorso, e per quanto tempo: da verificare |
| Misure specifiche | Il telefono non chiama mai Open Food Facts direttamente. Il codice si legge sul telefono con Google ML Kit: immagini e codici non escono, ma la libreria manda a Google metriche tecniche con un identificativo dell'installazione (vedi `fornitori.md`). Il codice si può anche scrivere a mano |

### T6. Invio del codice di accesso via email

| Campo | Contenuto |
| --- | --- |
| Finalità | Mandare il codice monouso per accedere |
| Base giuridica | Art. 6, paragrafo 1, lettera b |
| Interessati | Utenti di Tara |
| Dati | Email e codice |
| Destinatari | Brevo dal 19/12/2026 (prima il servizio email predefinito di Supabase), con tracciamento anonimo di aperture e clic e nessun contatto salvato |
| Trasferimenti extra-UE | Server nell'UE secondo Brevo; il DPA ammette eccezioni, da verificare (vedi `fornitori.md`) |
| Conservazione | Log di invio per 1 mese; anteprime delle email non salvate |
| Misure specifiche | Nessuna email di marketing |

### T7. Sicurezza e log tecnici

| Campo | Contenuto |
| --- | --- |
| Finalità | Proteggere il servizio, trovare e correggere i malfunzionamenti |
| Base giuridica | Legittimo interesse (art. 6, paragrafo 1, lettera f), limitato ai dati tecnici |
| Interessati | Utenti di Tara e chiunque chiami l'API |
| Dati | Log di Tara: metodo, template della rotta, stato, durata, id della richiesta generato dal server. Log dei fornitori: IP e orari (Render, Supabase) |
| Destinatari | Render, Supabase |
| Trasferimenti extra-UE | Come T1 e `fornitori.md` |
| Conservazione | Secondo i fornitori: durata dei log di Render Free e di Supabase da verificare |
| Misure specifiche | Un test verifica che una richiesta con codice a barre, query o token non lasci nei log né codice, né IP, né header `Authorization` |

### T8. Richieste degli interessati

| Campo | Contenuto |
| --- | --- |
| Finalità | Rispondere alle richieste di accesso, rettifica, cancellazione, limitazione, portabilità e opposizione (artt. 15-22) |
| Base giuridica | Art. 6, paragrafo 1, lettera c |
| Interessati | Chi scrive al titolare |
| Dati | Email e contenuto della richiesta |
| Destinatari | Nessuno |
| Trasferimenti extra-UE | Dipende dalla casella email del titolare (da verificare) |
| Conservazione | Il tempo di rispondere (entro un mese, art. 12, paragrafo 3) più un anno, come prova della risposta. Proposta da confermare |
| Misure specifiche | Quasi tutto si fa nell'app: rettifica, revoca, eliminazione dell'account ed export dei dati del telefono (Profilo > Privacy e consensi > Scarica i miei dati, file JSON condiviso dal foglio di sistema, che resta nella cache dell'app fino al prossimo export o all'uscita) |

## Trattamenti previsti, non attivi

Entrano nel registro con la loro riga quando partono.

| Trattamento | Quando | Note |
| --- | --- | --- |
| Backup del database | Dopo K1 e K2 | Cifrati prima di lasciare la macchina, destinazione UE, al massimo 30 giorni, mai come artefatto di GitHub; dopo un ripristino si riapplica `account_deletion` |
| Funzioni AI (etichette, voce, foto dei pasti) | F3 e F4 | Consenso separato, DPIA definitiva, fornitore a pagamento con DPA e senza addestramento sui dati, foto senza EXIF, nessun identificativo nel payload |
| Foto delle etichette nel set di valutazione | Con RF-13 | Solo dati dello sviluppatore o consenso separato `eval_dataset` |
| Crash reporting | Da decidere | Spento per default, consenso `diagnostics`, nessun dato di salute negli eventi |
| Foto progressi | F2 | Solo sul telefono, cifrate, mai inviate all'AI (RNF-12) |
