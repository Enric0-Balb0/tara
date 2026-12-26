# Privacy by design: consenso, export, cancellazione, sicurezza dei dati

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** predisporre ora l'architettura per il GDPR, i dati di salute dell'art. 9, il Codice privacy e le regole degli store. Così aprire Tara ad amici o store non richiederà di rifare il modello dati, l'accesso o il backend.

**Architecture:**
- **Telefono:** tutto il lavoro passa da un elenco unico delle tabelle personali, `PERSONAL_TABLES`, da cui dipendono export, pulizia e futura scadenza dei tombstone. Un test lo tiene allineato allo schema.
- **Consenso:** è un record versionato sul telefono (migrazione 15) e blocca l'app dopo l'accesso finché manca.
- **Backend:** la cancellazione dell'account passa da `DELETE /v1/me`, con l'Admin API di Supabase.
- **Dopo, con la development build e la sincronizzazione:** le parti che richiedono moduli nativi (cifratura, condivisione dei file) entrano con la development build del Task G del piano di ripresa; quelle che toccano il server personale entrano con la sincronizzazione.

**Tech Stack:** Expo SDK 58, expo-sqlite (STRICT, `user_version`), vitest + `node:sqlite`, Maestro; FastAPI, SQLAlchemy, Alembic, httpx2, pytest.

**Spec:** `docs/storia/audit-privacy-2026-11-28.md`: lacune L1–L26 e task 1–16 dell'audit. Contesto: `docs/requisiti.md` (RNF-08, RNF-09), `CLAUDE.md`, `docs/processo.md` ("Segreti"). **Non è un parere legale:** i testi dell'informativa vanno fatti rileggere a un professionista prima di aprire l'app ad altri.

## Global Constraints

- **Dati personali:** dieta, peso, acqua, tipi di giornata, target, ricette e pasti si trattano tutti come dati di salute (art. 9), per prudenza.
- **Dati nell'app:** ogni tabella personale ha `user_id`; ogni lettura e scrittura filtra per utente e `deleted_at`.
- **Testi:** in italiano, chiari e senza gergo legale nell'interfaccia; gli articoli di legge stanno solo nei documenti.
- **Consenso:** "health_data" obbligatorio, insieme alla dichiarazione di avere almeno 18 anni. Revocabile dal Profilo; la revoca blocca l'uso finché non si riconcede, e propone export ed eliminazione.
- **Versione dell'informativa:** `CURRENT_POLICY_VERSION = '2026-11-28'`, uguale alla riga `Versione: 2026-11-28` di `docs/privacy/informativa.md`.
- **Segreti:** la chiave segreta di Supabase (Admin API) non va mai nell'app, nel repository o in chat. Vive come `TARA_SUPABASE_SECRET_KEY` nelle variabili di Render, impostata da Enrico.
- **Migrazioni:** migrazioni nuove solo in coda. Telefono: la 15 è `consent_record`, la 16 è `consent_record.app_version`, il barcode del piano di ripresa diventa la 17. Backend: Alembic riletta a mano, RLS su ogni tabella nuova (lo verifica un test).
- **Processo:** Conventional Commits in inglese senza trailer AI; PR con il modello del repository; CI ed e2e verdi prima del merge.
- **Requisiti nello stesso commit del codice:**
  - RNF-09 diventa RNF-09a (consenso), RNF-09b (cancellazione) e RNF-09c (export), con fase F1 per l'architettura e F5 per i testi definitivi;
  - nuovo RNF-15 per la cifratura sul telefono;
  - nuovo RNF-16 per i log senza dati personali.

## Review Focus

- **Consenso revocato o informativa nuova:** chi ha il consenso della versione vecchia torna alla schermata del consenso, ma non perde dati.
- **Pulizia del telefono con più account:** "Esci e cancella i dati da questo telefono" toglie solo le righe dell'utente uscito. Il catalogo dei generici e le righe di un altro utente restano.
- **Cancellazione dell'account a metà:** se l'Admin API fallisce dopo la cancellazione dei dati, una seconda chiamata completa senza errore (idempotenza). Il telefono si pulisce solo dopo una risposta 204.
- **Export di un utente con molte righe:** export completo, nessuna riga di altri utenti, righe eliminate escluse, formato stabile.
- **Log:** una richiesta con barcode, query o token non lascia né barcode, né IP, né header `Authorization` nei log.

