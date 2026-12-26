# Audit di conformità sulla protezione dei dati: Tara

Data: 28/11/2026 · Stato esaminato: `main` a `35df63e` e il branch `feat/RF-10-off-proxy` (worktree `C:\Users\enric\tara-wt\accesso`, commit `b007bc0`). Audit fatto in sola lettura.

> **Non è un parere legale.** È un'analisi tecnica di conformità, da far verificare a un professionista prima della pubblicazione.

---

## 1. Sintesi

**Situazione attuale.** Il rischio oggi è basso. Tutti i dati di salute (diario, peso, acqua, target, piano, ricette) stanno **solo sul telefono**, in SQLite, perché la sincronizzazione non esiste ancora. Sul server ci sono soltanto due cose:

- la riga `app_user (id, created_at)`;
- l'email in Supabase Auth.

Finché l'unico utente è lo sviluppatore che tratta i propri dati, vale con buona probabilità l'**esenzione domestica** dell'art. 2.2.c GDPR. Con gli amici diventa incerta. Con gli store non vale più.

**Cosa è già fatto bene:**

- dati sul telefono (local-first);
- nessuna chiamata diretta dal telefono ai fornitori AI o a Open Food Facts (`docs/requisiti.md:293`);
- RLS su ogni tabella, imposta da un test;
- Data API spenta;
- JWT verificati con JWKS asimmetrica;
- log che non contengono token né password;
- gitleaks;
- regione UE per Supabase e Render;
- proxy di Open Food Facts che non inoltra alcun dato dell'utente;
- foto progressi previste cifrate e mai inviate all'AI (RNF-12).

**Cosa manca:** i meccanismi di privacy che costano poco adesso e molto dopo, cioè prima che esistano la sincronizzazione e i dati di altre persone.

### Bloccanti prima di aprire l'app ad amici o store

| # | Bloccante | Tipo |
|---|---|---|
| B1 | Nessun **consenso esplicito** registrato e versionato per i dati di salute (art. 9.2.a): manca una tabella e manca un passaggio obbligatorio nell'app. | Architetturale, da fare ora |
| B2 | Nessuna **cancellazione dell'account** né in app né via web (art. 17; Google Play e App Store la richiedono). La cancellazione logica `deleted_at` non ha una scadenza. "Esci" lascia sul telefono tutti i dati personali. `app_user` non è legato a `auth.users`. | Architetturale, da fare ora |
| B3 | Nessun **export** strutturato (artt. 15 e 20; RNF-08). | Architetturale, da fare ora |
| B4 | L'**isolamento tra utenti** sul server è solo applicativo. L'API si connette come proprietaria delle tabelle e quindi scavalca la RLS, che non ha policy. Va risolto **prima della sincronizzazione**. | Architetturale, da fare ora |
| B5 | Mancano i **documenti**: informativa in italiano, registro dei trattamenti (art. 30, non esente perché ci sono dati art. 9), DPIA, procedura per i data breach, testo del consenso. La DPIA diventa obbligatoria con le funzioni AI sui dati di salute (elenco del Garante, punto 7). | Documentale |
| B6 | **Funzioni AI sui dati degli utenti.** Il piano gratuito di Gemini **non si può usare** per client offerti a utenti nello SEE. Servono un fornitore a pagamento con DPA e senza addestramento sui dati, la rimozione dei metadati EXIF e GPS, e la trasparenza richiesta dall'AI Act (art. 50). | Architetturale e documentale, quando arrivano le funzioni AI |
| B7 | **Requisiti degli store:** URL dell'informativa, modulo Data safety, dichiarazione Health apps, avviso "non è un dispositivo medico", link web per la cancellazione. | Documentale |

**Importanti, architetturali ed economici adesso:**

- sessione Supabase in chiaro nel localStorage di expo-sqlite, con `allowBackup` di Android attivo per default;
- database SQLite in chiaro (SQLCipher è disponibile come opzione del plugin);
- connessione al database con `sslmode=require`, che non verifica il certificato;
- access log di uvicorn con IP e path completo;
- piano dei backup ancora da fare: va cifrato, non deve finire tra gli artefatti di un repository pubblico e deve riapplicare le cancellazioni dopo un ripristino;
- accesso amministrativo ai dati di produzione tramite il server MCP di Supabase, che passa i dati a un assistente AI;
- soglia di età.

---

## 2. Inquadramento giuridico per fasi

| Fase | Chi tratta i dati di chi | Si applica il GDPR? | Note |
|---|---|---|---|
| Oggi e F1-F4 personali | Lo sviluppatore tratta i propri dati con strumenti propri | **Probabilmente no**: esenzione dell'art. 2.2.c per attività "a carattere esclusivamente personale o domestico" (considerando 18) | I fornitori (Supabase, Render, Google) restano soggetti al GDPR come titolari o responsabili dei mezzi che offrono (considerando 18, ultimo periodo). L'AI Act esclude i deployer persone fisiche che usano l'AI per attività puramente personale (art. 2.10). |
| F5, cerchia di amici | Lo sviluppatore conserva sul server i dati di salute di altre persone e ne gestisce l'infrastruttura | **Incerto, da trattare come sì.** La Corte di giustizia interpreta l'esenzione in modo restrittivo (C-212/13 *Ryneš*; C-101/01 *Lindqvist*). Gestire i dati di salute di terzi sul proprio backend difficilmente è "esclusivamente personale". | Ruolo: **titolare del trattamento** (art. 4.7). Per prudenza: tutti gli obblighi da F5. |
| Pubblicazione sugli store | Utenti sconosciuti | **Sì, pienamente** | A questi si aggiungono le policy degli store, il Codice privacy, l'ePrivacy e l'AI Act per le funzioni AI. |

**Nessuna esenzione dal registro.** L'art. 30.5 non esenta chi tratta dati dell'art. 9, quindi dalla fase F5 il registro serve anche senza dipendenti.

**DPO e rappresentante non servono.** Il DPO dell'art. 37 non serve perché manca la "larga scala". Il rappresentante dell'art. 27 non serve perché il titolare è in Italia.

---

## 3. Classificazione e mappa dei dati

### 3.1 Categorie

**Dati relativi alla salute (art. 4.15 e art. 9).**

- **Cosa include:**
  - peso;
  - diario alimentare con quantità e date;
  - target calorici e di macro per tipo di giornata (Allenamento e Riposo, cioè obiettivi corporei e attività fisica);
  - acqua;
  - proteine in g/kg;
  - in futuro, se le funzioni verranno sviluppate: integratori, misure, % di grasso, foto progressi, biofeedback (sonno, digestione, stress, fame), cardio e passi, dati da Health Connect e HealthKit, fasi della dieta e peak week.
- **Perché.** La Corte di giustizia legge le categorie particolari in senso ampio. Basta che un dato riveli la salute indirettamente, per deduzione (C-184/20 *OT*, 2022). Anche gli ordini online di farmaci da banco sono dati sulla salute (C-21/23 *Lindenapotheke*, 2024). Il diario e il peso nel tempo rivelano abitudini e condizione fisica.
- **Incertezza.** Una singola pesata di un adulto sano può non rivelare nulla sulla salute. Lo storico con target e diario, invece, quasi certamente sì. **Conclusione prudente:** trattare come art. 9 tutto ciò che sta nelle tabelle personali del telefono.

**Dati personali "comuni" ma rivelatori.** Ricette, pasti salvati, alimenti personali, preferiti, nomi e orari dei pasti, impostazioni. Possono rivelare dati dell'art. 9, per esempio una dieta senza glutine (salute) o halal (religione): vanno trattati con le stesse misure.

**Identificativi:**

