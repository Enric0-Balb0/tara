# Valutazione d'impatto sulla protezione dei dati (DPIA): bozza

Ultima revisione: 22/12/2026 (dove compare il nome, RF-161); 20/12/2026 (obiettivo e misure, RF-160) · Stato: **bozza**

> Bozza tecnica, non un parere legale. Va completata e riletta da un professionista prima della F5, e rifatta prima delle funzioni AI.

## 0. Serve una DPIA?

| Fase | Obbligo | Perché |
| --- | --- | --- |
| Oggi, solo lo sviluppatore | No | Probabile esenzione domestica (art. 2, paragrafo 2, lettera c) |
| F5, cerchia di amici, senza AI | **Fortemente raccomandata** | Due criteri delle linee guida WP248, recepite dal Garante (provvedimento n. 467 dell'11/10/2018): dati di natura molto personale (salute) e valutazione o previsione (target proposti dalle misure RF-160, TDEE adattivo RF-71, suggerimenti di target RF-56, avvisi sui micronutrienti RF-95). Due criteri indicano di norma un rischio elevato |
| F3 e F4 con funzioni AI offerte ad altri | **Obbligatoria** | Elenco del Garante (Allegato 1 al provvedimento n. 467), punto 7: tecnologie innovative, tra cui i sistemi di intelligenza artificiale e gli assistenti vocali, insieme ad almeno un altro criterio WP248 (qui i dati di salute) |

La piccola scala non esenta. Questa bozza copre la F5 senza AI; la sezione 6 elenca cosa aggiungere per l'AI.

## 1. Descrizione del trattamento (art. 35, paragrafo 7, lettera a)

**Che cosa fa Tara.** App Android, interamente in italiano, per tenere il diario alimentare di chi fa bodybuilding: alimenti pesati in grammi, peso, acqua, target di calorie e macronutrienti per tipo di giornata, ricette e pasti salvati. I valori nutrizionali vengono da fonti tabellari (CIQUAL, Open Food Facts, etichette), mai inventati.

**Interessati.** Lo sviluppatore e, dalla F5, una cerchia ristretta di amici maggiorenni, con account creati a mano. Nessuna iscrizione libera.

**Dati.** Vedi `registro-trattamenti.md`. In breve: dati di salute (diario, peso, acqua, integratori e assunzioni, obiettivo, sesso per il calcolo, anno di nascita, altezza, allenamenti a settimana, target, piano, ricette e pasti), nome facoltativo, email, identificativo pseudonimo, prova del consenso, traccia degli account eliminati, dati tecnici.

**Flusso oggi.**

1. Accesso con un codice via email (Supabase Auth).
2. Consenso esplicito ai dati di salute e dichiarazione di avere almeno 18 anni, prima di qualsiasi altra schermata.
3. Al primo accesso tre schermate, che si possono saltare, chiedono obiettivo e misure e propongono calorie e macronutrienti (RF-160). Il calcolo si fa sul telefono con una formula pubblica; senza la conferma dell'utente non cambia niente.
4. Tutti i dati di salute si scrivono nel database SQLite del telefono, cifrato con SQLCipher (chiave in SecureStore; se la cifratura di un database in chiaro non riesce, resta in chiaro per quell'avvio e si riprova al successivo, con lo stato visibile in Privacy e consensi); la sessione è cifrata con AES-256-GCM. `allowBackup` è `false`: il backup automatico di Android non li copia (RNF-15).
5. Con un consenso valido una copia dei dati di salute va nel database di Supabase a Francoforte, attraverso l'API su Render (sincronizzazione, su `main` dal 19/12/2026). Senza consenso il server accetta solo le righe del consenso. Il codice a barre degli alimenti personali resta sul telefono.
6. Il server vede anche l'identificativo dell'account, le ricerche per codice a barre, comprese quelle automatiche che aggiornano la categoria dei prodotti già salvati (al massimo 40 al giorno per telefono; inoltrate a Open Food Facts senza dati dell'utente) e la richiesta di eliminazione.
7. Lo scanner usa Google ML Kit sul telefono: le immagini non escono, ma la libreria manda a Google metriche tecniche con un identificativo dell'installazione (`fornitori.md`).
8. Se l'utente attiva i promemoria (RF-150), Tara affida ad Android le notifiche dei prossimi 14 giorni. Il testo sta in un file dell'app non cifrato e può comparire a schermo bloccato: momento e numero di integratori, i nomi solo se scelti, mai le dosi. Nessun server le invia.

Questa revisione arriva dopo il rilascio della sincronizzazione, non prima come previsto. Finora l'unico utente è lo sviluppatore.

**Strumenti:** Expo e React Native sul telefono; FastAPI su Render (Francoforte); Postgres e Supabase Auth su Supabase (`eu-central-1`). Fornitori in `fornitori.md`.

## 2. Necessità e proporzionalità (art. 35, paragrafo 7, lettera b)

- **Finalità determinata:** tenere il proprio diario e vedere i progressi. Nessuna pubblicità, profilazione commerciale, vendita o decisione automatica con effetti giuridici.
- **Base giuridica:** consenso esplicito (art. 9, paragrafo 2, lettera a) per i dati di salute; esecuzione del servizio (art. 6, paragrafo 1, lettera b) per l'account.
- **Minimizzazione:**
  - local-first: l'app funziona dal telefono e invia al server solo le righe personali cambiate, dopo il consenso; senza backup Android dei dati di Tara (R3);
  - `app_user` contiene solo id e data del primo accesso; l'email sta solo in Supabase Auth;
  - Open Food Facts riceve solo il codice a barre;
  - log senza dati personali né IP (RNF-16);
  - obiettivo e misure (RF-160): solo ciò che entra nella formula, chiesto una volta e saltabile; anno di nascita, non la data; il nome è facoltativo e compare solo nell'app, mai nell'immagine della giornata che si condivide. Sesso e anno di nascita serviranno anche ai LARN (RF-94, F3).
- **Conservazione:** fino a "Esci e cancella i dati dal dispositivo" o all'eliminazione dell'account. Sul server fino all'eliminazione dell'account, anche dopo una revoca. Righe eliminate: 30 giorni dall'arrivo sul server, tolte alla prima sincronizzazione utile; la pulizia periodica per gli utenti inattivi arriva con il backup. Backup: non ancora attivi, al massimo 30 giorni (previsto). Traccia delle eliminazioni senza scadenza, solo id e data.
- **Diritti:** revoca del consenso e eliminazione dell'account dall'app; rettifica direttamente nell'app; export in JSON con "Scarica i miei dati" in Profilo > Privacy e consensi (RNF-09c). Le altre richieste via email al titolare.
- **Fornitori:** responsabili con DPA e regione UE; nessun fornitore AI per i dati degli utenti.
- **Età:** solo maggiorenni, per autodichiarazione, per i rischi dei contenuti su dieta e peso per i minori.

## 3. Rischi per i diritti e le libertà (art. 35, paragrafo 7, lettera c)

Probabilità e gravità: bassa, media, alta. "Residuo" è il rischio dopo le misure già in essere; le misure previste lo abbassano ancora.

| # | Rischio | Origine | Probabilità | Gravità | Misure in essere | Misure previste | Residuo |
| --- | --- | --- | --- | --- | --- | --- | --- |
| R1 | Un utente vede i dati di un altro | Bug nel filtro per utente, sul server o sul telefono | Bassa | Alta | Filtro per `user_id` in ogni query; ruolo `tara_api` senza proprietà delle tabelle, con policy RLS per utente e test tra utenti diversi; Data API spenta; "Esci e cancella" toglie solo le righe dell'utente uscito | — | Basso |
| R2 | Furto o perdita del telefono, copia del database | Database e sessione in chiaro sul telefono | Media | Alta | Cifratura di piattaforma di Android; database cifrato con SQLCipher, sessione con AES-256-GCM, chiavi in SecureStore (RNF-15, verificato sull'emulatore il 13/12/2026) | Ripetere la verifica sul telefono vero | Basso dopo la verifica; vedi i limiti residui in sezione 4 |
| R3 | Dati nel backup Google dell'utente, ripristinabili altrove | `allowBackup` attivo per default | Media | Media | `allowBackup: false` (RNF-15); dichiarato nell'informativa | Una copia fatta da una versione precedente può restare nel backup Google dell'utente; il trasferimento diretto da telefono a telefono di Android 12+ non è bloccato da `allowBackup: false` (vedi i limiti residui in sezione 4) | Basso |
| R4 | Accesso abusivo al database di produzione | Credenziali trapelate, man-in-the-middle tra Render e Supabase | Bassa | Alta | Segreti solo su GitHub e Render; gitleaks; rotazione con `db_role`; TLS con `sslmode=verify-full` e il CA di Supabase | — | Basso |
| R5 | Dati di salute nei log o nei dati di un fornitore | Log con IP e percorsi, errori con parametri SQL | Bassa | Media | Log solo con template della rotta, stato, durata, id; access log spento; parametri SQL nascosti | — | Basso |
| R6 | Dati di terzi inviati al fornitore di un assistente AI | Query su produzione dal server MCP di Supabase | Media senza regole | Alta | Regola in `docs/processo.md` e registro degli accessi | MCP in sola lettura o su un progetto di sviluppo | Basso |
| R7 | Cancellazione incompleta o account che rinasce | Errore a metà cancellazione; ripristino di un backup | Bassa | Media | Transazione con cascata; Admin API idempotente; `account_deletion` fa rifiutare i token vecchi (410) dagli endpoint che leggono o scrivono dati personali; scadenza delle righe eliminate a 30 giorni | Riapplicare `account_deletion` dopo ogni ripristino; pulizia periodica per gli utenti inattivi | Basso |
| R8 | Consenso non valido o non dimostrabile | Caselle preselezionate, prova persa | Bassa | Media | Caselle obbligatorie e vuote; `consent_record` con versione dell'informativa e dell'app, anche sul server finché esiste l'account; a ogni versione nuova dell'informativa l'app chiede di nuovo il consenso (dal 19/12/2026 vale quella con la sincronizzazione) | — | Basso |
| R9 | Uso dell'app da parte di minori o di persone con disturbi alimentari | Contenuti su dieta, peso, peak week | Bassa (cerchia ristretta) | Alta | Autodichiarazione 18+. Target proposti (RF-160): età dai 18 anni, in Cut mai sotto il metabolismo basale né sotto 1200 kcal (donna) o 1500 (uomo), salvo un mantenimento già più basso, nessun deficit con un BMI sotto 18,5, detto con una frase neutra; "Una stima, non una prescrizione" e rimando a un medico in gravidanza, in allattamento o con una malattia | Avvisi e rimando a un professionista per RF-141 e RF-95, testi neutri (`qualificazione-mdr.md`) | Medio, da rivalutare per gli store |
| R10 | Indisponibilità o perdita dei dati | Telefono perso con modifiche non inviate; nessun backup del server | Media | Media | Sincronizzazione con ripristino su un telefono nuovo; export | Backup cifrati | Medio |
| R11 | Dati dello sviluppatore leggibili da chiunque, o dati di altri finiti nel repository o nei log della CI | Repository e log di GitHub Actions pubblici | Alta per i dati dello sviluppatore, già pubblici; bassa per quelli di altri | Bassa | Nel repository solo dati dello sviluppatore, per sua scelta: nome ed email nei commit, gli alimenti rivisti in `revisioni.csv`, qualche passaggio nella storia di git; mai dati di altri nel repository, nelle issue, nei log o negli artefatti (`fornitori.md`); la CI prova con dati inventati su database temporanei; gitleaks a ogni commit e in CI; log dell'API senza dati personali (R5) | Scansione dei segreti e blocco dei push di GitHub; prima della F5 ricontrollare test, issue e log | Basso |
| R12 | Metriche tecniche inviate a Google dallo scanner (ML Kit) | Libreria dello scanner, con identificativo dell'installazione | Alta | Bassa | Immagini e codici elaborati sul telefono; codice scrivibile a mano; dichiarato nell'informativa | Prima della F5: verificare base giuridica e trasferimento, o spegnere l'invio o cambiare libreria | Basso |
| R13 | Un'altra persona, o un'app con accesso alle notifiche, legge un promemoria | Notifica a schermo bloccato, orologio, cronologia di Android; testo conservato fuori dal database cifrato | Media | Bassa | Promemoria spenti all'inizio; nessun nome salvo scelta esplicita, mai le dosi né l'identificativo dell'utente; file privato dell'app e fuori dal backup; notifiche tolte all'uscita, alla cancellazione dei dati e alla revoca | — | Basso |

## 4. Misure (art. 35, paragrafo 7, lettera d)

Le misure tecniche sono in `registro-trattamenti.md` ("Misure di sicurezza comuni"). Quelle organizzative:

- regole di accesso ai dati di produzione (`docs/processo.md`) e registro degli accessi;
- procedura per le violazioni (`data-breach.md`);
- ogni modifica allo schema passa da una migrazione riletta e da un test che impone la sicurezza per riga;
- ogni nuova finalità richiede un nuovo consenso e l'aggiornamento di questa DPIA.

Misure tecniche sul telefono (RNF-15), implementate e verificate sull'emulatore il 13/12/2026 (file illeggibile con `sqlite3`, migrazione riuscita, tempi); **da ripetere sul telefono vero**:

- database cifrato con SQLCipher, chiave casuale da 256 bit in SecureStore; sessione cifrata con AES-256-GCM, chiave in SecureStore; `allowBackup: false`;
- migrazione dal database in chiaro con copia cifrata verificata (integrità, versione e righe) prima dello scambio dei file;
- stato della cifratura visibile in Profilo > Privacy e consensi ("Dati sul dispositivo: cifrati" o "non ancora cifrati"), e un avviso all'avvio se la chiave è andata persa;
- file con dati personali (export, immagine della giornata) in una sola cartella della cache, svuotata a ogni uscita;
- export dei dati dal telefono (RNF-09c): il file temporaneo resta nella cache dell'app fino al prossimo export, che toglie i precedenti prima di scrivere, o fino all'uscita ("Esci" o "Esci e cancella i dati"). Non si cancella subito dopo la condivisione perché su Android l'app scelta può leggerlo dopo;
- "Esci e cancella i dati" e "Elimina l'account" cancellano anche i database messi da parte dalla cifratura (`tara.db.stray-<ts>`, `tara.db.unreadable-<ts>`, con i loro `-wal` e `-shm`).

Limiti residui, accettati:

- **Chiave persa:** se la chiave in SecureStore sparisce, il database non si legge più; il file è tenuto da parte come `tara.db.unreadable-<ts>` (fino a "Esci e cancella i dati") e si recupera solo quello che era già sincronizzato. Tara riparte da vuoto e lo dice con un avviso all'avvio.
- **Migrazione fallita:** se la cifratura del database in chiaro non riesce, Tara apre quello in chiaro per quella sessione, lo registra nel log e riprova a ogni avvio; finché non riesce, Privacy e consensi mostra "Dati sul telefono: non ancora cifrati".
- **Trasferimento tra telefoni (Android 12+):** `allowBackup: false` spegne il backup su Google Drive, non il trasferimento diretto da dispositivo a dispositivo. Il database cifrato e il file `localStorage` (sessione cifrata) possono essere copiati sul telefono nuovo; le chiavi di SecureStore no, quindi sul telefono nuovo Tara segue la strada della chiave persa (database da parte, si riparte da vuoto, nuovo accesso). I dati copiati restano illeggibili senza la chiave.
- **Sessione precedente in chiaro:** nel file `localStorage` di expo-sqlite possono restare vecchie pagine della sessione non cifrata finché SQLite non le riusa.
- **Telefono con root:** chi ha il root può leggere SecureStore, e quindi le chiavi, mentre l'app è in uso.
- **File dell'immagine su iOS:** i file temporanei di react-native-view-shot stanno fuori da `Paths.cache`; l'immagine della giornata (Task F) deve scriversi con `sharedFile()` per essere coperta dallo svuotamento.

## 5. Conclusione provvisoria

Con le misure in essere il rischio residuo per la F5 senza AI sembra accettabile e non richiede la consultazione preventiva del Garante (art. 36). R2 scende a basso quando RNF-15 sarà verificato sul telefono vero; restano medi R9 fino ai testi per gli store e R10 fino ai backup. **Da verificare** con un professionista prima della F5.

Condizioni per la F5: RNF-15 verificato sul telefono vero, backup cifrati, decisione su ML Kit (R12), titolare e contatto nell'informativa.

## 6. Da completare per le funzioni AI (F3, F4)

Prima del rilascio di RF-13 (etichette), RF-100 (voce) e RF-101 (foto dei pasti) a persone diverse dallo sviluppatore:

- descrizione del flusso verso il fornitore AI, con il payload esatto (niente identificativi, foto senza EXIF);
- fornitore scelto con i criteri di `fornitori.md` e il suo DPA;
- consenso separato `ai_processing`, revocabile senza perdere l'app;
- nuovi rischi: volti e luoghi nelle foto; conservazione presso il fornitore; errori di stima presentati come certi; trasparenza dell'AI Act (art. 50), con l'indicazione "Stimato con l'AI";
- riuso delle foto delle etichette per le valutazioni: solo dello sviluppatore o con il consenso `eval_dataset`;
- parere sulla necessità della consultazione preventiva.

## 7. Da verificare

1. Esenzione domestica con gli amici: trattata come non applicabile per prudenza.
2. Qualificazione come art. 9 di ogni singolo dato (per esempio l'acqua): approccio prudenziale.
3. Misure di garanzia del Garante (art. 2-septies del Codice privacy) applicabili alle app consumer, e provvedimenti specifici su app di benessere: non trovati, ricerca da ripetere.
4. AI Act: ruolo di fornitore per uso proprio; art. 50, paragrafo 2, sulle stime strutturate; stato dell'art. 4 dopo l'Omnibus digitale (Regolamento 2026/1744, da verificare su EUR-Lex).