---

## Task P1: Tabelle personali, export e pulizia del telefono

**Files:**
- Modify: `apps/mobile/src/data/schema.ts`: esporta `PERSONAL_TABLES: readonly string[]`, le tabelle con `user_id`.
- Create: `apps/mobile/src/data/privacyStore.ts`, `apps/mobile/src/data/privacyStore.test.ts`.
- Modify: `apps/mobile/src/data/schema.test.ts`, `apps/mobile/src/app/profilo.tsx`, `apps/mobile/src/data/SessionProvider.tsx`.
- Modify: `docs/requisiti.md` (RNF-09a/b/c, RNF-15, RNF-16).

**Interfaces:**
- Produces:
  - `PERSONAL_TABLES`;
  - `exportPersonalData(db: SqlDatabase, userId: string, now: Date): Promise<PersonalExport>`, dove `PersonalExport = { format: 'tara-export'; version: 1; exported_at: string; user_id: string; tables: Record<string, Record<string, unknown>[]> }`;
  - `wipePersonalData(db: SqlDatabase, userId: string): Promise<void>`;
  - `signOut({ wipe }: { wipe: boolean })` in `SessionProvider`.

- [ ] **Step 1: Test che falliscono.**
  - `schema.test.ts › PERSONAL_TABLES coincide con le tabelle che hanno user_id`: legge `sqlite_master` e `pragma_table_info` su un database migrato.
  - `privacyStore.test.ts`:
    - `export contiene ogni tabella personale e nessuna riga di altri utenti`;
    - `export esclude le righe con deleted_at`;
    - `export ha format tara-export versione 1` (snapshot delle chiavi);
    - `wipe svuota le tabelle personali dell'utente e lascia catalogo e altri utenti`;
    - `wipe rispetta le chiavi esterne`: ordine figli → genitori dentro `withTransactionAsync`.
- [ ] **Step 2:** `npx vitest run src/data/schema.test.ts src/data/privacyStore.test.ts` → FAIL.
- [ ] **Step 3: Implementazione.** `PERSONAL_TABLES` è una costante scritta a mano; il test la confronta con lo schema. Dove una tabella dipende da un'altra, l'ordine dell'array è quello della pulizia.
- [ ] **Step 4: Profilo.** Sotto "Esci", un pulsante secondario "Esci e cancella i dati da questo telefono". Ha una conferma che dice cosa si perde se i dati non sono sincronizzati, poi chiama `signOut({ wipe: true })`. "Esci" resta com'è.
- [ ] **Step 5:** `npm run typecheck`, `npm run lint`, `npm run test:coverage` → verdi. Commit `feat(mobile): list personal tables and wipe or export them per user`.

## Task P2: Consenso esplicito, età e informativa v1

**Files:**
- Modify: `apps/mobile/src/data/schema.ts`, aggiungendo la migrazione 15:
  ```sql
  consent_record(id TEXT PK, user_id TEXT NOT NULL, purpose TEXT NOT NULL CHECK (purpose IN ('health_data')), policy_version TEXT NOT NULL, age_confirmed INTEGER NOT NULL CHECK (age_confirmed IN (0,1)), granted_at TEXT NOT NULL, revoked_at TEXT, created_at, updated_at, deleted_at) STRICT
  ```
  con il vincolo `consent_health_needs_age` (`purpose <> 'health_data' OR age_confirmed = 1`). Aggiungi `consent_record` a `PERSONAL_TABLES`.
- Create: `src/domain/consent.ts` (+test), `src/data/consentStore.ts` (+test), `src/app/consenso.tsx`, `src/app/privacy.tsx`.
- Modify: `src/app/_layout.tsx`, che dopo l'accesso fa da guardia e rimanda a `/consenso`; `src/app/profilo.tsx`, con la voce "Privacy e consensi".
- Create: `docs/privacy/informativa.md` (prima riga `Versione: 2026-11-28`), `docs/privacy/consenso.md`.
- Create: `.maestro/consenso.yaml`.