- email (Supabase Auth);
- `user_id`, cioè il `sub` di Supabase: un identificativo pseudonimo, comunque dato personale;
- token di sessione (JWT di accesso e di rinnovo; il JWT contiene l'email);
- indirizzi IP (C-582/14 *Breyer*) nei log di Render e di Supabase Auth.

**Foto:**

- etichette (RF-13): di norma non personali, ma possono contenere mani, volti e metadati EXIF con la posizione GPS;
- pasti (RF-101): personali per EXIF, luogo e persone sullo sfondo, e legate alla salute perché collegate al diario;
- progressi (RF-73): dati sulla salute del corpo. Non sono dati biometrici (art. 4.14) finché non si usano per identificare qualcuno.

### 3.2 Dove vivono i dati

| Dato | Telefono | Supabase (eu-central-1) | Render (Francoforte) | Log | Backup | Terzi | Perché | Conservazione oggi | Conservazione proposta |
|---|---|---|---|---|---|---|---|---|---|
| Email | Dentro il JWT, nel localStorage di expo-sqlite (`apps/mobile/src/data/supabase.ts:8,27-36`); mostrata in `src/app/profilo.tsx:59-67` | `auth.users`; audit log di Auth, con IP | Nel JWT di ogni richiesta (`auth.py:89`); restituita da `/v1/me` (`users.py:37`) | Audit di Supabase Auth | Nessuno | SMTP: oggi quello di Supabase, poi Brevo (`docs/handoff.md:27`) | Accesso | Illimitata | Fino alla cancellazione dell'account; audit log secondo il piano Supabase |
| `user_id` | Ogni riga personale (`schema.ts`) | `app_user` (`models.py:44-55`), `auth.users` | Nel JWT | Possibile | — | — | Proprietà dei dati | Illimitata | Fino alla cancellazione |
| Token di sessione | localStorage in SQLite, **in chiaro**, incluso nel backup Android (`allowBackup` predefinito a `true`, assente in `app.json:13-22`) | Sessioni e refresh token in `auth.*` | — | — | Google Drive dell'utente (Auto Backup) | — | Restare dentro anche offline | Fino a "Esci" | Invariata, ma in SecureStore ed esclusa dal backup |
| Diario, piano, target, tipi di giornata, acqua, peso, ricette, pasti salvati, preferiti, alimenti personali, impostazioni | SQLite **in chiaro** (`schema.ts:65-379`) | **Non ancora**: con la sincronizzazione (passo 4 della F1) | Con la sincronizzazione, solo in transito | Solo `console.error` locale (logcat) | Auto Backup di Android | — | Funzione principale | Illimitata; le righe eliminate restano come `deleted_at` (`schema.ts:65-66`) | Finché l'account esiste; dopo un'eliminazione, i tombstone si purgano dopo 30 giorni (proposta) |
| Barcode cercati | Nel catalogo personale, se salvati | — | Cache in memoria per barcode, senza utente, 24 ore (`products.py:113-153` del worktree) | Access log di uvicorn (path `/v1/products/{barcode}`) | — | Open Food Facts riceve **solo** il barcode con lo User-Agent del server (`products.py:161-175`) | RF-10 | Log: dipende da Render (non verificato) | Log senza path completo |
| IP | — | Audit log di Auth | Log di accesso di Render e di uvicorn (`Dockerfile:40`, `--proxy-headers`) | Sì | — | Expo (EAS Update, quando sarà attivo) | Sicurezza e debug | Secondo i fornitori | Ridurre: niente IP nei log applicativi |
| Foto delle etichette (futuro) | Temporanee | Object storage (`requisiti.md:284`); `label_scan.image_refs` (`requisiti.md:356`) | Gateway AI | — | — | Fornitore AI | RF-13 e set di valutazione (`requisiti.md:399`) | Non definita | Cancellate dopo l'estrazione; nel set di valutazione solo con un consenso separato o solo quelle dello sviluppatore |
| Foto dei pasti (futuro, F4) | Temporanee | Da evitare | Gateway AI | — | — | Fornitore AI | RF-101 | — | Nessuna conservazione lato server; EXIF rimossi |
| Foto progressi (futuro, F2) | Cifrate (RNF-12) | Questione aperta (`requisiti.md:453`) | — | — | — | Mai l'AI | RF-73 | — | Solo sul telefono per default |
| Utente e2e | — | `auth.users` | — | — | — | — | Test | — | Indirizzo di test, va bene |
| Dati di sviluppo | — | — | — | Log di GitHub Actions **pubblici**: il repository è pubblico (`docs/processo.md:205`) | — | GitHub | CI/CD | 90 giorni (predefinito di GitHub, non verificato per questo repository) | Mai dati personali nei log o negli artefatti |

**Il repository pubblico contiene dati dello sviluppatore:**

- la lista degli alimenti della sua dieta (`pipelines/catalog/data/revisioni.csv`, ricavata da screenshot del diario: `docs/handoff.md:176`);
- informazioni personali (`docs/handoff.md:40`).

È una scelta legittima su dati propri, ma è da evitare per i dati di chiunque altro.

---

## 4. Basi giuridiche e consenso

**Base giuridica.** Per un'app consumer di dati di salute l'unica base realistica è il **consenso esplicito** dell'art. 9.2.a, insieme all'art. 6.1.b (contratto) per il servizio. Gli altri casi dell'art. 9.2 (medicina, sanità pubblica, ricerca) non si applicano. In Italia l'art. 2-septies del Codice privacy aggiunge che i dati di salute si trattano anche nel rispetto delle "misure di garanzia" del Garante e vieta di diffonderli. Non ho trovato misure di garanzia generali già adottate per le app consumer: **da verificare**.

**Requisiti del consenso esplicito** (art. 7; Linee guida EDPB 05/2020):

- un'azione positiva, distinta dall'accettazione dei termini di servizio;
- non preselezionato;
- con la finalità e la menzione esplicita dei "dati relativi alla salute";
- granulare per finalità diverse:
  1. servizio di base (diario, peso, target);
  2. funzioni AI con invio di foto o testo a un fornitore esterno;
  3. uso delle foto delle etichette per il set di valutazione;
  4. crash reporting o analytics, se arriveranno (questi richiedono anche il consenso ePrivacy, §10.2);
- revocabile con la stessa facilità con cui si dà (art. 7.3);
- **dimostrabile** (art. 7.1): bisogna salvare chi, cosa, quando, con quale versione dell'informativa e da quale app.

**Revoca:**

- del consenso di base: di fatto si smette di trattare, quindi va proposta la cancellazione dell'account con l'export prima;
- di quello AI: si disattivano le funzioni AI.

**Oggi nel codice:** nessuna tabella, nessuna versione dell'informativa, nessuna schermata. L'unico passaggio obbligatorio è l'accesso (`src/app/_layout.tsx` con `Stack.Protected`). RNF-09 rimanda tutto alla F5 (`docs/requisiti.md:267`).

### Implementazione minima proposta (architetturale, da fare ora)

**Sul telefono e sul server**, tabella `consent_record`:

```
consent_record  id (UUIDv7), user_id, purpose ('health_core'|'ai_processing'|'eval_dataset'|'diagnostics'),
                policy_version (es. '2026-12-01'), granted_at, withdrawn_at (NULL), app_version, updated_at
```

- È append-only: la revoca valorizza `withdrawn_at` e un nuovo consenso crea una nuova riga.
- Sul server: con RLS, `user_id` con FK verso `app_user ON DELETE CASCADE`, e sincronizzata come le altre tabelle.
- È l'unica tabella che, alla cancellazione dell'account, si può conservare in forma ridotta come prova (art. 7.1 e art. 17.3.e). Per farlo bisogna dichiarare la durata, per esempio 12 mesi senza dati di salute. **Incerto:** la necessità va valutata. In alternativa si cancella tutto e si tiene solo il registro anonimo delle cancellazioni (§5).

**Nell'app:**

- costante `CURRENT_POLICY_VERSION` in `src/domain/consent.ts`;
- passaggio obbligatorio dopo l'accesso: se manca un consenso `health_core` valido per la versione corrente, si vede solo `src/app/consenso.tsx`;
- con una nuova versione dell'informativa che cambia le finalità, il consenso si chiede di nuovo;
- per le modifiche minori basta un avviso.

**Età.** In Italia i servizi della società dell'informazione richiedono 14 anni per il consenso (art. 8 GDPR e art. 2-quinquies del Codice, con informativa comprensibile per l'età). Per Tara consiglio **18 anni o più**, per tre motivi:

- i termini dell'API Gemini richiedono 18 anni a chi usa le API;
- i contenuti di dieta, peak week e manipolazione di acqua e sodio sono rischiosi per i minori, soprattutto per i disturbi alimentari;
- si evita del tutto il consenso dei genitori.

Basta un'autodichiarazione nel passaggio del consenso ("Ho almeno 18 anni") salvata nel `consent_record`. È una scelta di policy, non un obbligo.

---

## 5. Diritti dell'interessato (artt. 15-22)

| Diritto | Oggi | Manca | Note |
|---|---|---|---|
| Accesso (15) | L'utente vede i propri dati nell'app; `/v1/me` restituisce id ed email | Una copia completa e le informazioni dell'art. 15.1 (finalità, destinatari, conservazione), che possono stare nell'informativa | Si risolve con l'export |
| Rettifica (16) | Si modificano voci, peso, alimenti, ricette e pasti | La modifica dell'email (Supabase `updateUser`, con un nuovo codice) | Facile |
| Cancellazione (17) | Solo logica, riga per riga (`deleted_at`) | Cancellazione dell'account; purge dei tombstone; pulizia del telefono; cancellazione su Supabase Auth; procedura per i backup | **Bloccante (B2)** |
| Limitazione (18) | — | Un flag `app_user.restricted_at` che congela l'account (sola lettura, niente AI) | Consigliato: richiesta rara, gestibile a mano se documentata |
| Portabilità (20) | — | Export JSON (e CSV) di tutto ciò che l'utente ha fornito | **Bloccante (B3)**; RNF-08 c'è già |
| Opposizione (21) e decisioni automatizzate (22) | Non applicabile: non ci sono decisioni automatizzate con effetti giuridici. I suggerimenti di target (RF-56) sono proposte confermate dall'utente | — | Lo si dice nell'informativa |

### Cancellazione: cosa serve nel modello dati

**1. Legame con l'account.** `app_user` non ha una chiave esterna verso `auth.users` (`models.py:47-50`): cancellare l'utente nel pannello di Supabase lascerebbe `app_user` e tutti i suoi dati.

Per questo serve un endpoint `DELETE /v1/me` che, in una transazione:

1. cancella `app_user`, e a cascata tutte le tabelle personali;
2. cancella l'utente in Supabase Auth con l'Admin API;
3. scrive un registro minimo.

Il secondo passo richiede sul backend una **chiave segreta di Supabase**, che oggi l'API non ha per scelta (`auth.py:3-4`). È un compromesso da documentare:

- la chiave sta solo su Render;
- con lo scope minimo;
- si ruota come quella e2e.

Alternativa: una funzione `SECURITY DEFINER` posseduta da `postgres` che cancella da `auth.users`. Supabase consiglia l'Admin API, quindi questa strada è **da verificare**.

**2. Cascata garantita.** Oggi solo `food.user_id` ha `ON DELETE CASCADE` (`models.py:145-147`). Ogni tabella personale futura deve averla, verificata da un test che la impone.

**3. Cancellazione logica e oblio.** `deleted_at` serve alla sincronizzazione, perché i tombstone dicono agli altri dispositivi di cancellare. È compatibile con l'art. 17 solo se:

- (a) alla cancellazione dell'account si cancella **fisicamente**, senza `deleted_at`;
- (b) i tombstone hanno **una scadenza**: proposta, cancellazione fisica dopo 30 giorni sul server e sul telefono, dopo una sincronizzazione riuscita;
- (c) idealmente il tombstone conserva solo `id`, `user_id`, `updated_at` e `deleted_at`, azzerando nome, quantità e snapshot. Sul telefono gli schemi `STRICT` con `NOT NULL` lo impediscono, quindi la soluzione pratica è la scadenza breve.

**4. Telefono.** "Esci" chiama solo `signOut({ scope: 'local' })` (`SessionProvider.tsx:56-60`). Il diario resta nel database e un altro utente sullo stesso telefono, filtrato per `user_id`, non lo vede ma il dato è lì.

