# Sincronizzazione, backup e ruolo del database: design

**Stato:** approvata il 5/12/2026. Enrico ha deciso D1–D4 (sezione 9, con le alternative scartate); le scelte segnate **[scelta]** sono state fatte nella stesura, con il loro motivo. Piano: `docs/storia/piani/2026-12-05-sync.md`.

**Riferimenti:** `docs/storia/handoff-f0-f1.md` passo 4; `docs/requisiti.md` (RNF-03, RNF-04, RNF-08, RNF-09a/b/c, modello dati, riga "Dati sul telefono" dell'architettura); `docs/storia/piani/2026-11-28-f1-ripresa.md` Task H; `docs/storia/piani/2026-11-28-privacy-by-design.md`, "Rinviati ad altri piani"; `docs/storia/audit-privacy-2026-11-28.md` Task 1, 4, 6, 7, 8, 11 (lacune L3, L5, L6, L14); `docs/processo.md` "Delivery", "Segreti", "Accesso ai dati personali".

## 1. Perché

Oggi tutti i dati personali di Enrico (diario, piano, target, ricette, pasti salvati, acqua, peso, impostazioni, consenso) vivono solo nel SQLite del telefono. Con P5 quel database sarà anche cifrato: un telefono perso, rotto o reinstallato vuol dire perdere tutto. Il gate della F1 sono due settimane di diari veri, quindi servono prima:

- una **copia sul server** dei dati personali, aggiornata da sola;
- il **ripristino** su un telefono nuovo o reinstallato;
- più telefoni (o telefono ed emulatore) dello stesso utente che **convergono** sugli stessi dati;
- **backup** del database, che Supabase Free non fa;
- un **ruolo del database per l'API** che non possa scavalcare la sicurezza per riga, prima che sul server ci siano dati di salute (audit L6, bloccante prima della sync).

## 2. Obiettivi, non obiettivi, anti-obiettivi

**Obiettivi**
- Tutte le tabelle di `PERSONAL_TABLES` arrivano sul server e tornano su ogni telefono dell'utente.
- L'app resta local-first: si registra offline, la sync gira in sottofondo e non blocca mai l'interfaccia (RNF-02, RNF-03).
- Convergenza deterministica: due telefoni che hanno visto le stesse modifiche hanno gli stessi dati.
- Le regole di dominio del telefono valgono anche sul server, come vincoli del database.
- Backup giornaliero cifrato (RNF-08), export lato server (RNF-09c), consenso registrato lato server (RNF-09a), cancellazione che resta vera anche dopo un ripristino (RNF-09b).

**Non obiettivi**
- Collaborazione tra utenti diversi, condivisione con un coach, app web: il design non le impedisce ma non le costruisce.
- Sync in tempo reale (push dal server, websocket): basta convergere entro minuti.
- Unione campo per campo o CRDT: con un utente solo e pochi dispositivi non ripagano.
- Sincronizzare il catalogo dei generici in questa sede: arriva già come snapshot (`GET /v1/catalog`).

**Anti-obiettivi** (cose che renderebbero la sync un fallimento anche se "funziona")
- Una voce di diario persa o resuscitata dopo l'eliminazione.
- Pasti o tipi di giornata doppi dopo aver installato l'app su un secondo telefono.
- Registrare un alimento che aspetta la rete o il risveglio di Render.
- Un servizio a pagamento come default, o un fornitore nuovo che vede i dati in chiaro.
- Un assistente AI o un log che legge dati personali di produzione.

## 3. Vincoli

- Costo zero: Supabase Free (500 MB di database, nessun backup, pausa dopo 7 giorni senza attività), Render Free (0,1 CPU, 512 MB, si addormenta dopo 15 minuti e si risveglia in 30–90 s), GitHub Actions.
- Data API di Supabase spenta: l'app parla solo con FastAPI. Niente client Supabase sui dati, niente Realtime.
- Ogni tabella nuova attiva la sicurezza per riga (test esistente); migrazioni Alembic rilette a mano, compatibili con l'immagine precedente; nessun `alembic downgrade` in produzione.
- Migrazioni del telefono solo in coda: 15 e 16 sono del consenso, 17 è il barcode (Task E), 18 è riservata a P5 se serve. La sync prende **il primo numero libero al momento dell'implementazione** (probabilmente 19).
- Estensioni e ruoli nuovi su Supabase passano da `infra/supabase/bootstrap.sql`, eseguito da Enrico come `postgres`: il ruolo `tara` non può creare né ruoli né estensioni.
- Nessuna dipendenza nativa nuova solo per la sync: niente NetInfo; bastano `AppState` e i tentativi con attesa crescente.

## 4. Cosa c'è già

**Telefono** (`apps/mobile/src/data/database/schema.ts`):
- 17 tabelle personali in `PERSONAL_TABLES`, nell'ordine figli → genitori, tutte con `user_id`. Un test le tiene allineate allo schema.
- Id UUIDv7 creati sul telefono (`domain/ids.ts`), date `YYYY-MM-DD`, istanti ISO 8601 in millisecondi da `toISOString()`.
- Quasi tutte hanno `updated_at` e `deleted_at` ("già pronto per la sincronizzazione", commento della v4). Eccezioni:
  - `user_setting`: chiave composta `(user_id, key)`, senza `deleted_at`, solo upsert;
  - `recipe`: chiave `food_id`, senza `deleted_at` (una ricetta eliminata è il suo `food` eliminato);
  - `meal_slot`, `day_type`, `day_type_target`, `day_plan`, `day_type_water`: senza `created_at`;
  - `nutrient_value` non ha `user_id` né date: per un alimento personale si cancella e si riscrive a ogni modifica (`foodsStore`), per una ricetta si ricalcola dagli ingredienti senza toccare `updated_at` (`recipesStore.writeValues`).
- Unici parziali su chiavi naturali: `meal_slot_name_once`, `day_type_target_one_per_day`, `day_plan_one_per_day`, `favorite_food_once`, `day_type_water_once`, `weight_entry_one_per_day`, `diary_entry_plan_item_once`. Un trigger impedisce di eliminare l'ultimo tipo di giornata.
- Gli unici `DELETE` veri sono la pulizia (`privacyStore.wipePersonalData`), il catalogo condiviso e i `nutrient_value`: tutto il resto è già tombstone.
- `ensureMealSlots` e `ensureDayTypes` creano i predefiniti alla prima lettura, se l'utente non ha righe attive: su un secondo telefono nascerebbero doppioni.
- `catalogSync` ricalcola le ricette dopo un catalogo nuovo; se il ricalcolo fallisce scrive solo un `console.error` e nessuno lo riprova.
- "Esci e cancella i dati da questo telefono" cancella tutto subito: con la sync, le modifiche non ancora inviate andrebbero perse.

**Backend** (`services/api`):
- Tabelle: `app_user`, `account_deletion`, catalogo (`food`, `food_name`, `nutrient_value`, `nutrient`, `category`). `food.user_id` esiste già, con cascata da `app_user`, ma nessun alimento personale arriva ancora sul server.
- `food` sul server non ha `deleted_at` né `serving_name`; ha invece `serving_size`, `category_code`, `density_g_ml`, `parent_food_id`, che sul telefono mancano o hanno un altro nome (`serving_g`).
- Autenticazione: JWT di Supabase verificati con la JWKS; `ActiveUser` risponde 410 se l'id è in `account_deletion`; `GET /v1/me` crea `app_user`; `DELETE /v1/me` cancella in cascata e poi l'utente di Supabase Auth.
- RLS attiva senza policy su ogni tabella; l'API si collega come `tara`, proprietario, quindi la scavalca (audit L6).
- Pool: 3 connessioni più 2, session pooler di Supabase sulla porta 5432.

## 5. Approcci considerati

### 5.1 Dove e come vivono i dati sul server

| Approccio | Pro | Contro |
| --- | --- | --- |
| **A. Tabelle tipizzate, specchio di quelle del telefono** **[scelta]** | Vincoli di dominio nel database (regola del `CLAUDE.md`); export e funzioni future (AI, coach, F2) leggono tabelle vere; RLS per tabella | Una migrazione Alembic per ogni tabella e colonna nuova del telefono; più codice di validazione |
| B. Un archivio unico `sync_row(user_id, table, id, data jsonb, updated_at, deleted_at, seq)` | Velocissimo da costruire; lo schema del telefono cambia senza migrazioni sul server | Il server non può imporre le regole del Task H né i vincoli; viola "le regole di dominio sono vincoli del database"; export e funzioni future da riscrivere |
| C. Motore di sync esterno (PowerSync, ElectricSQL) | Protocollo già fatto | Fornitore in più che vede i dati di salute; vuole replica logica o la Data API, che è spenta; piani gratuiti con limiti e lock-in |

B e C vanno contro principi già presi (vincoli nel database, fornitori sostituibili, Data API spenta): resta A.

### 5.2 Modello dei conflitti

| Approccio | Pro | Contro |
| --- | --- | --- |
| **Vince l'ultima scrittura per riga, su `updated_at` del telefono** **[già deciso in `requisiti.md`]** | Semplice, già predisposto (`updated_at` ovunque) | Due modifiche concorrenti a campi diversi della stessa riga: una si perde. Con un utente solo è raro |
| Per campo (un `updated_at` per colonna) | Non perde modifiche a campi diversi | Raddoppia le colonne; le voci di diario sono quasi immutabili, non serve |
| CRDT | Unione automatica | Sproporzionato |

### 5.3 Tracciamento delle modifiche sul telefono

| Approccio | Pro | Contro |
| --- | --- | --- |
| **Trigger SQLite che riempiono una coda `sync_outbox`** **[scelta]** | Nessuno store da toccare: ogni scrittura, presente e futura, entra in coda; un test sullo schema verifica che ogni tabella personale abbia i trigger | Trigger da spegnere mentre si applicano le righe scaricate |
| Colonna `dirty` in ogni tabella | Esplicita | Ogni store deve ricordarsi di impostarla; una dimenticanza è una modifica persa in silenzio |
| Soglia su `updated_at` ("invia tutto dopo l'ultimo invio") | Nessuna struttura nuova | Fragile se l'orologio del telefono cambia; le righe scaricate da altri telefoni ripartirebbero |

### 5.4 Quando costruirla (D1, deciso)

Il brief diceva "dopo il gate F1", l'handoff "prima dei diari veri" e "prima della build per il telefono": le due cose si contraddicevano, perché il gate *sono* i diari veri. **Decisione di Enrico:** tutta la sync (server, telefono, backup) si costruisce prima della build per il telefono e del gate F1, così i diari del gate hanno copia e backup dal primo giorno.

## 6. Design

### 6.1 Cosa si sincronizza

Tutte le tabelle di `PERSONAL_TABLES`, con queste regole. Il formato sul filo usa i nomi di colonna del telefono: le righe sono oggetti JSON, i `nutrients_snapshot` oggetti e non stringhe, le date `YYYY-MM-DD`, gli istanti ISO 8601 UTC.

| Tabella | Chiave sul filo | Note |
| --- | --- | --- |
| `meal_slot`, `day_type` | `id` | Genitori; riconciliazione al primo sync (6.8, D2) |
| `day_type_target` | `id` | Unico su `(day_type_id, valid_from)` |
| `day_plan` | `id` | Unico su `(user_id, date)` |
| `day_type_water` | `id` | Unico su `day_type_id` |
| `plan_item`, `diary_entry` | `id` | `diary_entry` unica su `(user_id, date, plan_item_id)` quando confermata dal piano |
| `favorite_food` | `id` | Unico su `(user_id, food_id)`; `food_id` generico o dell'utente |
| `food` | `id` | Solo `user_id` non nullo. Porta con sé `nutrients: [{code, amount_per_100, provenance, confidence}]` se non è una ricetta. `search_text` non viaggia: il telefono lo ricava |
| `recipe` | `food_id` | Nessun `deleted_at`: segue il suo `food` |
| `recipe_item` | `id` | Ingrediente generico o dell'utente (regola del Task H) |
| `saved_meal`, `saved_meal_item` | `id` | `saved_meal_item.user_id` uguale a quello del pasto; `food_id` generico o dell'utente |
| `water_entry` | `id` | |
| `weight_entry` | `id` | Unico su `(user_id, date)` |
| `user_setting` | `key` | Nessun `deleted_at`; vince l'ultima scrittura per chiave |
| `consent_record` | `id` | Solo aggiunte, più `revoked_at` (6.9) |

**[scelta]** I valori delle ricette non viaggiano: ogni telefono li ricalcola dagli ingredienti, come già fa dopo un catalogo nuovo. Altrimenti ogni ricalcolo dopo un catalogo nuovo diventerebbe una scrittura su tutti i telefoni. Sul server una ricetta non ha `nutrient_value`; l'export lo dice.

**[scelta]** Il telefono tiene `serving_g`, il server `serving_size`: la mappatura sta nel livello di sync, non si rinomina nessuna colonna.

**Quantità a pezzi (RF-41, 20/12/2026).** `plan_item`, `diary_entry`, `recipe_item` e `saved_meal_item` hanno due colonne in più, `pieces` (numero > 0) e `piece_name` (testo, solo con `pieces`): come si è inserita la quantità, "2 uova". I grammi restano la verità.
- Sono le sole colonne facoltative del filo (`optional` in `contract.json`). Un'app prima dello schema 19 non le manda: la riga si accetta e le due colonne valgono `NULL`.
- Valgono `NULL` anche se sul server erano piene: chi cambia i grammi da un'app vecchia non lascia "2 uova" accanto a 200 g. La voce allora si mostra in grammi.
- In pull l'app vecchia ignora le colonne che non conosce. `MIN_SCHEMA_VERSION` resta 17.
- Il peso di un pezzo: per un alimento personale è la sua porzione (`serving_g`, `serving_name`); per un generico è una riga di `user_setting` con chiave `piece:<food_id>` e valore `{"g":60,"name":"uovo"}`.
- Un secondo dispositivo con l'app vecchia che rimanda tutto dopo un ripristino del server può azzerare i pezzi anche di righe non modificate, perché a parità di `updated_at` vince l'id del dispositivo più alto; i grammi restano giusti.
- Un server tornato a un'immagine precedente a questa rifiuta le righe dell'app nuova come `invalid`: dopo la build per il telefono si corregge in avanti, non si torna indietro.

**Categoria di Open Food Facts (RF-05, 29/12/2026).** È una riga di `user_setting` con chiave `product_group:<food_id>` e valore JSON: la categoria (`"sweets"`), o `null` se il codice a barre è cambiato e quella di prima non vale più. Si scrive quando si salva un prodotto trovato con il codice a barre. La scelta a mano ha un'altra chiave, `food_group:<food_id>`, e vince sempre. Il codice a barre non viaggia. Un'app precedente conserva la riga e la ignora.

### 6.2 Conflitti: vince l'ultima scrittura per riga

- L'ordine di due versioni della stessa riga è la coppia `(updated_at, origin_device)`, confrontata prima sull'istante e poi sull'id del dispositivo come testo. Telefono e server usano la stessa regola, così anche due scritture nello stesso millisecondo convergono.
- `origin_device` è un UUIDv7 creato alla prima apertura dell'app e salvato in `sync_state`; il server lo salva su ogni riga.
- Un'eliminazione è una scrittura come le altre (`deleted_at` valorizzato, `updated_at` aggiornato): vince se è più recente.
- **[scelta]** Orologio: il server rifiuta una riga con `updated_at` oltre 5 minuti nel futuro (`reason: clock_ahead`). Un telefono con la data sbagliata non vince così per sempre.
- Chiavi naturali sulle tabelle senza figli (`day_type_target`, `day_plan`, `day_type_water`, `favorite_food`, `weight_entry`, `diary_entry` confermata dal piano): due telefoni offline possono creare due righe diverse per la stessa chiave. **[scelta]** Il server le tratta come la stessa riga: vince la più recente, l'altra diventa un tombstone e torna ai telefoni con il pull. Niente id da rimappare, perché nessuno le referenzia.

### 6.3 Il telefono: coda, invio, applicazione

Migrazione nuova (primo numero libero al momento, sezione 3):
- `sync_outbox(user_id, table_name, row_key, queued_at, attempts, last_error)`, chiave `(table_name, row_key)`;
- in `sync_state`: `device_id`, `cursor`, `epoch`, `last_success_at`, `applying`, `recipes_stale`, `initial_pull_done:<user_id>`; dalla F2 anche `reminders_supplements:<user_id>`, i promemoria accesi su questo telefono, e `reminders_planned:<user_id>`, le notifiche programmate (RF-150);
- trigger `AFTER INSERT` e `AFTER UPDATE` su ogni tabella di `PERSONAL_TABLES` che scrivono in `sync_outbox` (`INSERT … ON CONFLICT DO UPDATE SET queued_at = …`), con `WHEN NOT EXISTS (SELECT 1 FROM sync_state WHERE key = 'applying')`;
- su `nutrient_value` i trigger accodano il `food` padre, solo se è personale e non è una ricetta;
- riempimento iniziale: la migrazione accoda tutte le righe personali già presenti, così i diari scritti prima della sync partono al primo invio.

**Invio** (`syncPush`):
1. legge dalla coda le righe dell'utente corrente, in ordine genitori → figli (`PERSONAL_TABLES` al contrario), a lotti di 500;
2. per ogni chiave legge la riga **com'è adesso** (la coda dice cosa è cambiato, non come);
3. dopo la risposta toglie dalla coda solo le voci con lo stesso `queued_at`: una riga modificata durante l'invio resta in coda.
4. Una riga `stale` arriva con la versione del server, che il telefono applica; una `rejected` resta in coda con `last_error` e non si ritenta finché non cambia (6.13).

**Applicazione** di righe scaricate (`syncApply`):
- In una transazione: scrive `applying`, applica, toglie `applying`. Così i trigger tacciono solo per queste righe.
- `PRAGMA defer_foreign_keys = ON`: le chiavi esterne si controllano al commit.
- **[scelta]** Tutte le pagine di un pull si applicano in una transazione sola. Altrimenti un figlio arrivato a pagina 1 con il genitore a pagina 2 farebbe fallire il commit. Un anno di diario sono circa 10.000 righe e qualche MB: sta in memoria.
- Per ogni riga: se è in coda e la versione locale vince (6.2), si salta, perché partirà con il prossimo invio. Altrimenti upsert, e la voce di coda, se c'era, si toglie.
- Se arrivano righe di `food`, `recipe` o `recipe_item`, si imposta `recipes_stale` (6.12).

**Quando** (`useSync`, un solo giro alla volta):
- all'avvio, dopo l'accesso e ogni volta che l'app torna in primo piano;
- 10 secondi dopo l'ultima scrittura locale;
- con "Sincronizza ora" in Impostazioni > Sincronizzazione;
- dopo un errore riprova dopo 30 s, 2, 10 e poi ogni 30 minuti, solo in primo piano.
- La prima richiesta concede 90 s, come il primo download del catalogo, per il risveglio di Render.
- Un giro è: invio di tutta la coda, poi pull fino a `has_more = false`, poi la pulizia dei tombstone locali (6.7).

### 6.4 API

Tutti gli endpoint usano `ActiveUser` (401 senza token, 410 con l'account eliminato) e una sessione con `app.user_id` impostato (6.5).

- **`POST /v1/sync/push`**
  - Corpo: `{device_id, schema_version, changes: [{table, row}]}`, al massimo 500 righe e 1 MB.
  - Risposta: `{results: [{table, key, status: applied|stale|rejected, reason?, row?}]}`.
  - Ogni riga ha il suo `SAVEPOINT`: una riga rifiutata non fa cadere le altre.
  - Il server ignora il `user_id` della riga: la rifiuta se non è quello del token, altrimenti usa quello del token.
- **`GET /v1/sync/pull?since=<seq>&limit=500&device_id=…`**
  - Risposta: `{epoch, changes: [{table, row}], next, has_more, reset}`.
  - Restituisce le righe dell'utente con `server_seq > since`, in ordine di `server_seq`.
  - **[scelta]** Salta le righe la cui ultima scrittura viene dallo stesso `device_id`: niente eco di quello che il telefono ha appena inviato.
  - `reset: true` se `since` è più vecchio dell'ultimo tombstone purgato (6.7) o se `epoch` non è quello del telefono (ripristino da backup, 6.11): il telefono fa la risincronizzazione completa.
- **`GET /v1/me/export`**: il formato `tara-export` versione 1 del telefono, costruito dalle tabelle del server (6.9).
- Codici in più:
  - 403 `Consenso mancante` (6.9); un push con righe di dati rifiutato così salva comunque le sue righe di consenso (una revoca, soprattutto) e nessuna riga di dati; quello del pull porta in `changes` le sole righe `consent_record` dell'utente, senza `next` né `epoch`;
  - 426 `Aggiorna l'app` se `schema_version` è sotto il minimo che il server accetta.
- **[scelta]** Compatibilità: il backend va online prima di ogni build del telefono, quindi conosce sempre almeno le colonne del telefono. Le colonne nuove sul server sono facoltative con un default, quelle tolte seguono le regole delle migrazioni di `processo.md`.
- `GET /v1/me` resta il punto che crea `app_user`. Il push lo crea solo se manca e l'id non è in `account_deletion`, con la stessa istruzione che blocca la riga (6.5).

### 6.5 Schema sul server, sicurezza per riga, ruolo del database

**Tabelle:** una per ogni tabella sincronizzata, con le stesse colonne e gli stessi nomi di vincolo del telefono, e tipi veri:

| Telefono | Server |
| --- | --- |
| id `TEXT` | `uuid` |
| date `TEXT` | `date` |
| istanti `TEXT` | `timestamptz` |
| quantità `REAL` | `numeric`, come il catalogo |
| `nutrients_snapshot` | `jsonb` con `CHECK (jsonb_typeof(...) = 'object')` |

`food` riceve `deleted_at` e `serving_name`.

**Colonne solo del server**, su ogni tabella sincronizzata:
- `server_seq bigint not null`;
- `origin_device uuid not null`;
- `received_at timestamptz default now()`;
- indice `(user_id, server_seq)`.

**Cursore senza buchi.** `app_user.sync_seq bigint`: il push fa `UPDATE app_user SET sync_seq = sync_seq + n WHERE id = :uid RETURNING sync_seq` e assegna i numeri dentro quell'intervallo. L'`UPDATE` blocca la riga dell'utente, quindi:
- i push dello stesso utente vanno in fila e i numeri arrivano al commit in ordine: un pull non salta mai una riga committata dopo;
- `DELETE /v1/me` aspetta il push in corso, oppure il push trova la riga sparita e risponde 410.

**Integrità:**
- `user_id` con FK verso `app_user(id) ON DELETE CASCADE` su ogni tabella (test dell'audit `test_every_user_table_cascades_from_app_user`).
- Figlio → genitore con FK composte `(parent_id, user_id) → parent(id, user_id)`, `DEFERRABLE INITIALLY DEFERRED`, su un `UNIQUE (id, user_id)` del genitore. Così `saved_meal_item.user_id` uguale a quello del pasto è un vincolo, e lo stesso vale per `diary_entry → meal_slot`, `plan_item → day_type/meal_slot`, `recipe_item → recipe`, `day_type_target/day_plan/day_type_water → day_type`, `recipe → food`.
- Alimento generico o dell'utente (`recipe_item.ingredient_food_id`, `saved_meal_item.food_id`, `favorite_food.food_id`): trigger di vincolo `food_ref_allowed` su INSERT e UPDATE della colonna. Controlla che esista un `food` con quell'id e `user_id IS NULL OR user_id = NEW.user_id`. Lo stesso controllo gira anche nell'API, per rispondere `rejected` riga per riga.
- `diary_entry.food_id` e `plan_item.food_id` restano senza controllo, come sul telefono: la voce porta la sua copia (principio 7).
- Gli unici parziali del telefono esistono identici sul server.
- **[scelta]** Il trigger "ultimo tipo di giornata" non va sul server: due telefoni che eliminano due tipi diversi convergerebbero a zero tipi, e `ensureDayTypes` li ricreerebbe. È accettabile e più semplice di un rifiuto che il telefono non saprebbe spiegare.

**Ruolo `tara_api`** (audit Task 8, handoff "ruolo senza permessi sullo schema"):
- Creato da `bootstrap.sql` (Enrico, come `postgres`): `LOGIN`, nessun oggetto di proprietà, `USAGE` su `public` ed `extensions`.
- Una migrazione, eseguita da `tara` che possiede le tabelle, concede:
  - `SELECT` sul catalogo;
  - DML sulle tabelle personali;
  - `SELECT, INSERT` su `account_deletion`;
  - `SELECT, INSERT, UPDATE, DELETE` su `app_user`.
- Policy per tabella, `TO tara_api`: `USING/WITH CHECK (user_id = current_setting('app.user_id', true)::uuid)`. Sui casi particolari:
  - `food`: lettura di `user_id IS NULL OR user_id = …`, scrittura solo dei propri;
  - `nutrient_value`: attraverso il `food`;
  - `app_user`: `id = …`;
  - catalogo: lettura libera.
- Senza `app.user_id` non si vede nessuna riga personale (`test_no_user_setting_sees_nothing`).
- **[scelta]** `ENABLE` e non `FORCE ROW LEVEL SECURITY`, a differenza dell'audit. `tara_api` non è proprietario, quindi le policy lo vincolano già. `FORCE` vincolerebbe anche `tara`: le migrazioni, `catalog_load`, la pulizia globale e soprattutto `pg_dump` si fermerebbero ("query would be affected by row-level security policy"). Le cascate delle FK non sono soggette alla RLS, quindi `DELETE /v1/me` funziona con `tara_api`.
- **Sessione:** una dipendenza `UserSession` apre la transazione, esegue `SELECT set_config('app.user_id', :id, true)` (cioè `SET LOCAL`), poi controlla `account_deletion`. Gli endpoint pubblici del catalogo usano una sessione senza utente e vedono solo i generici.
- **Segreti e passi di Enrico:**
  - `TARA_DATABASE_URL` su Render diventa l'URL di `tara_api`;
  - le migrazioni del CD usano un segreto nuovo, `TARA_MIGRATIONS_DATABASE_URL` (ruolo `tara`);
  - `db_role.py` impara `--role tara_api`;
  - in locale e in CI il ruolo nasce dall'init del docker-compose, e i test girano con entrambi i ruoli.
  - L'ordine di passaggio va scritto nel piano (prima il ruolo e i permessi, poi il segreto di Render, infine il CD), per non lasciare mai l'API senza connessione.

### 6.6 Regole del Task H, tutte coperte

| Regola | Dove |
| --- | --- |
| Ingredienti e voci dei pasti salvati: solo generici o alimenti dello stesso utente | Trigger `food_ref_allowed` più il controllo dell'API (6.5) |
| `saved_meal_item.user_id` uguale a quello del pasto | FK composta (6.5) |
| Nuovo tentativo del ricalcolo delle ricette | `recipes_stale` (6.12) |
| Pasti predefiniti creati su due telefoni | 6.8 (D2) |

### 6.7 Tombstone e loro scadenza (audit L3, Task 6)

- **[scelta]** I tombstone vivono 30 giorni, sul server e sul telefono, come dice l'audit.
- **Server:** a ogni push e pull l'API elimina i tombstone più vecchi di 30 giorni dell'utente (con `tara_api`, sotto RLS). Una volta al giorno il workflow del backup fa la stessa pulizia per tutti gli utenti, come `tara`. Un genitore con figli vivi non si cancella. `app_user.purged_seq` ricorda il `server_seq` più alto purgato.
- **Telefono:** dopo un giro riuscito toglie i tombstone più vecchi di 30 giorni che non sono in coda, nell'ordine di `PERSONAL_TABLES`.
- **Telefono rimasto offline più di 30 giorni:** il suo `cursor` è sotto `purged_seq` e il pull risponde `reset`. Il telefono:
  1. invia la coda;
  2. scarica tutto da zero;
  3. toglie le righe sincronizzabili dell'utente che il server non ha e che non sono in coda.

  Così un'eliminazione fatta altrove non resuscita.

### 6.8 Pasti e tipi di giornata predefiniti su due telefoni (D2, deciso)

Il caso vero è un telefono nuovo o reinstallato: `ensureMealSlots` crea Colazione…Cena con id nuovi prima che arrivino quelli del server, e dopo il pull ci sono due "Colazione". Peggio: l'unico `meal_slot_name_once` farebbe fallire l'applicazione del pull. Lo stesso vale per Allenamento e Riposo, che però non hanno un vincolo sul nome.

**Decisione di Enrico:** prima il ripristino, poi i predefiniti, più l'unione per nome:
1. **Prima il pull, poi i predefiniti.** Su un telefono senza `initial_pull_done:<user_id>`, `ensureMealSlots` ed `ensureDayTypes` aspettano il primo pull, che è anche il ripristino. Concedono fino a 90 s, il risveglio di Render, mentre Oggi mostra "Recupero i tuoi dati…". Senza rete, o se il server non ha niente, creano i predefiniti come oggi.
2. **Unione per nome al primo pull.** Se il telefono ha già pasti o tipi propri (offline al primo avvio, o dati di prima della sync), per ogni pasto o tipo locale con lo stesso nome di uno del server:
   - riscrive sul telefono i figli (`diary_entry`, `plan_item`, `day_type_target`, `day_plan`, `day_type_water`) verso l'id del server;
   - elimina quello locale;
   - accoda i figli riscritti.

   Quelli senza corrispettivo partono come nuovi. Tutto in una transazione, una volta sola per utente e telefono.
3. **Dopo il primo pull**, due pasti attivi con lo stesso nome creati offline su due telefoni: il secondo che arriva viene rinominato "Spuntino (2)" dal telefono che lo riceve, e la modifica riparte. Il vincolo del nome resta vero e niente si perde.

**Aggiornamento del 20/12/2026:** il tipo di giornata predefinito è uno solo, «Ogni giorno» (RF-50), e l'unione per nome non lo riconosce più davanti ad «Allenamento» e «Riposo» già sul server. Prima dell'unione, se il server ha dei tipi (`settleDayTypes`):
- i predefiniti del telefono mai usati (anche la coppia delle versioni vecchie) si tolgono del tutto, senza essere mai partiti. Usato vuol dire: rinominato, con un target, con l'acqua o con una voce del piano. Un giorno assegnato conta solo se il telefono aveva altri tipi: con uno solo l'assegnazione la scrive Oggi, alla prima voce del giorno;
- quelli usati o aggiunti a mano restano, ma dopo i tipi del server, così il primo tipo resta quello ripristinato;
- con un tipo solo sul telefono, i giorni assegnati qui che il server ha già si tolgono, con la loro coda: li aveva scritti Oggi, e quello del server può essere una scelta dell'utente.

Dopo il primo pull non si toglie più niente: se un telefono con l'app vecchia, partito offline, manda i suoi «Allenamento» e «Riposo» a un account che ha già «Ogni giorno», i tipi sono tre e quelli in più si eliminano dal Piano. **Limite accettato:** «Allenamento» e «Ogni giorno» hanno tutti e due la posizione 0 e a parità decide l'id, cioè l'istante di creazione. Se il telefono vecchio aveva creato i suoi prima, «Allenamento» diventa il primo tipo e vale per i giorni senza assegnazione, finché non lo si elimina; i giorni con voci già aperti in Oggi hanno il loro tipo fissato e non cambiano.

La scelta implicita di `plan_foods` (gli alimenti nel piano accesi per chi li aveva già, RF-130) si scrive con `updated_at` 1970-01-01: è una riga valida per il contratto, e perde contro qualunque scelta esplicita, anche più vecchia e arrivata dopo.

### 6.9 Consenso ed export lato server (audit Task 4 e 7)

- `consent_record` si sincronizza come le altre tabelle, ma il server accetta solo righe nuove e, su quelle esistenti, il passaggio di `revoked_at` da nullo a valorizzato, o da un istante a uno più recente. Tutto il resto è `rejected`, anche un `revoked_at` precedente o di nuovo nullo. **Aggiunta del 22/12/2026:** la revoca più recente serve quando un telefono revoca una riga che un altro ha già revocato prima di dare un consenso nuovo: vale anche per quel consenso, quindi deve arrivare a tutti. Per il server il consenso nuovo resta attivo (guarda solo se c'è una riga non revocata), quindi accetta ancora le modifiche del giro in cui quel telefono riceve la revoca. Allineare il server alla regola del telefono è un seguito: un'app precedente alla #138 con l'orologio indietro resterebbe ferma al 403 senza richiedere il consenso.
- **[scelta]** Il server rifiuta con 403 `Consenso mancante` push e pull di dati di salute se l'utente non ha un consenso `health_data` attivo. Il telefono invia le righe di consenso per prime, in una richiesta a parte che il server accetta sempre: così un telefono che ha appena acconsentito offline non si blocca, e una revoca arriva al server anche se poi i dati vengono rifiutati.
- **Revoca verso gli altri telefoni (aggiunta del 22/12/2026) [scelta].** Se la revoca chiude tutte le righe, gli altri telefoni ricevono 403 e senza altro non saprebbero perché. Il 403 del pull porta quindi tutte le righe `consent_record` dell'utente, anche quelle già viste o dello stesso dispositivo, e nient'altro.
  - Resta un 403 e non una pagina con meno righe: dopo un `reset` o uno scarto il telefono prende la pagina come lo stato completo e toglierebbe tutto ciò che manca, e al primo giro segnerebbe il ripristino come fatto. Un'app più vecchia ignora il corpo e si comporta come prima.
  - Il telefono applica quelle righe e si ferma con `consent`: cursore, `epoch` e segno del primo pull non cambiano. Se il 403 arriva già all'invio, chiede le righe con un pull.
  - Dopo ogni giro l'app rilegge il consenso: se è stato revocato torna alla schermata del consenso.
  - Al primo giro (6.8), dopo il pull il telefono ricontrolla il consenso prima di inviare il resto della coda.
- Export e cancellazione restano sempre permessi.
- **[scelta]** Su un telefono nuovo la schermata del consenso compare di nuovo, prima del ripristino: il consenso resta una scelta fatta su quel telefono, con la sua `app_version`. Il server ne avrà due righe, ed è corretto.
- **Revoca (D4, deciso):** la sync si ferma (403 `Consenso mancante` a push e pull, che porta solo le righe di consenso) e i dati già sul server restano intatti finché l'utente non riconcede il consenso o elimina l'account; l'app propone già export ed eliminazione. Nessun job di cancellazione. Va fatta rileggere al professionista dell'informativa (F5).
- **`GET /v1/me/export`**:
  - stesso formato del telefono (`format: tara-export`, `version: 1`, `tables` con i nomi del telefono);
  - senza tombstone né colonne del server, `nutrients` dentro `food`;
  - risposta in streaming;
  - serve quando il telefono non c'è più;
  - un test confronta le chiavi con quelle dell'export del telefono, sullo stesso contratto (6.14).

### 6.10 Cancellazione dell'account

- `DELETE /v1/me` resta com'è: la cascata da `app_user` porta via anche tutte le tabelle nuove, e il test dell'audit lo verifica per ognuna.
- Un altro telefono dell'utente riceve 410 al push o al pull. Cancella i dati dal telefono (`wipePersonalData`, coda compresa), esce e dice "Il tuo account è stato eliminato". Le modifiche ancora in coda si perdono, ed è voluto.
- Un push contemporaneo alla cancellazione non può ricreare l'utente (6.5).
- Dopo un ripristino da backup la cancellazione si riapplica (6.11).

### 6.11 Backup e ripristino (RNF-08, audit Task 11, L14; D3, deciso)

**Meccanismo** (vale per ogni destinazione):
- `pg_dump --format=custom --no-owner` dello schema `public` come `tara`, una volta al giorno;
- cifrato con `age -r <chiave pubblica>`: la pubblica sta nel repository, la privata solo da Enrico (gestore di password più una copia offline);
- mai il dump in chiaro su disco, negli artefatti o nei log;
- conservazione 30 giorni;
- un passo verifica che il file caricato non cominci con l'intestazione di `pg_dump` (`PGDMP`);
- poi la pulizia globale dei tombstone (6.7).

**Ripristino**, scritto in `processo.md`:
1. `age -d`, poi `pg_restore` su un progetto nuovo o svuotato;
2. `DELETE FROM app_user WHERE id IN (SELECT user_id FROM account_deletion)`;
3. se lo schema `auth` è intatto, `… OR id NOT IN (SELECT id FROM auth.users)`, così si riapplicano anche le cancellazioni successive al dump;
4. **nuovo `epoch`** in una tabella `sync_meta`. Con un epoch diverso il pull risponde `reset` e ogni telefono riaccoda **tutte** le sue righe, poi riscarica. Le modifiche delle ultime 24 ore, che il dump non ha ma i telefoni sì, tornano sul server.

Prova di ripristino trimestrale sul Postgres del docker-compose, annotata.

**Destinazione (decisione di Enrico):** un bucket S3 compatibile nell'UE, nel piano gratuito (fino a 10 GB), scritto ogni notte da un workflow pianificato di GitHub Actions (`.github/workflows/backup.yml`) con una chiave di sola scrittura. Il bucket, la regola di conservazione a 30 giorni e la chiave li crea Enrico nel pannello del fornitore; il fornitore entra in `docs/privacy/fornitori.md`. **Da verificare** nel piano, prima di scegliere il fornitore: richiesta della carta di credito, regione UE, chiavi limitate alla sola scrittura, regole di scadenza degli oggetti.

### 6.12 Ricalcolo delle ricette con nuovo tentativo

- `recipes_stale = 1` in `sync_state` prima di ogni ricalcolo dovuto a un catalogo nuovo o a righe scaricate; torna a 0 solo dopo un ricalcolo riuscito.
- All'avvio e dopo ogni giro di sync, se vale 1, `refreshRecipeValues` riparte.
- Si sostituisce il `console.error` di `catalogSync`. Test: un ricalcolo che fallisce lascia il flag, quello dopo lo spegne.

### 6.13 Uscire, offline, stato visibile

- **"Esci e cancella i dati da questo telefono" con modifiche in coda:** prima prova un giro di sync. Se la coda resta piena: "3 modifiche non sono ancora sul server. Se esci adesso le perdi." con "Riprova" ed "Esci lo stesso". "Esci" senza cancellare tiene coda e dati.
- **Impostazioni, riga "Sincronizzazione"** **[scelta, forma da `docs/design.md`]**, con i testi:
  - "Tutto salvato · 10:42";
  - "3 modifiche da inviare";
  - "Non riuscita, riprovo tra poco";
  - "1 modifica non accettata dal server" (apre il dettaglio con il motivo e "Scarta la modifica").

  Nessun indicatore in Oggi: la sync non deve farsi notare.
- **Offline:** tutto come oggi. La coda cresce e parte al ritorno della rete.

### 6.14 Strategia di test

**Contratto condiviso:**
- `services/api/tests/fixtures/sync/contract.json` elenca tabelle, chiavi e colonne sul filo, con righe d'esempio per tabella.
- Un test vitest verifica che lo schema del telefono e `PERSONAL_TABLES` corrispondano al contratto.
- Un test pytest verifica che lo facciano i modelli Pydantic e le tabelle del server.
- Una colonna aggiunta da una parte sola fa fallire la CI.

**Backend** (pytest sul Postgres del docker-compose, con `tara` e `tara_api`):
- andata e ritorno di ogni tabella: push, pull, valori identici;
- vince l'ultima scrittura: più recente `applied`, più vecchia `stale` con la riga del server, pareggio deciso da `origin_device`, `clock_ahead`;
- chiavi naturali: due id per lo stesso giorno, ne resta vivo uno su ogni lato;
- cursore: paginazione; due push concorrenti dello stesso utente senza buchi, con due thread; niente eco;
- RLS con `tara_api`: SELECT sulle righe di un altro utente restituisce 0; INSERT con il `user_id` di un altro fallisce **nominando la policy**; nessuna riga senza `app.user_id`;
- vincoli nominati: `food_ref_allowed`, le FK composte (per esempio `fk_saved_meal_item_saved_meal_user`), gli unici parziali;
- consenso: 403 senza consenso; consenso nello stesso lotto; revoca secondo D4; consenso solo in aggiunta;
- 410 dopo `DELETE /v1/me`; push concorrente alla cancellazione; cascata su ogni tabella; policy su ogni tabella;
- tombstone purgati a 30 giorni; `reset` sotto `purged_seq` e con `epoch` diverso;
- export: formato, nessuna riga di altri, nessun tombstone;
- `test_models_match_migrations` resta verde.

**Telefono** (vitest con `node:sqlite`):
- ogni tabella di `PERSONAL_TABLES` ha i trigger, letti dallo schema;
- ogni scrittura degli store finisce in coda;
- durante l'applicazione la coda non cresce;
- l'applicazione segue la stessa regola di precedenza, salta le righe locali più recenti e rispetta le FK con le pagine fuori ordine;
- una riga modificata durante l'invio resta in coda;
- unione per nome al primo pull: figli riscritti, nessun doppione;
- reset; pulizia dei tombstone; `recipes_stale`;
- 410 cancella ed esce;
- logica dell'uscita con coda piena.

**E2E (Maestro, sull'emulatore con il lock):** registra una voce, aspetta "Tutto salvato", "Esci e cancella", rientra: Oggi mostra la stessa voce e cinque pasti, non dieci. Due dispositivi veri non si provano in e2e: li coprono i test sopra.

**Postman/Newman nel CD:** solo i 401 degli endpoint nuovi, perché il job non ha segreti.

### 6.15 Costi e limiti del piano gratuito

**Dimensioni:**
- Una voce di diario con lo snapshot pesa circa 1 KB con gli indici.
- 20 voci al giorno fanno circa 7 MB l'anno per utente; tutto il resto è trascurabile.
- Dieci amici per un anno: circa 100 MB, contro i 500 MB di Supabase Free, catalogo compreso.

**Traffico:**
- Un giro di sync tipico è sotto i 10 kB.
- Il ripristino completo di un anno è di qualche MB, compresso con gzip dal middleware esistente.
- Ben sotto i limiti di banda di Supabase e Render (valori esatti **da verificare**: è un controllo del piano).

**Render:**
- Ogni sync dopo 15 minuti di silenzio sveglia il servizio, con 30–90 s di attesa in sottofondo.
- Le ore gratuite del mese bastano per un servizio sempre attivo.

**Connessioni:** `tara_api` è un utente del pooler separato da `tara`, quindi migrazioni e backup non tolgono connessioni all'API.

**Backup:** con il catalogo, il dump compresso è di qualche decina di MB; 30 copie restano sotto i 10 GB gratuiti delle destinazioni di D3.

**GitHub Actions:** minuti illimitati sul repository pubblico. Rischio: i workflow pianificati si sospendono dopo 60 giorni senza commit, come il keepalive.

**`pg_cron`** non serve: la pulizia gira nell'API e nel workflow del backup.

### 6.16 Requisiti da aggiornare (con il piano, stesso commit)

- RNF-03: dettaglio della coda, del ripristino e dell'uscita con modifiche in coda.
- RNF-08: destinazione e conservazione del backup (D3).
- RNF-09a: comportamento del server alla revoca (D4).
- Roadmap: la sincronizzazione entra nella F1 prima della build per il telefono e del gate (D1).
- Modello dati: colonne del server (`server_seq`, `origin_device`, `received_at`), `food.deleted_at` e `serving_name`, `app_user.sync_seq` e `purged_seq`, `sync_meta`.
- "Questioni aperte": chiudere "Livello di supporto offline già nell'MVP"; aggiornare la nota sul ruolo dell'API.
- `processo.md`: due URL del database, ruolo `tara_api`, backup e ripristino, `TARA_MIGRATIONS_DATABASE_URL`; "Accesso ai dati personali" elenca le tabelle nuove.

## 7. Ordine di consegna proposto (dettaglio nel piano)

1. **Server:** ruolo `tara_api`, policy, sessione con `app.user_id`, test cross-utente. Un passo di Enrico per `bootstrap.sql` e i segreti.
2. **Server:** tabelle personali, contratto, `push`/`pull`/`export`, consenso, tombstone.
3. **Telefono:** migrazione con coda e trigger, invio, applicazione, `useSync`, riga nel Profilo, uscita protetta, `recipes_stale`.
4. **Telefono:** primo pull prima dei predefiniti e unione per nome (D2), reset, e2e del ripristino.
5. **Backup:** workflow, chiave age, destinazione (D3), procedura di ripristino provata.

Ogni passo è una PR con CI verde; il passo 1 si può unire da solo, perché non cambia niente per l'app.

## 8. Lasciato a chi costruisce

- Nomi esatti di moduli e funzioni, struttura dei modelli Pydantic (unione discriminata per `table`).
- Limiti precisi dei lotti (500 righe e 1 MB sono il punto di partenza).
- Copy definitivo dei messaggi, dentro le regole di `docs/design.md`.
- Ordine delle migrazioni Alembic, purché ognuna funzioni con l'immagine precedente.

## 9. Decisioni di Enrico (5/12/2026)

Tutte e quattro le opzioni raccomandate. Le alternative scartate restano qui come traccia.

- **D1, quando:** tutta la sync prima della build per il telefono e del gate F1. Scartate: solo copia e ripristino prima del gate (risparmia poco, perché il ripristino è già un pull da zero); tutto dopo il gate con un export manuale come unica copia (un telefono perso durante il gate cancellerebbe i diari).
- **D2, predefiniti su due telefoni:** prima il ripristino, poi i predefiniti, più l'unione per nome (6.8). Scartate: "il primo telefono vince" (la domanda può far perdere dati); id derivati per i predefiniti (riscrittura degli id esistenti, un nome cambiato su due telefoni ne perde uno in silenzio).
- **D3, backup:** bucket S3 compatibile nell'UE, gratuito, scritto ogni notte da GitHub Actions, dump cifrato con `age`, conservazione 30 giorni; bucket e chiave di sola scrittura li crea Enrico (6.11). Scartati: script sul PC (gira solo a PC acceso); Supabase Pro (a pagamento).
- **D4, revoca del consenso:** sync ferma (403), dati intatti sul server finché l'utente riconcede o elimina l'account (6.9). Scartate: cancellazione automatica dopo 30 giorni (job e avviso in più); cancellazione immediata (una revoca per sbaglio perde il backup).
- **RLS con `ENABLE` e non `FORCE`** (6.5): accettato, salvo problemi trovati nella revisione del piano.