**Interfaces:**
- Consumes: `PERSONAL_TABLES` (P1); `exportPersonalData` e `wipePersonalData` (P1), usati dalla schermata della revoca.
- Produces:
  - `CURRENT_POLICY_VERSION`;
  - `needsConsent(latest: ConsentRow | null, version: string): boolean`;
  - `grantConsent(db, userId, now)`;
  - `revokeConsent(db, userId, now)`;
  - `latestConsent(db, userId)`.

- [ ] **Step 1: Test che falliscono.**
  - `consent.test.ts`: `needsConsent` vale true senza record, con un record revocato o con una versione diversa da `CURRENT_POLICY_VERSION`, e false con un record valido.
  - `consentStore.test.ts`:
    - grant e revoke scrivono le righe, con `updated_at`;
    - il vincolo `consent_health_needs_age` rifiuta `age_confirmed = 0`;
    - l'utente B non vede il consenso di A.
  - `schema.test.ts`: la migrazione 14 → 15 conserva i dati.
  - Test di coerenza: `CURRENT_POLICY_VERSION` è uguale alla riga `Versione:` di `docs/privacy/informativa.md`, letta con `fs` nel test.
- [ ] **Step 2:** vitest → FAIL. **Step 3:** implementazione.
- [ ] **Step 4: Schermata `/consenso`.**
  - Contenuto: titolo "I tuoi dati", poi tre frasi:
    - cosa tiene Tara: diario, peso, acqua, obiettivi;
    - che si tratta di dati di salute, usati solo per far funzionare l'app;
    - dove stanno: sul telefono e, con la sincronizzazione, nell'UE.
  - Link "Leggi l'informativa": apre `docs/privacy/informativa.md` dal repository GitHub, finché non c'è un URL stabile (Task P6).
  - Due caselle obbligatorie:
    - "Acconsento al trattamento dei miei dati di salute per usare Tara";
    - "Ho almeno 18 anni".
  - Pulsante "Continua", attivo solo con entrambe le caselle.
  - Il rifiuto porta a "Esci".
- [ ] **Step 5: Schermata `/privacy`.**
  - Stato del consenso, con data e versione.
  - "Revoca il consenso", con conferma; dopo la revoca si torna a `/consenso`.
  - "Scarica i miei dati": porta a P5 e oggi dice "Arriva con il prossimo aggiornamento".
  - "Elimina l'account": porta a P3.
- [ ] **Step 6: Maestro.**
  - Il flusso di accesso dei test e2e (`subflows/accesso` o equivalente) accetta il consenso: tutti i flussi passano da lì.
  - `consenso.yaml`:
    - senza le due caselle "Continua" è disabilitato;
    - con le caselle si arriva a Oggi;
    - Profilo → Privacy → Revoca → si torna alla schermata del consenso.
- [ ] **Step 7:** typecheck, lint e coverage verdi. Commit `feat(mobile): ask explicit consent for health data with age check`.

## Task P3: Cancellazione dell'account