- Cancellando l'account: **pulizia locale obbligatoria** di tutte le tabelle personali.
- Uscendo: proporre "Esci e cancella i dati da questo telefono", **consigliato**.

**5. Backup.** Un ripristino non deve far tornare in vita un account cancellato. Si tiene un registro `account_deletion (user_id, deleted_at)` senza altri dati e lo si riapplica dopo ogni ripristino. Nell'informativa va dichiarato che le copie di backup scadono entro N giorni.

**6. Tempi.** L'art. 12.3 chiede una risposta entro un mese. Proposta:

- cancellazione immediata nel database;
- backup che scadono entro 30 giorni;
- audit log di Supabase Auth secondo il piano;
- email eliminate da Brevo con l'API dei contatti, oppure mai salvate come contatto.

**7. Requisiti degli store.**

- **Google Play:** chiede un percorso in app **e** un link web dove chiedere la cancellazione dell'account e dei dati. Le conservazioni per motivi legittimi vanno dichiarate.
- **Apple:** la 5.1.1(v) chiede la cancellazione avviata dall'app.
- Il link web può essere una pagina statica con il modulo o una procedura via email documentata, ma deve funzionare per chi ha disinstallato l'app.

---

## 6. Minimizzazione e conservazione (art. 5.1.c ed e)

### Cosa va bene

- `app_user` contiene solo `id` e `created_at`;
- l'email sta solo in Supabase Auth;
- `auth.py:133,138` scrive nei log solo il tipo di eccezione;
- `main.py:57-68` toglie le credenziali dai log;
- il proxy di Open Food Facts manda solo il barcode e tiene la cache per barcode, non per utente.

### Lacune

1. **Access log di uvicorn.** `Dockerfile:40` lo lascia attivo per default, con indirizzo, metodo, **path con query string** e stato. Con `/v1/products/{barcode}`, e in futuro con la sincronizzazione o la ricerca server-side, i log legano un IP a ciò che l'utente mangia.
   - **Correzione:** `--no-access-log` più un middleware che registra il template della rotta (`/v1/products/{barcode}`), lo stato, la durata e un id di richiesta. Niente IP, niente query, niente `user_id` in chiaro (al massimo un hash con un sale ruotato).
   - **Incertezza:** con `--proxy-headers` e `forwarded_allow_ips` predefinito (`127.0.0.1`) uvicorn potrebbe scrivere l'IP del proxy di Render invece di quello del client. I log del bordo di Render probabilmente contengono comunque l'IP. La durata dei log su Render Free non è verificata.
2. **`label_scan` come set di valutazione** (`requisiti.md:356,399`). Riusare le foto degli utenti per valutare i modelli è una **finalità diversa** (art. 5.1.b). Consentito con:
   - i dati dello sviluppatore;
   - un consenso separato `eval_dataset`;
   - EXIF rimossi;
   - ritaglio sull'etichetta;
   - conservazione definita.
3. **Foto progressi:** solo sul telefono per default. È la risposta più conservativa alla questione aperta di `requisiti.md:453`.
4. **Dati per i LARN (RF-94):** sesso ed età. Basta l'**anno di nascita**, non la data. Va chiesto solo quando la funzione entra (F3), con lo scopo dichiarato.
5. **Crash reporting e osservabilità** (`docs/storia/strumenti.md:38-39,88`: EAS Observe, Sentry, Logfire):
   - scrubbing dei dati di salute negli eventi (nomi degli alimenti, valori);
   - nessuna email;
   - consenso ePrivacy (§10.2);
   - fornitore con regione UE e DPA.