**Files:**
- Modify: `services/api/src/tara_api/config.py`, aggiungendo `supabase_secret_key: SecretStr | None = None` (env `TARA_SUPABASE_SECRET_KEY`) e `supabase_url`.
- Create: `services/api/src/tara_api/supabase_admin.py`, con `delete_auth_user(user_id: UUID) -> None`. È un client httpx2 iniettabile, con timeout di 5 s. Un 404 dell'Admin API conta come già cancellato.
- Modify: `services/api/src/tara_api/users.py`, aggiungendo `DELETE /v1/me` → 204. Prima cancella le righe personali (oggi `app_user` e i `food` dell'utente, in cascata) dentro una transazione, poi chiama l'Admin API.
- Create: migrazione Alembic `account_deletion(user_id UUID PK, deleted_at timestamptz NOT NULL)` con RLS, che resta per riapplicare le cancellazioni dopo il ripristino di un backup. Aggiorna anche il modello.
- Create: `services/api/tests/test_account_deletion.py`.
- Modify: app `src/app/privacy.tsx`, con "Elimina l'account": doppia conferma, la seconda chiede di scrivere "ELIMINA"; poi `DELETE /v1/me`, `wipePersonalData` e uscita. Nuova funzione `deleteAccount` nel client API esistente dell'app, con un test.
- Modify: `docs/processo.md`, "Segreti": `TARA_SUPABASE_SECRET_KEY`.

**Interfaces:**
- Consumes: `wipePersonalData` (P1), `/privacy` (P2).
- Produces: `DELETE /v1/me`, che risponde 204, 401 senza token e 503 "Cancellazione non configurata" se manca la chiave.

- [ ] **Step 1: Test che falliscono.**
  - `test_delete_me_removes_every_personal_row`: crea `app_user` e un `food` personale; dopo la DELETE entrambi i conteggi sono 0, mentre i generici restano.
  - `test_delete_me_calls_admin_api_once`, con un client finto.
  - `test_delete_me_is_idempotent`: il secondo DELETE risponde 204.
  - `test_delete_me_without_key_returns_503_and_deletes_nothing`.
  - `test_delete_me_requires_auth`.
  - `test_account_deletion_is_recorded`.
  - `test_admin_api_failure_returns_503_after_data_removed`.
  - Test RLS sulla tabella nuova, come quelli esistenti in `test_migrations.py`.
- [ ] **Step 2:** `uv run pytest tests/test_account_deletion.py` → FAIL. **Step 3:** implementazione e migrazione riletta a mano.
- [ ] **Step 4: App.** Test di `deleteAccount`:
  - un 204 → pulizia del telefono e uscita;
  - un errore → nessuna pulizia, e il messaggio "Non è stato possibile eliminare l'account, riprova".
- [ ] **Step 5:** ruff, format, mypy e pytest; typecheck, lint e coverage. Tutto verde. Commit `feat(api): delete the account with its data and auth user` e `feat(mobile): delete the account from the privacy screen`.
- [ ] **Step 6, Enrico:** imposta `TARA_SUPABASE_SECRET_KEY` e `TARA_SUPABASE_URL` nelle variabili di Render. Fino ad allora l'endpoint risponde 503 e l'app lo dice. Niente Maestro, perché cancellerebbe l'utente e2e.

## Task P4: Log senza dati personali e TLS verso Postgres

**Files:**
- Modify: `services/api/Dockerfile`, con `--no-access-log` nel CMD di uvicorn. Il CA di Supabase va in `/app/certs/supabase-ca.crt`, scaricato dalla documentazione di Supabase e messo nel repository in `services/api/certs/`.
- Create: `services/api/src/tara_api/request_log.py`. È un middleware che registra metodo, template della rotta (`/v1/products/{barcode}`), stato, durata in ms e id di richiesta. Non registra IP, query, header né corpo.
- Modify: `services/api/src/tara_api/main.py`, `services/api/src/tara_api/config.py`. Se `environment == 'production'` e l'URL del database non ha `sslmode=verify-full`, registra un **warning** all'avvio. Non lo rende un errore finché Enrico non ha cambiato il segreto.
- Test: `services/api/tests/test_request_log.py`, `tests/test_config.py`.

- [ ] **Step 1: Test che falliscono.**
  - `test_log_uses_route_template_without_barcode_or_query`: una richiesta a `/v1/products/8001234567890?x=1` produce un record con `/v1/products/{barcode}` e senza `8001234567890` né `x=1`.
  - `test_log_has_no_authorization_or_ip`.
  - `test_unknown_route_logs_without_raw_path`: logga `<non trovato>`.
  - `test_production_warns_without_verify_full`.
- [ ] **Step 2–4:** FAIL → implementazione → PASS. Build Docker in locale, `python -c "import tara_api.main"` nell'immagine.
- [ ] **Step 5:** commit `feat(api): log requests without personal data`.
- [ ] **Step 6, Enrico:** dopo il merge, provare `sslmode=verify-full&sslrootcert=/app/certs/supabase-ca.crt` sul session pooler. Se funziona, aggiornare il segreto con `python -m tara_api.db_role`, che va esteso per scriverlo, e Render. Il warning sparisce.

## Task P5: Sicurezza sul telefono (con la development build, Task G del piano di ripresa)

**Files:**
- Install: `npx expo install expo-secure-store expo-crypto expo-file-system expo-sharing`.
- Modify: `app.json`:
  - `android.allowBackup: false`;
  - plugin `["expo-sqlite", { "useSQLCipher": true }]`.
- Create: `src/data/secureSessionStorage.ts` (+test con un SecureStore finto). Adattatore di storage per Supabase: una chiave AES casuale sta in SecureStore e la sessione cifrata nel localStorage, così si supera il limite di 2 KB di SecureStore.
- Create: `src/data/dbKey.ts`: chiave da 32 byte da `expo-crypto`, salvata in SecureStore.
- Modify: `src/data/schema.ts`:
  - `initDatabase(db, key?)` esegue `PRAGMA key` come prima istruzione;
  - in release verifica `PRAGMA cipher_version`, che non deve essere vuoto;
  - in `node:sqlite` il controllo si salta;
  - migrazione una tantum da un database in chiaro (`ATTACH … KEY` + `sqlcipher_export`).
- Modify: `src/app/privacy.tsx`: "Scarica i miei dati" scrive `exportPersonalData` in un file JSON e lo condivide con `expo-sharing`.
- Test:
  - `src/config.test.ts`: `allowBackup === false` e plugin SQLCipher attivo;
  - `schema.test.ts`: `PRAGMA key` è la prima istruzione e manca senza chiave;
  - prova manuale: il file `tara.db` copiato con `adb` non si apre con `sqlite3`.

- [ ] **Step 1–4:** test → FAIL → implementazione → PASS.
- [ ] **Step 5:** misurare i tempi di ricerca e di import del catalogo prima e dopo SQLCipher, e annotarli nel report.
- [ ] **Step 6:** entra nella stessa development build di barcode e immagine (Task G). Suite e2e completa, poi commit `feat(mobile): encrypt the local database and the session`.

## Task P6: Documenti e regole (D)

**Files** (crea):
- `docs/privacy/registro-trattamenti.md`;
- `docs/privacy/dpia.md`: bozza. Diventa obbligatoria con le funzioni AI (elenco del Garante, punto 7);
- `docs/privacy/data-breach.md`;
- `docs/privacy/fornitori.md`: Supabase, Render, GitHub, Expo, Open Food Facts, Brevo e i futuri fornitori AI, con DPA, regione e trasferimenti;
- `docs/privacy/qualificazione-mdr.md`;
- `docs/privacy/README.md`: indice e "non è un parere legale".

Modifica `docs/processo.md` con una nuova sezione "Accesso ai dati personali". Regole:
- nessuna interrogazione delle tabelle personali di produzione con strumenti AI;
- l'MCP di Supabase solo in sola lettura o su un progetto di sviluppo;
- un registro degli accessi.

- [ ] **Step 1:** scrivere i documenti a partire dalle sezioni 3, 6, 7.8, 8, 9 e 10 dell'audit; segnare come "da verificare" le conclusioni incerte della sezione 14.
- [ ] **Step 2:** commit `docs: add privacy records, DPIA draft and breach procedure`.

## Rinviati ad altri piani (con il riferimento all'audit)

- **Sincronizzazione (passo 4, Task H del piano di ripresa).**
  - Ruolo `tara_api` con `FORCE ROW LEVEL SECURITY` e policy per `app.user_id`, più test tra utenti diversi (audit, Task 8, L6).
  - Tabelle personali sul server con cascata da `app_user`, più `test_every_user_table_cascades_from_app_user` (Task 1).
  - `consent_record` e `GET /v1/me/export` sul server (Task 4 e 7).
  - Scadenza dei tombstone dopo 30 giorni, sul server e sul telefono (Task 6, L3).
  - Backup cifrati nell'UE (Task 11, L14). Lo storage lo crea Enrico.
- **F3/F4 (funzioni AI).** Gateway AI con elenco dei fornitori ammessi, foto senza EXIF, indicazione "Stimato con l'AI" (Task 12, L8, L17, L18) e DPIA definitiva.
- **Rilascio sugli store.** Data safety, Health apps, avviso "non è un dispositivo medico" (Task 16, L9, L21) ed esclusione da iCloud (Task 14).