6. **Supabase Auth audit log:** salva login e IP. Si può spegnere la scrittura nel database (restano nel pannello). Conservazione secondo il piano, **non verificata**.
7. **Cache:** la cache in memoria dei prodotti non contiene dati personali e va bene. Una futura cache persistente (Redis o database) deve restare indicizzata per barcode, senza utente.
8. **Email via Brevo:**
   - non creare contatti;
   - disattivare il tracciamento di apertura e dei clic sulle email transazionali (pixel e link riscritti sono strumenti di tracciamento soggetti all'art. 5.3 ePrivacy);
   - **da verificare** nelle impostazioni dell'account Brevo.

### Tabella delle conservazioni da dichiarare nell'informativa (proposta)

| Dato | Conservazione |
|---|---|
| Dati dell'account e di salute | Fino alla cancellazione dell'account; dopo 24 mesi di inattività, avviso e poi cancellazione (proposta, facoltativa) |
| Tombstone di sincronizzazione | 30 giorni |
| Backup | Al massimo 30 giorni |
| Log applicativi | 7-14 giorni, senza contenuti |
| Audit di accesso | Secondo Supabase |
| Foto inviate all'AI | Nessuna conservazione lato Tara; dal fornitore, zero o secondo il suo DPA |
| Registro delle cancellazioni | Quanto la conservazione dei backup più un margine |

---

## 7. Sicurezza (art. 32)

### 7.1 Cifratura in transito

- **App verso API e Supabase:** HTTPS, e le build preview e production lo impongono (`src/config.test.ts`, `eas.json`).
- **API verso database:** `sslmode=require` (`docs/processo.md:222`, `docs/requisiti.md:442`). Cifra ma **non verifica il certificato** del server, quindi non protegge da un attacco man-in-the-middle tra Render e il pooler di Supabase.
  - **Correzione:** `sslmode=verify-full` con il certificato CA di Supabase (scaricabile dal pannello) dentro l'immagine e `sslrootcert`.
  - **Incertezza:** la compatibilità di `verify-full` con l'host del session pooler va provata, ma si fa in un'ora.
- **CD:** le migrazioni dal runner di GitHub usano lo stesso URL, quindi vale la stessa correzione.

### 7.2 Cifratura a riposo

**Supabase:** dichiara la cifratura AES-256 a riposo (pagina sicurezza di Supabase). **Render:** non conserva dati persistenti dell'app.

**Telefono:** il database SQLite è **in chiaro**:

- in `app.json:26-31` il plugin `expo-sqlite` non ha `useSQLCipher`;
- `initDatabase` non esegue `PRAGMA key` (`schema.ts:385-399`).

La cifratura di piattaforma esiste già:

- **Android:** file-based encryption, obbligatoria dalla versione 10;
- **iOS:** Data Protection.

Protegge però solo con il telefono bloccato o spento. Non protegge da:

- backup estratti;
- dispositivi con root o jailbreak;
- strumenti di debug;
- copie del file.

**SQLCipher** (opzione ufficiale `useSQLCipher` di expo-sqlite):

- **Costa poco adesso:**
  - un'opzione del plugin;
  - una chiave casuale di 32 byte salvata in SecureStore;
  - `PRAGMA key` subito dopo l'apertura;
  - una nuova development build.
- **Costa molto dopo:** bisogna migrare i database in chiaro già esistenti con `sqlcipher_export`, gestire chi ha perso la chiave e così via.
- **Attenzione:** la documentazione di Expo avverte che se il binario non include SQLCipher, `PRAGMA key` "non ha effetto e non dà errore". Serve un controllo che fallisca in chiusura: `PRAGMA cipher_version` deve restituire un valore nelle build di release.
- **Compromesso:** il costo in prestazioni va misurato sulla ricerca nel catalogo (oggi circa 1 ms) e sull'import di circa 90.000 valori. L'ordine di grandezza atteso è di pochi punti percentuali, ma è **da misurare**.
- **Alternativa più leggera:** due database, il catalogo pubblico in chiaro e i dati personali cifrati con `ATTACH`. Complica le transazioni, quindi non la consiglio.

### 7.3 Token di sessione

**Situazione.** La sessione di Supabase (access e refresh token, con l'email) sta nel **localStorage di expo-sqlite** (`supabase.ts:8,27-36`), che è in chiaro. Con `allowBackup` di Android attivo per default (la documentazione Expo: "Defaults to the Android default, which is `true`") finisce nel backup su Google Drive. Ripristinata su un altro telefono, la sessione resta valida.

**Correzione:**

- **SecureStore** (Keystore e Keychain). Expo non impone un limite di dimensione ma lo sconsiglia per stringhe molto grandi, e alcune versioni di iOS rifiutavano valori oltre circa 2 KB.
- Schema consigliato: una **chiave AES in SecureStore e la sessione cifrata nel localStorage**, oppure la sessione divisa in più chiavi di SecureStore.
- La lettura sincrona al primo render (`SessionProvider.tsx:42-45`) va ripensata: SecureStore ha `getItem` sincrono, ma **è da verificare** sulla v58.

**Backup Android:**

- `android.allowBackup: false`, che è la scelta più semplice per un'app di dati sensibili ed è raccomandata dalla stessa documentazione Expo;
- oppure regole di esclusione per il database e il localStorage.

SecureStore esclude già i propri dati dal backup.

**iOS (quando arriverà):** la guideline Apple 5.1.3(ii) vieta di salvare "personal health information in iCloud". Il database va escluso dal backup iCloud (`NSURLIsExcludedFromBackupKey` sulla cartella dei database). **Da verificare** come farlo con expo-sqlite ed expo-file-system v58.

### 7.4 RLS e isolamento

**Cosa c'è:**

- RLS attiva su tutte le tabelle, senza policy (`migrations/versions/20261106_3cf402a41280_row_level_security.py:1-8,35-37`);
- un test lo impone (`tests/test_migrations.py:34-46`);
- Data API spenta (`docs/processo.md:137`).

Questo protegge da chi ha la chiave pubblica.

**Il limite.** Lo dice lo stesso test: "L'API resta proprietaria delle tabelle e non ne è limitata". L'isolamento tra utenti dipende **solo** dal `WHERE user_id = :sub` scritto nel codice. Un bug nella sincronizzazione esporrebbe i dati di salute di altri utenti. Il ruolo separato è già pianificato (`docs/handoff.md:213`).

**Correzione da fare prima della sincronizzazione:**

- ruolo `tara_api` non proprietario, con solo DML;
- `FORCE ROW LEVEL SECURITY` sulle tabelle personali;
- policy `USING (user_id = current_setting('app.user_id', true)::uuid) WITH CHECK (...)`;
- `SET LOCAL app.user_id = :sub` in ogni transazione, nella dipendenza `get_session` autenticata.

**Test:**

- ogni tabella con `user_id` ha una policy;
- con `app.user_id` di A non si leggono né si scrivono righe di B (il test nomina la policy);
- senza `app.user_id` non si legge nulla.

**Accesso amministrativo:**

- `postgres` ha i permessi su tutte le tabelle (`infra/supabase/bootstrap.sql:31-35`);
- lo sviluppatore legge i dati dal pannello e dal **server MCP di Supabase** (`docs/handoff.md:35`).

Con i dati di altre persone, una query fatta tramite un assistente AI manda dati di salute di terzi al fornitore dell'assistente: è una comunicazione a un terzo senza base giuridica né DPA dichiarato. **Correzione:**

- MCP in sola lettura e puntato a un progetto di sviluppo, oppure limitato alle tabelle del catalogo;
- una regola scritta in `docs/processo.md`: "mai interrogare tabelle personali di produzione con strumenti AI";
- un registro degli accessi amministrativi ai dati personali, anche manuale.

### 7.5 Segreti

**Buona prassi già in essere** (`docs/processo.md:212-231`):

- gitleaks;
- segreti solo nelle variabili d'ambiente;
- chiavi AI solo sul backend;
- rotazione della password del database;
- chiave e2e solo sul PC.

**La chiave publishable in `eas.json:22,30` va bene:** è pubblica per costruzione e la Data API è spenta.

**Nuovi segreti previsti:**

- chiave admin di Supabase per la cancellazione;
- chiave SMTP di Brevo, nel pannello di Supabase;
- chiavi AI a pagamento;
- chiave pubblica di cifratura dei backup. La chiave privata **fuori** da GitHub e da Render.

### 7.6 Backup

**Situazione:**

- Supabase Free non promette backup automatici;
- la documentazione consiglia `supabase db dump` con copie altrove;
- il piano li prevede "prima dei diari reali" (`docs/handoff.md:13`).

**Requisiti:**

- dump **cifrato** prima di lasciare il runner, per esempio con `age` e una chiave pubblica;
- destinazione nell'UE;
- conservazione al massimo di 30 giorni;
- prova di ripristino periodica;
- riapplicazione del registro delle cancellazioni.

**Mai come artefatto di GitHub Actions:** il repository è pubblico, quindi i **log dei workflow sono pubblici**. Per gli artefatti dei repository pubblici la visibilità esatta è **da verificare**; per prudenza vanno considerati scaricabili da altri.

**Con Supabase Pro:** 7 giorni di backup giornalieri, che semplificano.

### 7.7 Registrazione degli accessi

- **Login:** audit di Supabase Auth. Va bene.
- **API:** log tecnici senza contenuti (§6).
- **Amministrazione:** registro manuale degli accessi ai dati di produzione, insieme alla regola sull'MCP.
- **Avvisi:** sui 401 e 5xx anomali, in una fase successiva.

### 7.8 Data breach (artt. 33-34)

Una volta soggetti al GDPR:

- notifica al Garante **entro 72 ore** dalla scoperta, salvo rischio improbabile, con la procedura online del Garante;
- comunicazione agli interessati se il rischio è elevato, cosa probabile con dati di salute;
- **registro interno di tutte le violazioni**, anche quelle non notificate (art. 33.5).

**Serve una procedura breve** (`docs/privacy/data-breach.md`) con:

- come si scopre una violazione: avvisi di GitHub secret scanning e di gitleaks, advisor e log di Supabase, email anomale da Supabase Auth;
- chi decide (lo sviluppatore);
- il contenimento:
  - rotazione con `db_role`;
  - revoca della chiave e2e o admin;
  - revoca delle sessioni Supabase (`signOut` globale per utente);
  - redeploy;
- i modelli di notifica al Garante e agli utenti, in italiano;
- il registro.

Riferimento: Linee guida EDPB 9/2022.

---

## 8. Responsabili del trattamento e trasferimenti (artt. 28 e 44-49)

| Fornitore | Ruolo | Dati personali | Regione | DPA | Trasferimenti extra-UE | Note e incertezze |
|---|---|---|---|---|---|---|
| **Supabase** (Supabase Inc., USA) | Responsabile (database e Auth) | Email, IP, in futuro tutti i dati di salute sincronizzati | `eu-central-1` (AWS Francoforte) | Sì, pubblico, accettato con i termini; include le SCC (supabase.com/legal/dpa); sub-responsabili elencati (lista dell'1/6/2026); TIA pubblicata | Supporto e sub-responsabili negli USA (accesso remoto) → **SCC** | Le email di Auth con l'SMTP predefinito passano da un sub-responsabile (Postmark). Con Brevo cambia. Va controllata la versione del DPA in vigore. |
| **Render** (Render Services Inc., USA) | Responsabile (calcolo) | Dati in transito, IP, log | Francoforte | Sì (render.com/dpa) | Certificata **EU-US DPF** dal 6/1/2025 (changelog di Render; **da controllare** sulla lista ufficiale DPF) | La durata dei log su Free non è verificata. Sub-responsabili su render.com/trust. |
| **GitHub** (Microsoft) | Nessun ruolo sui dati degli utenti, se resta così | Nessuno degli utenti; dati dello sviluppatore | USA | Il DPA di GitHub vale per i piani commerciali | — | Repository pubblico: log ed eventuali artefatti pubblici. Non usarlo mai per backup o dati degli utenti. |
| **Expo / EAS** (650 Industries, USA) | Build: nessun dato degli utenti. EAS Update e Observe: **responsabile** | ID d'installazione casuale e IP (EAS Update); eventi di crash (Observe) | USA | Per la pagina trust di Expo, DPA solo per i clienti enterprise; dichiara conformità al **DPF** | DPF | **Incertezza:** senza DPA firmabile sul piano Free, usare Observe con dati degli utenti è debole sul piano dell'art. 28. Va valutato un fornitore con DPA (Sentry ha un DPA self-service, **da verificare**) o niente crash reporting remoto. |
| **Open Food Facts** (associazione francese) | **Nessuno**: Tara riceve dati aperti, non comunica dati degli utenti | Nessuno: il server manda solo il barcode e lo User-Agent di Tara (`products.py:161-175`); OFF vede l'IP di Render | UE | Non serve | — | OFF chiede uno User-Agent nella forma `AppName/Version (ContactEmail)`: oggi `config.py:27` non ha il contatto. Va messo un indirizzo del progetto, **mai** uno dell'utente. Licenza ODbL: attribuzione (RNF-10). |
| **Google (Gemini API)** | Oggi solo traduzione del catalogo: nessun dato personale | Nessuno | — | Per i servizi a pagamento vale il "Data Processing Addendum for Products Where Google is a Data Processor" | SCC e DPF | **Termini in vigore dal 23/03/2026:** "You may use only Paid Services when making API Clients available to users in the European Economic Area"; sui servizi gratuiti "human reviewers may read… your API input and output" e "Do not submit sensitive, confidential, or personal information to the Unpaid Services"; età minima 18 anni. Per le funzioni AI rivolte agli utenti: **piano a pagamento obbligatorio**, che contrasta con il principio "zero costi" (`docs/requisiti.md:312-313`). Questo va scritto nei requisiti. |
| **Anthropic, altri fornitori AI** (`TARA_AI_MODEL`) | Responsabile, se usato per gli utenti | Foto e testo | USA o UE secondo il fornitore | Da verificare caso per caso (DPA commerciale) | SCC o DPF | Criteri: DPA, nessun addestramento sui dati, conservazione zero o minima, regione UE se disponibile. |
| **Ollama in locale** | Nessun trasferimento | — | PC dello sviluppatore | — | — | Ottimo per la fase personale; non scala agli amici senza esporre il PC. |
| **Brevo** (Sendinblue SAS, Francia) | Responsabile (SMTP) | Email e contenuto con il codice | UE (**da verificare**) | Sì, è l'Appendice 3 dei termini | Da verificare nell'informativa di Brevo | Disattivare il tracciamento delle email transazionali; non creare contatti. |
| **Google Play, Apple** | Titolari autonomi per i propri servizi | — | — | — | — | Policy degli store (§10.6). |
| **Health Connect, HealthKit** (futuri) | Sul dispositivo | Passi, peso, sonno | Telefono | — | — | Le policy di Health Connect limitano l'uso e il trasferimento dei dati: dichiarazione d'accesso su Play Console. |

### Barcode verso Open Food Facts: verifica

- Il telefono non chiama OFF: lo prevede l'architettura (`requisiti.md:293`) e il proxy lo realizza (`products.py:1-6` del worktree).
- La richiesta parte da Render con lo User-Agent fisso `Tara/0.1 (progetto personale)` e il solo barcode nel path.
- Nessun token, email o `user_id` viene inoltrato.
- La cache è indicizzata per barcode.

**Esito: nessun dato dell'utente esposto a OFF.** Resta il tema dei log del proxy (§6.1).

### AI: cosa non deve mai uscire verso i fornitori

- email, `user_id` e token, sostituiti da un id di richiesta casuale;
- metadati **EXIF**: GPS, data e modello del telefono. Si rimuovono **sul telefono**: ricodificare l'immagine con `expo-image-manipulator`, ridimensionandola, di norma elimina i metadati, ma **va verificato con un test** su una foto con GPS;
- volti e persone:
  - ritaglio guidato sull'etichetta o sul piatto;
  - avviso nell'interfaccia;
  - in seguito, rilevamento dei volti sul telefono con sfocatura (consigliato);
- **foto progressi** (RNF-12, già previsto);
- storico del diario, peso e target, salvo stretta necessità. Per riconoscere un piatto non servono;
- testo libero o vocale con dati di salute non necessari: inviare solo la frase del pasto.

---

## 9. DPIA (art. 35)

**Criteri WP248, recepiti dal Garante con il provvedimento n. 467 dell'11/10/2018:**

| Criterio | Tara |
|---|---|
| 4. Dati sensibili o di natura molto personale | **Sì** (salute) |
| 1. Valutazione, profilazione o previsione | **Sì, probabilmente**: TDEE adattivo (RF-71), suggerimenti di target (RF-56), avvisi di carenza o eccesso (RF-95) |
| 8. Uso innovativo di tecnologie (AI) | **Sì**, da F3 e F4 (voce, foto) |
| 5. Larga scala | No |
| 3. Monitoraggio sistematico | Incerto: è un automonitoraggio voluto dall'utente |
| 7. Interessati vulnerabili | No, se l'età minima è 18 anni |

**Elenco del Garante (Allegato 1), punto 7:** "Trattamenti effettuati attraverso l'uso di tecnologie innovative, anche con particolari misure di carattere organizzativo (es. IoT; sistemi di intelligenza artificiale; utilizzo di assistenti vocali on-line…; monitoraggi effettuati da dispositivi wearable…) ogniqualvolta ricorra anche almeno un altro dei criteri individuati nel WP 248, rev. 01".

**Conclusioni:**

- Con le funzioni AI (voce RF-100, foto RF-101, etichette RF-13) offerte ad altri e i dati di salute, la DPIA è **obbligatoria** secondo l'elenco del Garante.
- Senza AI ci sono comunque due criteri (dati sensibili e previsione), quindi è **fortemente raccomandata**. Il provvedimento ricorda che l'elenco non è esaustivo e che due criteri indicano un rischio elevato.
- La piccola scala non esenta.
- Costa poco: un documento di 5-10 pagine (descrizione, necessità e proporzionalità, rischi, misure), da fare **prima della F5** e da aggiornare prima della F4.

---

## 10. Normativa nazionale e collegata

### 10.1 Codice privacy (D.Lgs. 196/2003, modificato dal D.Lgs. 101/2018)

| Articolo | Contenuto | Effetto per Tara |
|---|---|---|
| 2-quinquies | 14 anni per il consenso ai servizi della società dell'informazione; informativa chiara per i minori | Proposta: 18 anni o più (§4) |
| 2-septies | Dati genetici, biometrici e di salute trattati con una condizione dell'art. 9.2 **e** nel rispetto delle misure di garanzia del Garante; divieto di diffusione dei dati di salute | **Da verificare** se esistono misure di garanzia applicabili alle app consumer |
| 2-undecies, 2-terdecies, 2-duodecies | Limitazioni dei diritti e diritti delle persone decedute | Marginali |
| 122 | Recepisce l'art. 5.3 ePrivacy | Vedi §10.2 |

Non ho trovato provvedimenti del Garante specifici per le app di fitness e nutrizione consumer. La ricerca è stata limitata, quindi **va ripetuta** prima della pubblicazione.

### 10.2 ePrivacy (Direttiva 2002/58, art. 5.3; art. 122 del Codice; Linee guida cookie del Garante del 10/06/2021; Linee guida EDPB 2/2023)

Accedere o scrivere informazioni sul dispositivo richiede il consenso, salvo che sia **strettamente necessario** al servizio richiesto.

**Esente** perché strettamente necessario:

- sessione;
- database locale;
- catalogo;
- notifiche locali.

**Serve il consenso**, separato e preventivo:

- analytics;
- crash reporting remoto, con id del dispositivo e telemetria;
- tracciamento nelle email.

**Incerto:** l'id d'installazione casuale di EAS Update è probabilmente necessario alla consegna degli aggiornamenti. Va dichiarato.

**Default proposto:** nessun SDK di analytics. Crash reporting solo con l'opzione "Invia rapporti di errore", spenta per default (privacy by default, art. 25.2).

### 10.3 AI Act (Regolamento UE 2024/1689)

**Calendario:**

- l'art. 50 (trasparenza) si applica dal **2/8/2026**;
- l'"Omnibus digitale sull'AI" (Regolamento UE 2026/1744, pubblicato in Gazzetta il 24/7/2026 secondo fonti secondarie, **da verificare su EUR-Lex**) ha rinviato gli obblighi per l'alto rischio al 2/12/2027 e al 2/8/2028;
- per l'art. 50.2 ha concesso fino al 2/12/2026 ai **sistemi già sul mercato prima del 2/8/2026**. I sistemi nuovi si adeguano dal lancio.

**Qualificazione di Tara:**

- **non è un sistema ad alto rischio**: la nutrizione non è nell'Allegato III;
- chi integra un modello di uso generale tramite API e lo mette in servizio con il proprio nome è con buona probabilità **fornitore** del sistema AI (art. 3.3);
- un deployer persona fisica per uso personale è escluso (art. 2.10).

**Obblighi probabili quando le funzioni AI sono offerte ad altri:**

- **art. 50.1:** informare che si interagisce con un sistema AI, se non è evidente. Riguarda il comando vocale (RF-100). Basta un'indicazione chiara.
- **art. 50.2:** marcatura leggibile da macchina dei contenuti sintetici. **Incerto** se le stime strutturate (grammature, componenti) o le trascrizioni delle etichette siano "contenuto testuale sintetico". Ci sono eccezioni per le funzioni di assistenza o che non alterano in modo sostanziale l'input.
  - **Misura economica e coerente con i principi di Tara:** ogni valore stimato porta già una provenienza `estimated` e un flag `is_estimated` (`requisiti.md:349,361`). Basta mostrarlo nell'interfaccia ("Stimato con l'AI") e salvarlo nei dati esportati.
- **art. 4, alfabetizzazione AI:** il testo è stato toccato dall'Omnibus. **Da verificare** nel testo consolidato.

Le linee guida della Commissione sull'art. 50 vanno lette prima della F3 e della F4.

### 10.4 Dispositivo medico (Regolamento UE 2017/745, MDR)

**Definizione (art. 2.1):** un software è dispositivo medico se ha una destinazione d'uso medica: diagnosi, prevenzione, monitoraggio, previsione, prognosi, trattamento o attenuazione di **malattie**.

**Esclusione (considerando 19):** "il software destinato a finalità relative allo stile di vita e al benessere" non è un dispositivo medico. MDCG 2019-11 (rev. 1, 2025) dà l'albero decisionale.

**Tara** registra alimenti, peso e target scelti dall'utente per obiettivi estetici e sportivi: è **stile di vita e benessere**, quindi **con buona probabilità non è un dispositivo medico**.

**Punti di attenzione nella formulazione:**

- **RF-95**, "Avviso di possibile **carenza** o eccesso" (`requisiti.md:242`). "Carenza" richiama una condizione clinica. Formulazione più sicura: "sotto il valore di riferimento LARN per la tua fascia", senza parlare di malattia e senza consigli terapeutici.
- **RF-71 e RF-56** (TDEE adattivo e suggerimenti): restano benessere se non si dichiarano finalità cliniche (obesità, diabete).
- **RF-141 peak week** (carboidrati, sodio, acqua): non riguarda l'MDR, ma è un rischio per la sicurezza. Servono un avviso e il rimando a un professionista.
- **Mai** affermazioni come "previene", "tratta" o "diagnostica", né nell'app né sugli store.

**Va scritta una nota motivata** "Qualificazione MDR" in `docs/privacy/` o in `docs/requisiti.md`. È anche il riferimento per l'avviso richiesto da Google Play.

**Google Play** ha anticipato un aggiornamento della policy "Health and Medical Functionalities" che recepisce elementi della guida MDCG per le app destinate all'UE. **Dettagli e date da verificare** nel Policy Center prima della pubblicazione.

### 10.5 Data Privacy Framework UE-USA

- Decisione di adeguatezza 2023/1795, in vigore.
- Il Tribunale l'ha confermata il 3/9/2025 (T-553/23 *Latombe*).
- L'appello è **pendente** (C-703/25 P).
- Per prudenza conviene preferire fornitori con SCC nel DPA (Supabase le ha), così da non dipendere dal solo DPF (Render, Expo).

### 10.6 Requisiti degli store

**Google Play:**

- **Data safety:** dichiarare
  - "Salute e fitness" (dati di salute e di fitness);
  - "Informazioni personali" (email);
  - "Foto" (se le funzioni AI) e ID dell'app o dell'installazione;
  - scopo: funzionalità dell'app;
  - nessuna condivisione;
  - cifratura in transito;
  - possibilità di chiedere la cancellazione, con il **link web**.
- **Health apps declaration:** obbligatoria per tutte le app, Tara rientra nelle categorie di nutrizione e fitness.
- **Policy "Health Content and Services":**
  - informativa linkata in Play Console **e** nell'app, pubblica, non in PDF;
  - minimizzazione;
  - un'app non regolata come dispositivo medico deve dire nella descrizione che "is not a medical device and does not diagnose, treat, cure, or prevent any medical condition";
  - ricordare di consultare un professionista.
- **Cancellazione dell'account:** in app e via web (§5).
- **Health Connect (RF-113):** dichiarazione d'accesso con motivazione per ogni permesso.

**App Store:**

- privacy nutrition labels: Health & Fitness, Contact Info, User ID; "Data Linked to You"; nessun tracciamento;
- 5.1.1(v): cancellazione dell'account dall'app;
- 5.1.2(vi) e 5.1.3: niente uso dei dati di salute per marketing; niente dati di salute su iCloud;
- 1.4.1: ricordare di consultare un medico e dichiarare la metodologia di eventuali stime;
- privacy manifest (`ios.privacyManifests` in `app.json`) per le API con motivazione obbligatoria.

---

## 11. Documenti mancanti

| Documento | Obbligatorio quando | Contenuto minimo | Dove |
|---|---|---|---|
| Informativa privacy (italiano) | F5 e store (artt. 13-14; Play, Apple) | Titolare e contatto; categorie, compresi i dati di salute; finalità e basi (art. 6.1.b e art. 9.2.a); fornitori e trasferimenti (§8); conservazione (§6); diritti e reclamo al Garante; età; AI e provenienza "stimato"; no marketing né vendita; versione e data | `docs/privacy/informativa.md`, pubblicata a un URL stabile (per esempio GitHub Pages, la Data API resta spenta) |
| Testo del consenso | F5 | Frasi per `health_core`, `ai_processing`, `eval_dataset`, `diagnostics`, con la versione | `docs/privacy/consenso.md` e `src/domain/consent.ts` |
| Registro dei trattamenti (art. 30) | F5 (non esente: dati art. 9) | Una riga per trattamento: account, diario e salute, AI, email, log e sicurezza, backup | `docs/privacy/registro-trattamenti.md` |
| DPIA | Prima della F5; aggiornata prima di F3 e F4 | §9 | `docs/privacy/dpia.md` |
| Procedura per i data breach e relativo registro | F5 | §7.8 | `docs/privacy/data-breach.md` |
| Nota di qualificazione MDR | Prima degli store | §10.4 | `docs/privacy/qualificazione-mdr.md` |
| Elenco dei fornitori con DPA e regioni | F5 | §8, con la data di verifica | `docs/privacy/fornitori.md` |
| Pagina web per la cancellazione | Store | Istruzioni e modulo o email | Insieme all'informativa |
| Testi per gli store | Store | Data safety, dichiarazione Health apps, avviso nella descrizione | `docs/privacy/store.md` |
| Aggiornamento di `docs/requisiti.md` | Subito (regola di `CLAUDE.md`) | RNF-09 anticipato all'architettura (consenso, cancellazione, export), nuovo RNF per la cifratura sul telefono, vincolo "AI a pagamento con DPA per gli utenti SEE" nella riga Modelli AI | Stesso commit delle modifiche |

---

## 12. Tabella delle lacune

Legenda:

- **Tipo A**: architetturale, da fare ora, perché costa poco adesso e molto dopo.
- **Tipo D**: documentale, da fare prima della pubblicazione.
- **Tipo A/D**: entrambe le cose.

| ID | Gravità | Tipo | Lacuna | Norma | Evidenza | Correzione |
|---|---|---|---|---|---|---|
| L1 | **Bloccante** | A | Nessun consenso esplicito registrato e versionato | Art. 9.2.a, 7.1, 7.3 GDPR; art. 2-septies Codice | Nessuna tabella in `schema.ts`; `requisiti.md:267` lo rimanda a F5 | Tabella `consent_record` sul telefono e sul server; `CURRENT_POLICY_VERSION`; passaggio obbligatorio in `_layout.tsx`; revoca nel profilo (Task 4) |
| L2 | **Bloccante** | A | Nessuna cancellazione dell'account; `app_user` non collegato ad `auth.users`; cascata non garantita | Art. 17 GDPR; Google Play account deletion; Apple 5.1.1(v) | `users.py:25-37` (solo GET); `models.py:47-50`; `models.py:145-147` (unica FK con cascata) | `DELETE /v1/me` con Admin API; test di cascata su ogni tabella; registro delle cancellazioni; pagina web (Task 1, 5) |
| L3 | **Bloccante** | A | Tombstone `deleted_at` senza scadenza | Art. 5.1.e, 17 | `schema.ts:65-66` e tutte le tabelle v4-v12 | Purge dopo 30 giorni sul server e sul telefono dopo la sincronizzazione (Task 6) |
| L4 | **Bloccante** | A | "Esci" lascia i dati sul telefono; non esiste la pulizia locale | Art. 17, 32 | `SessionProvider.tsx:56-60`, `profilo.tsx:23-28` | `wipePersonalData` alla cancellazione; opzione "Esci e cancella i dati da questo telefono" (Task 5) |
| L5 | **Bloccante** | A | Nessun export strutturato | Artt. 15, 20; RNF-08 (`requisiti.md:266`) | Nessuna funzione di export in `src/data` | `exportPersonalData` in JSON condiviso dal telefono; poi `GET /v1/me/export` (Task 7) |
| L6 | **Bloccante** (prima della sync) | A | Isolamento solo applicativo: l'API proprietaria scavalca la RLS | Art. 25, 32 | `tests/test_migrations.py:35-37`; `20261106_..._row_level_security.py:3-8` | Ruolo `tara_api`, `FORCE RLS`, policy per `app.user_id`, test cross-utente (Task 8) |
| L7 | **Bloccante** (F5 e store) | D | Mancano informativa, registro, DPIA, procedura breach, testo del consenso | Artt. 13, 30, 33-35; Allegato 1 del Garante, punto 7 | `docs/` non ha una sezione privacy | `docs/privacy/*` (Task 15) |
| L8 | **Bloccante** (per le funzioni AI) | A/D | Piano gratuito di Gemini non utilizzabile per gli utenti SEE; nessun criterio sui fornitori; EXIF e volti | Art. 28, 44 GDPR; termini Gemini API; art. 5.1.c | `requisiti.md:312-313`; `docs/storia/strumenti.md:86` | Elenco dei fornitori ammessi in configurazione (a pagamento, DPA, nessun addestramento, UE); rimozione EXIF sul telefono; nessun identificativo nel payload (Task 12) |
| L9 | **Bloccante** (store) | D | Data safety, dichiarazione Health apps, avviso "non è un dispositivo medico", URL dell'informativa, link per la cancellazione | Policy di Google Play e Apple | Assenti | Task 16 |
| L10 | Importante | A | Sessione in chiaro nel localStorage di SQLite e backup Android attivo | Art. 32 | `supabase.ts:8,27-36`; `app.json:13-22` senza `allowBackup` | SecureStore (chiave AES più testo cifrato, o suddivisione) e `allowBackup: false` (Task 2) |
| L11 | Importante | A | Database SQLite in chiaro | Art. 32, 25 | `app.json:26-31`; `schema.ts:385-399` | SQLCipher con chiave in SecureStore e controllo di `cipher_version` (Task 3) |
| L12 | Importante | A | `sslmode=require` senza verifica del certificato | Art. 32 | `docs/processo.md:222`; `requisiti.md:442` | `verify-full` e CA di Supabase nell'immagine (Task 9) |
| L13 | Importante | A | Access log con IP e path completo | Art. 5.1.c, 32 | `Dockerfile:40` (log predefiniti di uvicorn) | `--no-access-log` e middleware con il template della rotta (Task 10) |
| L14 | Importante | A/D | Backup assenti; il piano futuro rischia artefatti pubblici e cancellazioni non riapplicate | Art. 32.1.c, 17 | `requisiti.md:445`; `handoff.md:13`; repository pubblico (`processo.md:205`) | Dump cifrato, destinazione UE, 30 giorni, prova di ripristino, riapplicazione delle cancellazioni (Task 11) |
| L15 | Importante | D | Accesso amministrativo e MCP di Supabase su produzione: dati di terzi verso un assistente AI | Artt. 5.1.f, 28, 32 | `bootstrap.sql:31-35`; `handoff.md:35` | Regola in `processo.md`; MCP in sola lettura o su un progetto di sviluppo; registro degli accessi (Task 13) |
| L16 | Importante | A/D | Età minima non definita | Art. 8 GDPR; art. 2-quinquies Codice; termini Gemini (18+) | Nessun controllo | Autodichiarazione 18+ nel consenso (Task 4) |
| L17 | Importante | A/D | Riuso delle foto delle etichette come set di valutazione | Art. 5.1.b, 9 | `requisiti.md:399` | Consenso separato `eval_dataset` o solo dati dello sviluppatore; conservazione definita |
| L18 | Importante | D | Trasparenza AI Act sulle stime | Art. 50 AI Act (dal 2/8/2026) | RF-100, RF-101 | Etichetta "Stimato con l'AI" dalla provenienza `estimated`; avviso nel comando vocale |
| L19 | Importante (quando arriverà) | A | Crash reporting e analytics senza consenso né scrubbing | Art. 5.3 ePrivacy; art. 122 Codice; art. 28 | `docs/storia/strumenti.md:38-39,88` | Spento per default, consenso `diagnostics`, `beforeSend` che toglie i dati di salute, fornitore con DPA |
| L20 | Importante (iOS) | A | Database su iCloud | Apple 5.1.3(ii) | Nessuna esclusione | Escludere la cartella dei database dal backup |
| L21 | Consigliato | D | Formulazione "carenza" e peak week | MDR, considerando 19 e art. 2.1; policy Play Health | `requisiti.md:242,212` | Testi neutri, avvisi, nota di qualificazione MDR |
| L22 | Consigliato | A | Limitazione del trattamento non modellata | Art. 18 | — | `app_user.restricted_at`, o procedura manuale documentata |
| L23 | Consigliato | D | Tracciamento nelle email di Brevo e contatti | Art. 5.3 ePrivacy; art. 5.1.c | `handoff.md:27` | Disattivare il tracciamento, nessun contatto salvato |
| L24 | Consigliato | D | User-Agent per OFF senza contatto | Condizioni d'uso dell'API OFF (non privacy degli utenti) | `config.py:27` | `Tara/0.1 (indirizzo del progetto)`, mai quello dell'utente |
| L25 | Consigliato | D | Dati personali dello sviluppatore nel repository pubblico; log pubblici | Art. 5.1.f (buona prassi) | `handoff.md:40,176`; `revisioni.csv` | Mai dati di altri; valutare il repository privato da F5 o nessun dato nei log |
| L26 | Consigliato | A | Audit log di Supabase Auth con IP | Art. 5.1.e | Configurazione di Supabase | Valutare di spegnere la scrittura nel database; documentare la conservazione |

---

## 13. Task implementabili, in ordine

I task 1-11 sono architetturali: vanno fatti prima della sincronizzazione o insieme. I task 12-16 vanno fatti prima di F3, F4 e F5 e degli store. Ogni modifica passa da una PR con un ID di requisito.

**Requisiti da aggiungere a `docs/requisiti.md`** nello stesso commit, per esempio:

- RNF-09 diviso in RNF-09a (consenso), 09b (cancellazione), 09c (export), con fase F1 per l'architettura e F5 per i testi;
- RNF-15 per la cifratura sul telefono.

---

**Task 1: Guardie sullo schema dei dati personali** (A, prerequisito)

- **File da toccare:**
  - `services/api/tests/test_migrations.py`;
  - `apps/mobile/src/data/schema.ts` (esportare `PERSONAL_TABLES`);
  - `apps/mobile/src/data/schema.test.ts`.
- **Test:**
  - `test_every_user_table_cascades_from_app_user`: ogni colonna `user_id` in `public` ha una FK verso `app_user(id)` con `ON DELETE CASCADE`; per `food` è nullable;
  - `test_every_user_table_has_a_policy` (dopo il Task 8);
  - sul telefono, `PERSONAL_TABLES` coincide con l'insieme delle tabelle che hanno una colonna `user_id` (lette da `pragma_table_info`), così una tabella nuova non sfugge a export e pulizia.

---

**Task 2: Sessione in SecureStore e niente backup Android** (A)

- **File da toccare:**
  - `apps/mobile/src/data/supabase.ts`: adattatore di storage;
  - nuovo `src/data/secureSessionStorage.ts`;
  - `app.json`: `"android": { "allowBackup": false }`;
  - `npx expo install expo-secure-store`;
  - `SessionProvider.tsx`: lettura iniziale sincrona;
  - nuova development build.
- **Test:**
  - `secureSessionStorage.test.ts` con un SecureStore finto: scrittura, lettura e cancellazione; nessun valore in chiaro nel localStorage; sessioni oltre 2 KB;
  - `src/config.test.ts`: `app.json` ha `allowBackup === false`;
  - flusso Maestro di accesso invariato.

---

**Task 3: SQLCipher per il database del telefono** (A)

- **File da toccare:**
  - `app.json`: `["expo-sqlite", { "useSQLCipher": true }]`;
  - `src/data/schema.ts`: `initDatabase(db, key)` con `PRAGMA key` come prima istruzione, poi controllo di `PRAGMA cipher_version`;
  - il punto in cui si crea `SQLiteProvider` (`onInit`);
  - nuovo `src/data/dbKey.ts`: chiave di 32 byte da `expo-crypto`, salvata in SecureStore;
  - migrazione una tantum da un database in chiaro: `ATTACH ... KEY` più `sqlcipher_export`.
- **Test:**
  - `schema.test.ts`: con un `SqlDatabase` che registra le chiamate, `PRAGMA key` è la prima istruzione, e senza `cipher_version` `initDatabase` lancia un errore in modalità release. In `node:sqlite` il controllo si salta con un flag di test;
  - prova manuale: il file copiato con `adb` non si apre con `sqlite3`;
  - misura dei tempi di ricerca e di import prima e dopo.

---

**Task 4: Consenso esplicito ed età** (A)

- **File da toccare:**
  - migrazione 15 in `schema.ts` (`consent_record`);
  - nuovi `src/domain/consent.ts`, `src/data/consentStore.ts`, `src/app/consenso.tsx`;
  - `src/app/_layout.tsx`: guardia dopo l'accesso;
  - `profilo.tsx`: "Privacy e consensi" con revoca;
  - backend: modello `ConsentRecord`, migrazione Alembic con RLS e FK con cascata, `POST /v1/me/consents`;
  - `docs/privacy/consenso.md`.
- **Test:**
  - `consent.test.ts`: `needsConsent` per versione mancante, revocata o superata;
  - `consentStore.test.ts`;
  - `test_consents_api.py`: solo l'utente del token, versione obbligatoria;
  - flusso Maestro `consenso.yaml`: dopo l'accesso, senza consenso non si raggiunge Oggi; la casella 18+ è obbligatoria.

---

**Task 5: Cancellazione dell'account** (A)

- **File da toccare:**
  - `services/api/src/tara_api/users.py`: `DELETE /v1/me`;
  - `config.py`: `supabase_secret_key: SecretStr | None`;
  - nuovo `services/api/src/tara_api/supabase_admin.py`: client dell'Admin API con timeout;
  - modello e migrazione `account_deletion (user_id, deleted_at)` con RLS;
  - app: `src/data/privacyStore.ts` (`wipePersonalData`), voce "Elimina account" in `profilo.tsx` con doppia conferma ed export proposto prima;
  - pagina web di richiesta: `docs/privacy/elimina-account.md`, pubblicata;
  - `docs/processo.md`, sezione "Segreti", per la nuova chiave.
- **Test:**
  - `test_users_api.py::test_delete_me_removes_every_personal_row`: crea dati in tutte le tabelle personali, cancella e verifica il conteggio a zero;
  - `test_delete_me_calls_admin_api_once`, con client finto;
  - `test_delete_me_is_idempotent`;
  - `privacyStore.test.ts`: dopo `wipePersonalData` ogni `PERSONAL_TABLES` è vuota per l'utente, mentre le righe di altri utenti e il catalogo restano;
  - flusso Maestro `elimina-account.yaml` con un utente e2e dedicato.

---

**Task 6: Scadenza dei tombstone** (A)

- **File da toccare:**
  - backend: un job di purge, cioè un endpoint interno protetto chiamato da un workflow pianificato, oppure `pg_cron` su Supabase (**da verificare** la disponibilità su Free; in alternativa `keepalive.yml` esteso con un endpoint protetto);
  - telefono: `purgeTombstones(db, userId, olderThan)` dopo una sincronizzazione riuscita, in `src/data/sync*.ts`.
- **Test:**
  - righe con `deleted_at` più vecchio di 30 giorni cancellate, le altre intatte, per ogni tabella personale (usando `PERSONAL_TABLES`).

---

**Task 7: Export dei dati** (A)

- **File da toccare:**
  - `src/data/privacyStore.ts`: `exportPersonalData(db, userId)` restituisce `{ format: 'tara-export', version: 1, exported_at, user: {id, email}, tables: {...} }`;
  - condivisione con `expo-sharing` e `expo-file-system`;
  - voce "Scarica i miei dati" nel profilo;
  - dopo la sincronizzazione: `GET /v1/me/export`.
- **Test:**
  - `privacyStore.test.ts`: l'export contiene ogni tabella di `PERSONAL_TABLES` e nessuna riga di altri utenti;
  - snapshot del formato;
  - le righe eliminate sono escluse.

---

**Task 8: RLS che vale anche per l'API** (A, prima della sincronizzazione)

- **File da toccare:**
  - `infra/supabase/bootstrap.sql`: ruolo `tara_api`, solo LOGIN e DML;
  - migrazione Alembic con policy e `FORCE ROW LEVEL SECURITY` sulle tabelle personali, e `GRANT` a `tara_api`;
  - `services/api/src/tara_api/db/session.py`: sessione autenticata con `SET LOCAL app.user_id`;
  - `docker-compose.yml`: il ruolo anche in locale;
  - `docs/processo.md`: due URL, uno per le migrazioni e uno per l'API.
- **Test:**
  - `test_rls.py::test_policy_user_isolation_blocks_other_users_rows`: con `tara_api` e `app.user_id` di A, una SELECT sulle righe di B restituisce 0 e una INSERT con `user_id` di B fallisce nominando la policy;
  - `test_no_user_setting_sees_nothing`.

---

**Task 9: TLS verificato verso Postgres** (A)

- **File da toccare:**
  - `services/api/Dockerfile`: copia del CA di Supabase;
  - il segreto `TARA_DATABASE_URL` con `sslmode=verify-full&sslrootcert=/app/certs/supabase-ca.crt`;
  - `config.py`: validazione che in `environment=production` l'URL abbia `verify-full`;
  - `docs/processo.md`.
- **Test:**
  - `test_config.py::test_production_requires_verify_full`.

---

**Task 10: Log senza dati personali** (A)

- **File da toccare:**
  - `Dockerfile`: `--no-access-log`;
  - nuovo `services/api/src/tara_api/request_log.py`: middleware con metodo, template della rotta, stato, durata e id di richiesta;
  - `main.py`.
- **Test:**
  - `test_request_log.py`: con `caplog`, una richiesta a `/v1/products/8001234567890?x=1` produce un log con `/v1/products/{barcode}` e senza barcode, query, IP o header `Authorization`.

---

**Task 11: Backup cifrati** (A/D)

- **File da toccare:**
  - nuovo workflow `.github/workflows/backup.yml`, oppure uno script eseguito fuori da GitHub se si vuole evitare il runner pubblico: `pg_dump` del solo schema di Tara, `age -r <chiave pubblica>`, upload su object storage UE con conservazione di 30 giorni, **nessun artefatto né output dei dati nei log**;
  - `docs/processo.md`: procedura di ripristino più riapplicazione di `account_deletion`.
- **Test:**
  - un job che verifica che il file caricato non sia leggibile in chiaro (non inizia con l'intestazione di `pg_dump`);
  - prova di ripristino trimestrale annotata.

---

**Task 12: Gateway AI attento alla privacy** (A, prima di F3 e F4)

- **File da toccare:**
  - `services/api/src/tara_api/ai/*` (nuovo): un payload che accetta solo immagine e testo del pasto, senza identificativi;
  - configurazione `TARA_AI_PROVIDER_ALLOWLIST` con attributi `paid`, `dpa`, `no_training`, `region`;
  - registro dei costi (RNF-06) con `user_id` e costo, **senza** prompt né immagini;
  - app: `src/domain/imagePrep.ts` (ridimensionamento e ricodifica con `expo-image-manipulator`), indicazione "Stimato con l'AI" nell'interfaccia.
- **Test:**
  - `imagePrep.test.ts` con un JPEG con GPS: dopo la preparazione nessun tag EXIF (parser EXIF in Vitest);
  - `test_ai_payload_has_no_identifiers`;
  - `test_disallowed_provider_refuses_to_start` (piano gratuito in produzione).

---

**Task 13: Regole di accesso amministrativo** (D)

- **File da toccare:**
  - `docs/processo.md`, nuova sezione "Accesso ai dati personali": niente interrogazioni di tabelle personali di produzione con strumenti AI; MCP in sola lettura o su un progetto di sviluppo; registro degli accessi in `docs/privacy/accessi.md`;
  - eventuale `.mcp.json` o configurazione MCP con `read_only`.
- **Test:** controllo manuale e revisione nella PR.

---

**Task 14: Esclusione da iCloud** (A, con il primo utente iPhone)

- **File da toccare:** `src/data/` all'apertura del database: flag di esclusione dal backup sulla cartella dei database. **Da verificare** l'API di expo-file-system v58.
- **Test:** prova su un dispositivo iOS con le impostazioni di iCloud; la dimensione del backup dell'app non include il database.

---

**Task 15: Documenti privacy** (D)

- **File da toccare:**
  - `docs/privacy/informativa.md`;
  - `registro-trattamenti.md`;
  - `dpia.md`;
  - `data-breach.md`;
  - `consenso.md`;
  - `fornitori.md`;
  - `qualificazione-mdr.md`;
  - pubblicazione dell'informativa e della pagina di cancellazione a un URL stabile;
  - link nell'app (profilo e passaggio del consenso).
- **Test:**
  - un test sul telefono verifica che `CURRENT_POLICY_VERSION` coincida con la versione indicata in `informativa.md`, così le due cose non divergono;
  - un flusso Maestro apre il link dell'informativa dal profilo.

---

**Task 16: Preparazione per gli store** (D)

- **File da toccare:**
  - `docs/privacy/store.md`: risposte a Data safety, dichiarazione Health apps, nutrition labels;
  - avviso "Tara non è un dispositivo medico…" nella descrizione e in "Informazioni" nell'app;
  - `app.json`: `ios.privacyManifests` quando servirà;
  - testi neutri per RF-95 e RF-141.
- **Test:** checklist nella PR di rilascio, più un test di dominio che vieta parole come "diagnosi", "cura" e "carenza" nei testi degli avvisi.

---

## 14. Conclusioni incerte (da verificare)

1. **Esenzione domestica con gli amici.** Il trattamento è prudenziale, non certo.
2. **Qualificazione come art. 9 di ogni singolo dato.** Per esempio l'acqua: l'approccio scelto è prudenziale.
3. **AI Act:**
   - ruolo di fornitore per uso proprio;
   - applicabilità dell'art. 50.2 alle stime strutturate;
   - stato dell'art. 4 dopo l'Omnibus;
   - numero e data del Regolamento 2026/1744 (fonti secondarie).
4. **Gemini:** se la revisione umana si applica anche agli utenti SEE sul piano gratuito. I termini dicono che le condizioni dei servizi a pagamento valgono "a tutti i servizi" per chi è nello SEE. Resta però il divieto di offrire client agli utenti SEE con i servizi gratuiti.
5. **Fornitori:** durata dei log di Render Free e dell'audit di Supabase Auth; regione dei dati di Brevo; DPA di Expo per i piani non enterprise; certificazione DPF attiva di Render (da controllare su dataprivacyframework.gov).
6. **Visibilità degli artefatti di GitHub Actions** nei repository pubblici.
7. **SQLCipher:** costo in prestazioni sul dispositivo; lettura sincrona di SecureStore su SDK 58; rimozione dei metadati EXIF con `expo-image-manipulator`.
8. **`sslmode=verify-full`** con il session pooler di Supabase.
9. **Misure di garanzia dell'art. 2-septies** del Codice applicabili alle app consumer; eventuali provvedimenti del Garante su app di benessere non trovati.
10. **Policy Google Play** sull'integrazione della guida MDCG: date e contenuto.
11. **IP registrato da uvicorn** dietro il proxy di Render: con `forwarded_allow_ips` predefinito potrebbe essere quello del proxy.

---

## 15. Fonti

**Normativa UE (EUR-Lex):**
- GDPR, Regolamento (UE) 2016/679: https://eur-lex.europa.eu/eli/reg/2016/679/oj
- Direttiva ePrivacy 2002/58/CE: https://eur-lex.europa.eu/eli/dir/2002/58/oj
- AI Act, Regolamento (UE) 2024/1689: https://eur-lex.europa.eu/eli/reg/2024/1689/oj
- MDR, Regolamento (UE) 2017/745 (art. 2.1, considerando 19): https://eur-lex.europa.eu/eli/reg/2017/745/oj
- Decisione di adeguatezza EU-US DPF 2023/1795: https://eur-lex.europa.eu/eli/dec_impl/2023/1795/oj/eng
- Appello C-703/25 P (*Latombe*), comunicazione GUUE: https://eur-lex.europa.eu/eli/C/2025/6610/oj/eng

**Giurisprudenza della Corte di giustizia:**
- C-212/13 *Ryneš*: https://eur-lex.europa.eu/legal-content/IT/TXT/?uri=CELEX:62013CJ0212
- C-101/01 *Lindqvist*: https://eur-lex.europa.eu/legal-content/IT/TXT/?uri=CELEX:62001CJ0101
- C-184/20 *OT*: https://eur-lex.europa.eu/legal-content/IT/TXT/?uri=CELEX:62020CJ0184
- C-21/23 *Lindenapotheke*: https://eur-lex.europa.eu/legal-content/IT/TXT/?uri=CELEX:62023CJ0021
- C-582/14 *Breyer*: https://eur-lex.europa.eu/legal-content/IT/TXT/?uri=CELEX:62014CJ0582

**Omnibus digitale sull'AI** (fonti secondarie, da verificare su EUR-Lex):
- https://www.cuatrecasas.com/en/spain/intellectual-property/art/digital-omnibus-ai-has-been-published
- https://www.orrick.com/en/Insights/2026/07/EU-AI-Act-Update-Digital-Omnibus-Finalizes-8-Compliance-Changes
- https://data.europarl.europa.eu/distribution/doc/TA-10-2026-0198_en.pdf

**Italia:**
- Codice privacy, D.Lgs. 196/2003 (Normattiva): https://www.normattiva.it/uri-res/N2Ls?urn:nir:stato:decreto.legislativo:2003-06-30;196
- Art. 2-quinquies (commento): https://brocardi.it/codice-della-privacy/parte-i/titolo-i/capo-ii/art2quinquies.html
- Garante, provvedimento n. 467 dell'11/10/2018 (elenco DPIA): https://www.garanteprivacy.it/garante/doc.jsp?ID=9058979
- Allegato 1 dello stesso provvedimento: https://www.garanteprivacy.it/garante/doc.jsp?ID=9059358 (testo letto nella GU n. 269 del 19/11/2018)
- Garante, Linee guida cookie e altri strumenti di tracciamento del 10/06/2021: https://www.garanteprivacy.it/home/docweb/-/docweb-display/docweb/9677876
- Garante, notifica dei data breach: https://www.garanteprivacy.it/regolamentoue/databreach
- Garante, minori: https://www.garanteprivacy.it/temi/minori

**EDPB e Commissione:**
- Linee guida 05/2020 sul consenso; 9/2022 sui data breach; 2/2023 sull'art. 5.3 ePrivacy: https://www.edpb.europa.eu/our-work-tools/general-guidance/guidelines-recommendations-best-practices_en
- FAQ EDPB sul DPF per le imprese (v2, 2026): https://www.edpb.europa.eu/system/files/2026-01/edpb_dpf_faq-for-businesses_v2_en.pdf
- MDCG 2019-11, qualificazione del software: https://health.ec.europa.eu/document/download/b45335c5-1679-4c71-a91c-fc7a4d37f12b_en

**Store:**
- Google Play, cancellazione dell'account: https://support.google.com/googleplay/android-developer/answer/13327111
- Google Play, Health apps declaration: https://support.google.com/googleplay/android-developer/answer/14738291
- Google Play, policy Health Content and Services: https://support.google.com/googleplay/android-developer/answer/13996823
- Health Connect, privacy e pubblicazione: https://developer.android.com/health-and-fitness/guides/health-connect/plan/user-privacy e https://developer.android.com/health-and-fitness/health-connect/publish
- Apple, App Review Guidelines (1.4.1, 5.1.1(v), 5.1.2(vi), 5.1.3): https://developer.apple.com/app-store/review/guidelines/
- Apple, cancellazione dell'account: https://developer.apple.com/support/offering-account-deletion-in-your-app

**Fornitori:**
- Supabase DPA: https://supabase.com/legal/dpa
- Supabase, sub-responsabili (1/6/2026): https://supabase.com/legal/subprocessor-list/June-1-2026.pdf
- Supabase, FAQ su residenza e trasferimenti: https://supabase.com/legal/privacy-resources/data-residency-and-transfers-faq
- Supabase, backup: https://supabase.com/docs/guides/platform/backups
- Supabase, audit log di Auth: https://supabase.com/docs/guides/auth/audit-logs
- Supabase, GDPR: https://supabase.com/docs/guides/security/gdpr-compliance
- Render DPA: https://render.com/dpa
- Render, certificazione DPF: https://render.com/changelog/render-achieves-certification-under-the-eu-us-data-privacy-framework
- Render, informativa: https://render.com/privacy
- Expo, informativa: https://expo.dev/privacy
- Expo, trust center: https://expo.dev/trust
- Expo, GDPR: https://docs.expo.dev/regulatory-compliance/gdpr
- Expo, sicurezza (ID di EAS Update): https://expo.dev/security
- Expo SDK 58, expo-sqlite (SQLCipher, `PRAGMA key`): https://docs.expo.dev/versions/v58.0.0/sdk/sqlite/
- Expo SDK 58, expo-secure-store (backup, limiti): https://docs.expo.dev/versions/v58.0.0/sdk/securestore/
- Expo SDK 58, configurazione dell'app (`android.allowBackup`, `ios.privacyManifests`): https://docs.expo.dev/versions/v58.0.0/config/app/
- Gemini API, termini aggiuntivi (in vigore dal 23/03/2026): https://aistudio.google.com/docs/terms (rinvio da https://ai.google.dev/gemini-api/terms)
- Brevo, termini con DPA in Appendice 3: https://www.brevo.com/legal/termsofuse/
- Brevo, informativa: https://www.brevo.com/legal/privacypolicy/
- Brevo, GDPR: https://help.brevo.com/hc/en-us/articles/360001258744
- Open Food Facts, API e User-Agent: https://openfoodfacts.github.io/documentation/docs/Product-Opener/api/
- Open Food Facts, condizioni d'uso: https://support.openfoodfacts.org/help/en-gb/12-api-data-reuse/94-are-there-conditions-to-use-the-api
