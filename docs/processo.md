# Processo di sviluppo

Tara ha un solo sviluppatore ma segue il processo di un team: ogni modifica passa da un branch, una pull request e una CI verde, e `main` resta sempre rilasciabile. Le regole sono applicate da strumenti (hook git, CI, ruleset di GitHub), non dalla buona volontà.

## Flusso di una modifica

1. **Requisito.** Si parte da un ID di `docs/requisiti.md` (RF-xx, RNF-xx) o da una issue aperta con il modello *Funzione*. Se la modifica cambia un requisito, `docs/requisiti.md` si aggiorna nella stessa PR.
2. **Branch** da `main` aggiornato: `feat/<id-requisito>-<breve>` per le funzioni (es. `feat/rf-03-schema-catalogo`), `fix/<breve>` (con l'ID del requisito se c'è), `hotfix/<breve>`, `docs/<breve>`, `ci/<breve>`, `build/<breve>`, `chore/<breve>`. Quale usare dipende dal [tipo di lavoro](#nomi-e-tipi-di-lavoro).
3. **Commit piccoli** in Conventional Commits; gli hook locali controllano formato, segreti e messaggio prima del commit, type check e test prima del push.
4. **Pull request** con il modello del repository: requisiti coinvolti, come è stata verificata, compromessi, Definition of Done.
5. **Merge squash** su `main` solo con CI verde: il titolo della PR diventa il commit su `main`, la storia resta lineare e il branch si cancella.
6. **Delivery**: con la CI verde su `main`, il workflow CD pubblica l'immagine del backend (vedi [Delivery](#delivery)).

## Conventional Commits

Formato: `tipo(scope): descrizione`, **in inglese**, all'imperativo (*add*, *fix*, *update*), senza punto finale, al massimo 72 caratteri; il corpo, anch'esso in inglese, spiega il perché. Il titolo della PR segue le stesse regole, perché con lo squash diventa il commit su `main`; la descrizione della PR resta in italiano, come il resto della documentazione. Un cambiamento incompatibile aggiunge `!` dopo lo scope e una riga `BREAKING CHANGE:` nel corpo.

| Tipo | Quando |
| --- | --- |
| `feat` | Nuova funzione per l'utente |
| `fix` | Correzione di un bug |
| `docs` | Solo documentazione |
| `refactor` | Ristrutturazione senza cambi di comportamento |
| `perf` | Miglioramento di prestazioni |
| `test` | Solo test |
| `build` | Build, dipendenze, Docker |
| `ci` | Workflow di CI/CD |
| `chore` | Manutenzione che non tocca codice di prodotto |
| `revert` | Annulla un commit precedente |

Scope ammessi: `mobile`, `api`, `catalog`, `infra`, `ci`, `deps`, `deps-dev`, `docs`; lo scope è facoltativo. Esempi: `feat(api): add full-text search for generic foods`, `fix(mobile): accept decimal comma in the gram keypad`, `chore(deps): bump fastapi`.

## Quality gate

| Controllo | pre-commit | pre-push | CI |
| --- | --- | --- | --- |
| Igiene dei file (spazi, fine riga LF, YAML/TOML/JSON validi, file grandi, chiavi private) | ✓ | | ✓ |
| Segreti con gitleaks | file in stage | | storia completa |
| Workflow GitHub con actionlint | ✓ | | ✓ |
| Messaggio del commit / titolo della PR in Conventional Commits | commit-msg | | titolo PR |
| Python: ruff check e ruff format | ✓ | | ✓ |
| Python: mypy `strict` | | ✓ | ✓ |
| Python: pytest con coverage di ramo ≥ 80%, con i test di integrazione su Postgres | | ✓ | ✓ |
| Backend: migrazioni reversibili e allineate ai modelli ORM | | ✓ | ✓ |
| Mobile: TypeScript `strict` (`tsc --noEmit`) | | ✓ | ✓ |
| Mobile: ESLint con zero warning | | ✓ | ✓ |
| Mobile: Vitest con coverage ≥ 80% su `src/domain` | | ✓ | ✓ |
| Mobile: `expo-doctor` (versioni compatibili con l'SDK) | | | ✓ solo se cambiano le dipendenze dell'app; ogni giorno su `main` (`expo.yml`), che apre una issue invece di bloccare |
| Backend: build dell'immagine Docker e smoke test di `/health` | | | ✓ |

Nelle PR la CI esegue solo i job dei pacchetti modificati; su `main` esegue sempre tutto. Il job **CI passata** riassume l'esito di tutti gli altri ed è l'unico controllo da rendere obbligatorio, insieme a **Titolo Conventional Commits**.

Le soglie di coverage si alzano, non si abbassano: una PR che scende sotto soglia aggiunge test, non cambia il numero.

`expo-doctor` confronta il lockfile con le ultime patch pubblicate da Expo, quindi può fallire senza che il nostro codice cambi. Per questo come gate gira solo quando una PR tocca le dipendenze dell'app; il controllo giornaliero su `main` apre la issue "Dipendenze Expo da aggiornare" con il comando `npx expo install --fix`.

### CI in locale con VS Code

Aprire `tara.code-workspace` (*File → Open Workspace from File*): ogni pacchetto è una cartella del workspace con il suo ambiente, quindi test, type check e lint usano le versioni dei lockfile, come in CI. Al primo avvio VS Code propone le estensioni consigliate (`.vscode/extensions.json`).

- **Barra Testing**: i test pytest di backend e catalogo (estensione Python) e i test Vitest dell'app (estensione Vitest), da lanciare uno per uno, per file o tutti, anche in debug o con la coverage. I test del backend richiedono il Postgres acceso (task *Database: avvia Postgres*): se manca, la sessione si ferma subito con il comando per avviarlo.
- **Task** (*Terminal → Run Task*):

| Task | Cosa fa |
| --- | --- |
| **CI locale completa** | Tutti i passi qui sotto in sequenza: è anche il *test task* predefinito (*Tasks: Run Test Task*) |
| Database: avvia Postgres | `docker compose up -d --wait db`, serve ai test del backend |
| Igiene, lint e formattazione | Hook pre-commit su tutti i file |
| Tipi e test di tutti i pacchetti | Hook pre-push: mypy, pytest, tsc, ESLint, Vitest, con coverage |
| App: expo-doctor | Dipendenze compatibili con l'SDK Expo |
| Backend: immagine Docker e /health | `scripts/smoke-api-image.mjs`, lo stesso script del job di CI |
| App: test E2E (Maestro) | Fuori dalla CI locale: richiede emulatore e dev server |

Restano solo in GitHub la scansione dei segreti sulla storia completa e il controllo del titolo della PR; l'estensione GitHub Actions mostra in VS Code l'esito della CI remota.

## Definition of Done

Una modifica è finita quando:

- il titolo della PR rispetta Conventional Commits;
- i test sono scritti insieme al codice e la coverage resta sopra la soglia;
- type check, lint e test sono verdi in locale e in CI;
- `docs/requisiti.md` è aggiornato se cambia un requisito o una decisione;
- le migrazioni del database sono reversibili e testate;
- prompt e schemi dei modelli AI sono versionati e passati dagli eval;
- il diff non contiene segreti, dati personali o file grezzi.

## Dipendenze

- **Lockfile sempre committati**: `apps/mobile/package-lock.json`, `services/api/uv.lock`, `pipelines/catalog/uv.lock`. La CI installa con `npm ci` e `uv sync --locked`, che falliscono se il lockfile non corrisponde al manifest.
- **Aggiungere una dipendenza**: nell'app `npx expo install <pacchetto>` (sceglie la versione compatibile con l'SDK; per gli strumenti di sviluppo `npx expo install <pacchetto> -- --save-dev`); in Python `uv add <pacchetto>` o `uv add --dev <pacchetto>`. Mai `pip install` dentro i progetti.
- **Aggiornamenti**: Dependabot apre ogni lunedì una PR raggruppata per ecosistema (npm, uv, Docker, GitHub Actions). Per l'app propone solo patch: le versioni dell'SDK Expo, di React e di React Native si cambiano con `npx expo install --fix` o con l'upgrade di SDK.
- **Vulnerabilità note accettate** (al 19/12/2026, dopo la #122): `npm audit` segnala solo vulnerabilità *moderate* in dipendenze transitive, `css-what` (tramite `react-native-svg`) e `minimatch` (tramite `@expo/fingerprint`). Le uniche correzioni proposte sono versioni vecchie e incompatibili di `react-native-svg` ed Expo, quindi non applicabili; per questo `npm audit` non è un gate. Da ricontrollare a ogni SDK.

## Versioni

**App** (decisione di Enrico del 27/12/2026, «Per fase»):

- La versione è `0.<fase>.<APK>`: `0.2.1` è il primo APK della F2 con questa regola. L'ultimo numero sale a ogni APK dato a Enrico; con la F3 si riparte da `0.3.1`; alla pubblicazione è `1.0.0`. Gli APK fino al 27/12/2026 sono tutti `0.1.0`.
- **Chi e quando:** il numero lo alza l'ultima PR prima di un APK, mai un commit diretto su `main`. Se nessuna PR in coda lo ha fatto, la chat di Rilascio apre una PR `build(mobile): bump the app to 0.2.2`.
- **Dove:** in `app.json`; `package.json` e `package-lock.json` lo ripetono (`npm version 0.2.2 --no-git-tag-version` in `apps/mobile`). Un test fallisce se non sono uguali.
- Il `versionCode` di Android non si scrive: lo ricava `plugins/withAppVersion.js` (`0.2.1` → 201, `1.0.0` → 10000). Cresce sempre, quindi un APK vecchio non si installa più sopra uno nuovo. Gli ultimi due numeri arrivano al massimo a 99.
- In fondo a Impostazioni c'è «Versione 0.2.1» con «27/12/2026 · 9257f50» sotto: versione, giorno della build e commit. «con modifiche» dopo il commit vuol dire che il codice non era tutto salvato in git: un APK così non si dà a Enrico. Giorno e commit li passano gli script di build con `TARA_BUILD_DATE` e `TARA_BUILD_COMMIT`; senza, resta solo la versione.

**Backend e pipeline:**

- SemVer `0.x` finché non c'è un rilascio stabile, in `pyproject.toml`. Non seguono il numero dell'app.
- L'immagine del backend è identificata dallo SHA del commit; `latest` punta all'ultima build verde di `main`.
- Non c'è ancora un changelog, né tag o release: la storia è nei titoli dei commit su `main`.

## Delivery

**Backend (attivo).** `.github/workflows/cd.yml` parte quando la CI su `main` finisce verde e pubblica `ghcr.io/enric0-balb0/tara-api` con i tag `<sha>` e `latest`. L'immagine è la stessa che la CI ha già avviato e verificato, e porta il suo commit in `/health` (`release`).

L'API gira su Render Free a Francoforte, all'indirizzo https://tara-api-eu.onrender.com, e il database su Supabase Free (scelte e limiti in `docs/requisiti.md`). Dopo la pubblicazione dell'immagine, sempre in `cd.yml`:

1. **Deploy API su Render** controlla che i segreti `TARA_MIGRATIONS_DATABASE_URL` e `RENDER_DEPLOY_HOOK_URL` non siano vuoti, applica le migrazioni con `alembic upgrade head` dalla stessa immagine appena pubblicata, verso il *session pooler* di Supabase con il ruolo `tara` (il segreto entra nel container come `TARA_DATABASE_URL`, che è il nome che legge l'app), e chiama il deploy hook di Render con l'immagine `<sha>`. Poi aspetta fino a 10 minuti che `/health` riporti quella `release` e controlla `/ready`; altrimenti il job fallisce.
2. **Collezione Postman online** lancia Newman sull'API appena distribuita, con l'ambiente `services/api/postman/render.postman_environment.json`. Gira in un job senza segreti, perché esegue codice npm di terze parti.

Il deploy si rilancia da *Actions → CD → Re-run jobs* sull'ultimo run. Per distribuire a mano uno SHA precedente: pagina del servizio su Render → *Manual Deploy* → *Deploy an existing image*, con `ghcr.io/enric0-balb0/tara-api:<sha>`.

`keepalive.yml` chiama `/ready` alle 5:41 e alle 17:41 UTC, con nuovi tentativi per il risveglio di Render: senza attività per 7 giorni Supabase Free mette in pausa il progetto. GitHub avvia i workflow pianificati anche con 7 ore di ritardo (dal 9 al 14/11: 11 ping su 11 riusciti, nessuno all'orario scritto). Il margine resta ampio, perché basta un ping a settimana. Sul repository pubblico GitHub sospende i workflow pianificati dopo 60 giorni senza commit: allora si riattiva da *Actions → Ping del backend → Enable workflow*. Un ping fallito arriva per email a chi ha modificato per ultimo il workflow.

Oltre che in questa pagina, l'indirizzo dell'API compare in quattro file: `cd.yml`, `keepalive.yml`, `apps/mobile/eas.json` (profili `preview` e `production`, imposto https da `src/config.test.ts`) e l'ambiente Postman di Render. Se il servizio viene ricreato, vanno cambiati tutti nello stesso commit.

Regole per le migrazioni:

- Le migrazioni partono prima del deploy, quindi ognuna deve funzionare anche con l'immagine precedente.
- Una colonna o tabella si toglie in una release successiva a quella che smette di usarla.
- Il rollback è ridistribuire lo SHA precedente da Render e correggere in avanti, senza `alembic downgrade` in produzione.
- **Eccezione, quantità a pezzi (RF-41).** Con l'app nuova (schema 19) sul telefono non si torna a un'immagine del backend precedente alla migrazione `7e4b19c3a6d2`: si corregge solo in avanti.
  - L'immagine vecchia rifiuta come `invalid` ogni riga di diario, piano, pasti salvati e ingredienti inviata dall'app nuova, anche in grammi.
  - Le righe rifiutate non ripartono da sole quando il server torna aggiornato: si rimandano solo se si modificano.
  - Finché non sono ripartite non si tocca "Scarta la modifica" in Profilo > Impostazioni > Sincronizzazione: toglierebbe dal telefono voci che il server non ha mai avuto.
- **Eccezione, alimenti del BLS (RF-01).** Dopo aver caricato in produzione un catalogo con alimenti del BLS non si torna a un'immagine del backend precedente alla migrazione `2f6d0a9b7c14`: si corregge solo in avanti. L'immagine vecchia non conosce quella fonte e risponde 500 al download del catalogo e alle ricerche che trovano uno di quegli alimenti. Per lo stesso motivo `catalog_load` si lancia a deploy finito, non solo a migrazione applicata.
- Ogni tabella nuova attiva la sicurezza per riga: lo controlla un test.
- Le migrazioni girano come `tara` (segreto `TARA_MIGRATIONS_DATABASE_URL`), che non può creare estensioni: un'estensione nuova va prima in `infra/supabase/bootstrap.sql`, eseguito come `postgres`.

**Ruoli del database di produzione.** Due ruoli con compiti separati, entrambi creati da `infra/supabase/bootstrap.sql`:

- `tara` è il proprietario degli oggetti di Tara in `public`, come nel docker-compose locale. Esegue le migrazioni (CD) e i comandi di amministrazione (`catalog_load`, dump). Il suo URL vive solo nel segreto GitHub `TARA_MIGRATIONS_DATABASE_URL`.
- `tara_api` serve l'API e sottostà alla sicurezza per riga: le tabelle hanno `ENABLE ROW LEVEL SECURITY`, non `FORCE`, così il proprietario `tara` continua a vedere tutto per migrazioni e dump. I permessi di `tara_api` li danno le migrazioni. Il suo URL vive solo nelle variabili di Render, come `TARA_DATABASE_URL`; non è in GitHub.

`postgres` resta a Supabase: è membro di `supabase_privileged_role`, quindi la sua password la cambia solo la piattaforma. L'08/11/2026 il reset del pannello non arrivava al database. `postgres` mantiene l'accesso alle tabelle di Tara, anche a quelle future, per il pannello e il server MCP.

Passaggio una tantum all'API come `tara_api`, ordine sicuro (nessun passo lascia Render o il CD con una password superata, perché `db_role` genera sempre una password nuova). Passi per Enrico, da una finestra PowerShell dedicata:

1. SQL editor di Supabase come `postgres`: riesegue `infra/supabase/bootstrap.sql`. Crea `tara_api` senza password: non cambia nulla per chi è già collegato.
2. Si unisce la PR che aggiunge grant e policy. Il CD migra ancora con il segreto GitHub `TARA_DATABASE_URL` (`tara`, ancora valido) e l'API gira ancora come `tara`.
3. Da `services/api`: `uv run python -m tara_api.db_role --role tara_api`. Imposta la password di `tara_api` e copia l'URL negli appunti, senza toccare GitHub. Incolla l'URL negli *Environment* di Render in `TARA_DATABASE_URL`, *Save, rebuild, and deploy*. Controlli: `/ready` 200, collezione Postman verde, `GET /v1/me` dall'app.
4. `uv run python -m tara_api.db_role --role tara`. Ora nessun altro usa `tara` per l'API: cambia la sua password e scrive il segreto GitHub `TARA_MIGRATIONS_DATABASE_URL`.
   Da qui il segreto GitHub `TARA_DATABASE_URL` contiene una password di `tara` superata: la PR del passo 5 va unita subito e nessun altro merge su `main` deve avvenire tra il passo 4 e il passo 5, perché qualunque CD fallirebbe.
5. Si unisce la PR che porta `cd.yml` a `TARA_MIGRATIONS_DATABASE_URL`. Dopo il primo deploy riuscito si cancella da GitHub il segreto `TARA_DATABASE_URL`, che il CD non usa più.

Con `--verify-full` (vedi "Segreti") i due comandi scrivono l'URL con la verifica del certificato.

**Database di produzione, una volta per progetto.** Si fa da una finestra di PowerShell dedicata, da chiudere alla fine. La stringa di connessione non va mai in `.env`: lì la leggerebbero anche server locale e migrazioni autogenerate.

```powershell
# Estensioni e ruolo tara (SQL editor di Supabase, come postgres): infra/supabase/bootstrap.sql
# Un progetto nuovo ha bisogno anche di `--role tara_api` e della variabile su Render: vedi "Ruoli del database di produzione"
cd services/api
uv run python -m tara_api.db_role   # password di tara: segreto GitHub TARA_MIGRATIONS_DATABASE_URL e appunti
$env:TARA_DATABASE_URL = Get-Clipboard   # postgresql://tara.<ref>:…@…pooler.supabase.com:5432/postgres?sslmode=require
uv run alembic upgrade head
uv run python -m tara_api.catalog_load ../../pipelines/catalog/data/build/ciqual-2025/catalogo.jsonl
```

**Catalogo con alimenti di altre fonti.** `data/aggiunte.csv`, `data/correzioni.csv`, `data/completamenti.csv` e `data/in_dubbio.csv` (in `pipelines/catalog`) dicono che cosa arriva da BLS e USDA. Prima di caricare in produzione un catalogo con alimenti del BLS, in quest'ordine:

1. la migrazione che ammette la fonte `bls` è applicata **e il deploy della stessa versione del server è finito** (li fa il CD): un'immagine precedente non sa leggere quegli alimenti;
2. **ogni telefono ha un'app con lo schema 20 o successivo.** Un'app più vecchia rifiuta l'intero download: il catalogo che ha resta utilizzabile, ma non si aggiorna più;
3. `catalog_load`, come sopra.

Il confronto del 25/12/2026 (`tara_catalog.crosscheck`) ha trovato 52 valori smentiti da entrambe le tabelle su 236 alimenti presenti in tutte e tre. Il tuorlo d'uovo e i broccoli lessati sono stati corretti, 20 valori sono in dubbio; gli altri 23 sono abbinamenti sbagliati o differenze plausibili, riletti a mano e lasciati come sono.

`completamenti.csv` riempie i minerali che CIQUAL non pubblica (potassio, magnesio, fosforo, calcio, zinco, ferro) con quelli dello stesso alimento in un'altra tabella, abbinato a mano confrontando stato, taglio e macro. Non sostituisce mai un valore presente. Restano fuori di proposito gli alimenti di nicchia e quelli senza un corrispondente credibile.

**Alimenti di nicchia nella ricerca.** `data/ricerca.csv` (in `pipelines/catalog`) elenca per codice CIQUAL gli alimenti che vanno in fondo ai risultati (`low`) o non compaiono (`hidden`). Per cambiarlo si modifica il file, si rifà l'export e si ricarica il catalogo: non serve una nuova versione dell'app. Il campo `search_visibility` nel file del catalogo richiede il deploy del server con la migrazione `8b3f5e21d9a6`: un server precedente rifiuta il file. Un'app con lo schema 20 ignora il campo e mostra tutto come prima.

Nel pannello di Supabase la Data API resta spenta: l'app parla solo con FastAPI.

**App (in parte attiva).** Il progetto è collegato a EAS come `@enricobalbo/tara` (`extra.eas.projectId` in `app.json`) e le build passano da EAS Build con i profili di `apps/mobile/eas.json`:

| Profilo | Cosa produce | Uso |
| --- | --- | --- |
| `development` | APK con `expo-dev-client`: carica il JavaScript dal dev server | Sviluppo quotidiano su emulatore e telefono |
| `preview` | APK con il bundle JavaScript incluso, collegato al backend su Render | Test E2E, prove sul telefono senza PC |
| `production` | App bundle per Google Play, versione incrementata da EAS, collegato al backend su Render | Rilasci |

L'indirizzo del backend per `preview` e `production` sta nel campo `env` dei profili di `eas.json`, perché è un valore da committare. Quando arriverà EAS Update andrà anche nelle variabili d'ambiente di EAS: da SDK 55 `eas update --environment` usa solo quelle.

La keystore Android è generata e custodita da EAS (*remote credentials*). Una copia di sicurezza si scarica con `npx eas-cli@latest credentials -p android`, da tenere fuori dal repository. Restano da configurare EAS Update ed EAS Workflows (build con *fingerprint*: se cambia solo JavaScript si pubblica un aggiornamento OTA invece di ricompilare) e da aggiungere `EXPO_TOKEN` ai segreti di GitHub. Il piano Free di EAS prevede 30 build al mese (al massimo 15 iOS) e aggiornamenti OTA fino a 1.000 utenti attivi al mese. Lint e test restano su GitHub Actions.

## Test dell'interfaccia

L'interfaccia si verifica a quattro livelli, dal più veloce al più realistico.

| Livello | Strumento | Dove gira | Cosa copre |
| --- | --- | --- | --- |
| Logica di dominio | Vitest (`npm run test:coverage`) | Node, in locale e in CI | Calcoli nutrizionali, parser, regole |
| Componenti | jest-expo + React Native Testing Library, da introdurre con il primo componente con logica (e allora anche i test di dominio passano a Jest: un solo runner) | Node, in locale e in CI | Rendering e interazioni: tastierino dei grammi, form etichetta, totali |
| Flussi end-to-end | Maestro (`apps/mobile/.maestro/`) | Solo emulatore in locale; in CI su `main` con EAS Workflows (da attivare) | Percorsi completi dell'utente, numero di tap di RNF-02 |
| Prova reale | Telefono Android | A mano | Fotocamera, Health Connect, tempi di risposta, gate delle fasi |

**Emulatore.** Si usa l'emulatore di Android Studio, per esempio l'AVD `Pixel_6a` con Android 16 e Play Store; l'accelerazione WHPX di Windows lo rende veloce. La development build si installa una volta e si rifà solo quando cambiano le dipendenze native; il resto arriva dal dev server con il ricaricamento rapido.

```powershell
emulator -avd Pixel_6a                                      # avvia l'emulatore
cd apps/mobile
npx eas-cli@latest build -p android --profile development   # solo se cambiano dipendenze native
npx eas-cli@latest build:run -p android --latest            # installa l'ultima build sull'emulatore
npx expo start --dev-client                                 # dev server; "a" apre l'app sull'emulatore
```

**Build nativa in locale.** La development build si compila in locale, gratis; una build EAS si lancia solo dopo averlo chiesto.
- **Dove si compila.** Su Windows si compila da una copia con il percorso corto, `C:\tb`, che non va cancellata:
  - la copia si aggiorna con robocopy, senza `node_modules`, `android`, `.expo` e `.env.local`;
  - dentro `C:\tb` si lanciano `npm ci`, `npx expo prebuild --clean -p android` con `TARA_CMAKE_STAGING_DIR=C:/tbx`, poi Gradle (con `JAVA_HOME` sul JBR di Android Studio).
- **Il limite di 260 caratteri** farebbe fallire `:app:buildCMakeDebug`: ninja non crea la cartella del codegen di react-native-gesture-handler. Il config plugin `plugins/withShortCmakeStaging.js` sposta la cartella intermedia di CMake nel percorso di `TARA_CMAKE_STAGING_DIR`. Senza la variabile (CI, EAS) non cambia nulla.
- **Development build:** `gradlew assembleDebug -PreactNativeArchitectures=x86_64`, APK in `C:\tb\android\app\build\outputs\apk\debug\app-debug.apk`. Si installa con `adb install -r`: con la stessa firma non serve disinstallare.
- **Build per il telefono:** `gradlew assembleRelease "-PreactNativeArchitectures=arm64-v8a,x86_64"`, APK in `C:\tb\android\app\build\outputs\apk\release\app-release.apk`.
  - Contiene il bundle JavaScript, quindi funziona senza PC e senza Metro. Gli indirizzi vengono da `C:\tb\.env.local`, con gli stessi valori del profilo `preview` di `eas.json`.
  - Con le due architetture lo stesso APK si prova sull'emulatore (`npm run e2e`) prima di metterlo sul telefono.
  - È firmato con la chiave di debug del modello di React Native, diversa da quella di EAS: va bene solo per le prove. Sopra un'app firmata da EAS non si installa, e disinstallarla cancella i dati sul telefono. Prima va controllato che siano sincronizzati (Profilo > Impostazioni > Sincronizzazione). I codici a barre degli alimenti personali si perdono comunque, perché restano solo sul telefono: vanno reinseriti nell'alimento.
- **Metro:** gira sulla porta 8083 da `C:\tb` (`npx expo start --port 8083 --dev-client`), con `adb reverse tcp:8083 tcp:8083`. Per gli e2e servono `TARA_DEV_PORT=8083` e `TARA_API_URL` (Render, oppure il backend locale).

**Emulatore dopo una sospensione del PC.** Dopo una sospensione l'emulatore resta offline o fermo al boot: qemu è bloccato e crashpad gira in loop su un allegato mancante. Per farlo ripartire:
1. chiudere qemu e adb;
2. cancellare `%LOCALAPPDATA%\Temp\AndroidEmulator\emu-crash-35.5.10.db`, che contiene solo report di crash;
3. riavviare con `emulator -avd Medium_Phone_API_36.0 -no-snapshot-load -gpu swiftshader_indirect`.

La GPU software rende l'emulatore più lento. L'AVD attuale è `Medium_Phone_API_36.0`.

**Flussi Maestro.** Ogni flusso in `apps/mobile/.maestro/` parte da `subflows/avvio.yaml`, che avvia l'app da uno stato pulito sia con la build preview sia con la development build. Gli screenshot e i log finiscono in `apps/mobile/e2e-results/`, ignorata da git.

```powershell
npm run e2e:dev   # development build: dev server acceso, adb reverse automatico
npm run e2e       # build preview, con il bundle incluso
npm run e2e:dev -- ricerca primo-download   # solo i flussi indicati
```

**Solo su un emulatore.** Ogni flusso cancella i dati dell'app prima di partire, e un telefono collegato al PC può avere dati veri. Lo script legge `adb devices`, prende l'unico emulatore pronto (`emulator-<porta>`) e lo passa a ogni comando: `adb -s` e `maestro --device`. Un telefono collegato si ignora sempre. Se non c'è nessun emulatore, o ce n'è più di uno, esce prima di toccare qualcosa, account e2e compreso; con più emulatori si sceglie con `TARA_E2E_DEVICE=emulator-5554`, che accetta solo un emulatore. Chi lancia `maestro test` a mano deve sempre mettere `--device emulator-<porta>`: senza, Maestro può scegliere il telefono.

**Accesso nei flussi.** L'app non ha scorciatoie per i test: ogni flusso entra con `subflows/accedi.yaml`, che scrive email e codice e usa «Ho già un codice» (`subflows/entra.yaml`), poi salta il primo accesso guidato (`subflows/salta-primo-accesso.yaml`, RF-160): restano i cinque pasti predefiniti e nessun target. `primo-accesso.yaml` usa solo `entra.yaml` e compila il questionario. Prima di ogni flusso lo script chiede a Supabase Auth un codice monouso nuovo per l'utente e2e (API admin `generate_link`, nessuna email inviata) e lo passa a Maestro come `EMAIL` e `OTP`. Un codice vale una volta sola e ogni flusso riparte da un'app pulita, quindi Maestro gira una volta per flusso. Un flusso che esce e rientra (`ripristino.yaml`) chiede il secondo codice a metà con `.maestro/scripts/nuovo-codice.js`: lo script lo serve su `OTP_URL`, un indirizzo di `127.0.0.1` con un percorso casuale, così la chiave resta nello script. Con il backend raggiungibile, prima di ogni flusso lo script azzera l'account e2e, perché con la sincronizzazione un'app pulita ripristinerebbe quello che hanno scritto i flussi prima: con un codice ottiene un token (`/auth/v1/verify`), chiama `DELETE /v1/me` (dati sul server e utente di Supabase Auth) e ricrea lo stesso indirizzo già confermato (`POST /auth/v1/admin/users`). Serve quindi un backend con la cancellazione configurata. Senza backend l'azzeramento si salta: cancellare solo l'utente lascerebbe i suoi dati sul server. Dopo l'accesso `subflows/accedi.yaml` aspetta fino a 120 s che Oggi mostri i pasti, cioè che il ripristino sia finito. Servono:

- `TARA_E2E_SUPABASE_SECRET_KEY`: la chiave segreta `tara_e2e` del progetto Supabase, solo nella variabile d'ambiente dell'utente Windows (vedi "Segreti"). Su Windows lo script la legge anche dal registro, quindi non serve aprire un terminale nuovo dopo averla impostata.
- l'utente e2e: `TARA_E2E_EMAIL`, oppure l'unico utente di Supabase con `+e2e@` nell'indirizzo, creato a mano e confermato. Lo script controlla che esista e sia confermato prima di chiedere il codice, perché `generate_link` iscrive un indirizzo sconosciuto anche con le iscrizioni chiuse: un errore di battitura creerebbe un utente.

Lo script esce con errore, senza lanciare Maestro, quando un flusso chiesto per nome non esiste o è escluso dai tag (`npm run e2e -- primo-download`: la build preview salta il tag `dev`), o quando non resta nessun flusso. Così meno flussi del previsto non sembrano mai un giro verde. La chiave viene controllata (`sb_secret_…`) prima di ogni richiesta, e i messaggi d'errore non la ripetono mai. La logica pura dello script sta in `scripts/e2eFlows.mjs`, con i test in Vitest.

**Animazioni e attese.** Dopo ogni tocco Maestro aspetta che lo schermo si fermi. Mentre la barra di avanzamento indeterminata si muove, ogni tasto e ogni tocco aspetta tutta l'animazione: scrivere «albume» durante un download è arrivato a 108 s. I flussi quindi scrivono solo a schermo fermo, aspettano stati stabili invece di tempi fissi e danno `waitToSettleTimeoutMs` ai tocchi che fanno partire la barra (`primo-download.yaml`).

**Scrivere nei campi.** I flussi non usano `inputText` direttamente, ma `subflows/scrivi.yaml` con `CAMPO` (il `testID` del campo) e `TESTO`. Sull'emulatore la tastiera Gboard a volte resta nella modalità penna: propone «Try out your stylus» e si prende il testo, oppure lo perde mentre `inputText` risulta riuscito, e da lì può non scrivere più in nessun campo. Il sottoflusso legge il campo con `copyTextFrom`, lo confronta esattamente con il testo voluto e, se non coincide, riavvia la tastiera (`stopApp` di Gboard) e riscrive. Appena riavviata Gboard può raddoppiare il primo carattere, quindi c'è un ultimo tentativo a tastiera pronta. Riavviare Gboard prima di ogni flusso, invece, fa raddoppiare il primo carattere ogni volta.

Sull'emulatore conviene spegnere del tutto la scrittura con la penna: `adb shell settings put secure stylus_handwriting_enabled 0`. Con la modalità penna attiva al posto della tastiera c'è una barra flottante, e `hideKeyboard` di Maestro, non trovando una tastiera, preme indietro ed esce dall'app (il 21/11 ha fatto fallire l'accesso in tutti i flussi). Spenta, l'emulatore usa la tastiera del PC e non mostra niente da chiudere.

I flussi con il tag `api` girano solo se il backend risponde a `/health`, altrimenti lo script li salta con un avviso: la development build usa quello locale (`TARA_API_URL`, di default `http://localhost:8000`), la build preview quello del suo profilo in `eas.json`, che su Render Free può metterci fino a un minuto a svegliarsi (lo script aspetta 90 s). La build preview salta sempre i flussi con i tag `dev` e `design`, che passano dal menu Sviluppo del profilo, presente solo con `__DEV__`.

Maestro richiede JDK 17+: lo script lo passa solo al processo di Maestro (il JDK di Android Studio, o `TARA_JAVA_HOME`), quindi un `JAVA_HOME` globale diverso resta intatto. Lo script disattiva anche la telemetria anonima di Maestro.

**Verifiche visive di Claude.** Con l'emulatore acceso Claude cattura lo schermo con `adb exec-out screencap -p` e lo guarda, e interagisce con `adb shell input` o con Maestro: ogni modifica all'interfaccia si controlla sullo schermo vero, non solo nel codice. La prima verifica trovò subito due difetti invisibili nel codice, poi corretti: le icone delle tab mancavano (un `?` al posto del glifo) e quel `?` finiva nell'etichetta letta dallo screen reader.

**iOS.** Su Windows non c'è il simulatore iOS. Finché non c'è un utente iPhone il codice resta multipiattaforma ma si prova solo su Android; poi servono l'Apple Developer Program, le build iOS di EAS e TestFlight.

## Configurazione di GitHub

Queste impostazioni non stanno nel repository e si fanno una volta dalla pagina *Settings*:

- **Ruleset su `main`**: PR obbligatoria con solo squash merge, controlli obbligatori *CI passata* e *Titolo Conventional Commits* (app GitHub Actions, id 15368), branch aggiornato prima del merge, storia lineare, niente force push né cancellazione, nessuna eccezione nemmeno per gli amministratori. La regola è versionata in `.github/rulesets/main.json`. Per applicarla: *Settings → Rules → Rulesets → New ruleset → Import a ruleset*, scegliere il file e salvare. Per cambiarla si modifica il file con una PR e lo si reimporta. Il repository è pubblico, quindi i ruleset non richiedono GitHub Pro. La regola è attiva dal 26/12/2026.
  - Con "branch aggiornato" una PR rimasta indietro va riallineata prima del merge (`@dependabot rebase` per quelle di Dependabot, *Update branch* per le altre).
- **Pull request**: solo *squash merge*, titolo della PR come messaggio predefinito, cancellazione automatica dei branch dopo il merge.
- **Actions**: permessi del `GITHUB_TOKEN` in sola lettura per impostazione predefinita (i workflow chiedono solo ciò che serve).
- **Sicurezza**: Dependabot alerts e security updates, scansione dei segreti con blocco dei push, CodeQL con la configurazione predefinita e segnalazione privata delle vulnerabilità ([SECURITY.md](../SECURITY.md)). Sono gratuiti sul repository pubblico, attivi dal 26/12/2026 e si gestiscono da *Settings → Advanced Security*.
- **Packages**: l'immagine su GHCR è privata ed eredita l'accesso dal repository.

## Segreti

- Mai nel repository: in locale stanno in `.env` (ignorato da git; il modello è `services/api/.env.example`), in CI nei segreti di GitHub Actions.
- gitleaks controlla i file in stage a ogni commit e tutta la storia in CI.
- Le chiavi dei provider AI esistono solo sul backend (vedi `docs/requisiti.md`).
- Segreti previsti: `EXPO_TOKEN` (EAS), chiavi dei provider AI.
- Segreti del backend online:

  | Segreto | Dove | A cosa serve |
  | --- | --- | --- |
  | `TARA_MIGRATIONS_DATABASE_URL` | Solo GitHub Actions | URL del *session pooler* di Supabase con il ruolo `tara`, proprietario (utente `tara.<ref>`, porta 5432, `sslmode=require`): lo usa il CD per le migrazioni |
  | `TARA_DATABASE_URL` | Solo variabili del servizio Render | Stesso pooler con il ruolo `tara_api`, soggetto alla sicurezza per riga (utente `tara_api.<ref>`): lo usa l'API. Non è in GitHub |
  | `RENDER_DEPLOY_HOOK_URL` | GitHub Actions | Avvia il deploy su Render |
  | Token GitHub classico con `read:packages` | Credenziali del registry su Render | Scarica l'immagine privata da GHCR; scadenza di un anno, poi va ruotato |
  | Chiave segreta Supabase `tara_e2e` (`sb_secret_…`) | Solo nella variabile d'ambiente utente `TARA_E2E_SUPABASE_SECRET_KEY` del PC di Enrico | Genera i codici di accesso dei test e2e (`scripts/e2e.mjs`); mai nell'app, nel repository o in chat. Se trapela, si crea una chiave nuova e si cancella la vecchia nel pannello di Supabase |
  | `TARA_SUPABASE_SECRET_KEY` | Solo nelle variabili del servizio Render (con `TARA_SUPABASE_URL`) | Chiave segreta Supabase (`sb_secret_…`) con cui `DELETE /v1/me` cancella l'utente da Supabase Auth (RNF-09b). Mai nell'app, nel repository o in chat; senza, l'endpoint risponde 503 «Cancellazione non configurata» e non cancella niente. Se trapela, si crea una chiave nuova e si cancella la vecchia nel pannello di Supabase |
  | Chiave SMTP di Brevo `supabase-tara` | Solo nel pannello di Supabase (*Authentication → Emails → SMTP Settings*) | Invia le email con il codice di accesso. **Scade il 19/12/2027**: senza una chiave nuova da quel giorno nessuno riceve più il codice. Si genera in Brevo (*SMTP & API → SMTP*), si incolla in Supabase e si cancella la vecchia |

  Su Render va impostato anche `PORT=8000`; l'health check punta a `/health`.

  Su Render serve anche `TARA_SUPABASE_URL=https://fbwlepzrrvtngvbyktiv.supabase.co`, che non è un segreto: da lì l'API scarica la JWKS pubblica del progetto e verifica i token di Supabase Auth senza segreti condivisi (RNF-04). Senza, gli endpoint autenticati come `/v1/me` rispondono 503; una richiesta senza token riceve comunque 401, quindi la collezione Postman del CD resta verde. La imposta Enrico (*Environment* del servizio, *Save, rebuild, and deploy*).
- Cambio della password del database: `uv run python -m tara_api.db_role [--role tara|tara_api]` da `services/api`. Chiede un access token personale di Supabase (*Account → Access Tokens*, da revocare dopo). Genera una password nuova e manda a Supabase solo la sua impronta SCRAM. Con `--role tara` (predefinito) aggiorna il segreto GitHub `TARA_MIGRATIONS_DATABASE_URL` e copia la stringa negli appunti. Con `--role tara_api` non tocca GitHub: la stringa va solo negli appunti e su Render si incolla a mano in `TARA_DATABASE_URL` (*Save, rebuild, and deploy*). Alla fine si svuotano gli appunti. Ruotare `tara_api` senza aggiornare Render, o `tara` senza che il segreto GitHub si aggiorni, rompe l'API o il CD. Password e token non compaiono mai nell'output.
- Verifica del certificato del database (audit L12). Finché `TARA_DATABASE_URL` non ha `sslmode=verify-full` l'API in produzione scrive un warning all'avvio. Ordine sicuro, passo per Enrico:
  1. Scarica il CA dal pannello Supabase (*Database → Settings → SSL Configuration*), lo salva in `services/api/certs/supabase-ca.crt` (vedi il README lì) e lo committa in una PR. Dopo il deploy l'immagine lo contiene in `/app/certs/supabase-ca.crt`.
  2. Prova la connessione da una finestra PowerShell dedicata, con un URL locale che punta al file del repository (`...?sslmode=verify-full&sslrootcert=<percorso>/services/api/certs/supabase-ca.crt`), mai incollato in chat.
  3. Solo se funziona: `uv run python -m tara_api.db_role --verify-full`. Scrive nell'URL `sslmode=verify-full&sslrootcert=/app/certs/supabase-ca.crt`, prova il pooler con il file locale e copia la stringa per Render; va dato a `--role tara_api`, perché è l'URL che Render usa (per `tara` vale lo stesso, ma il CD lo ignora). Senza il flag resta `sslmode=require`, così una rotazione normale della password non annulla `verify-full` per sbaglio una volta adottato (in quel caso va usato sempre il flag).
  4. I comandi locali contro il database di produzione (`catalog_load`) usano il percorso locale del CA, non quello dell'immagine. Esempio, nella finestra PowerShell dedicata (URL segnaposto, il valore vero non va scritto altrove):

     ```powershell
     $env:TARA_DATABASE_URL = 'postgresql://…?sslmode=verify-full&sslrootcert=C:/…/services/api/certs/supabase-ca.crt'
     uv run python -m tara_api.catalog_load ../../pipelines/catalog/data/build/ciqual-2025/catalogo.jsonl
     Remove-Item Env:TARA_DATABASE_URL
     ```
- Log del backend: una riga per richiesta con metodo, template della rotta, stato, durata e id casuale; mai IP, query, header o percorso grezzo. Uvicorn gira con `--no-access-log`.
- Chiavi dei modelli AI della pipeline: in `pipelines/catalog/.env` (modello in `.env.example`). Si incollano solo lì, mai in chat, nei commit o nelle issue; gitleaks blocca i commit che le contengono.

## Accesso ai dati personali

Sono dati personali di produzione: le tabelle con `user_id` o legate a un utente (`app_user`, `account_deletion`, gli alimenti personali di `food` con i loro `nutrient_value`, e le tabelle sincronizzate del server: `meal_slot`, `day_type`, `day_type_target`, `day_plan`, `day_type_water`, `plan_item`, `diary_entry`, `favorite_food`, `recipe`, `recipe_item`, `saved_meal`, `saved_meal_item`, `water_entry`, `weight_entry`, `user_setting` e `consent_record`; `GET /v1/me/export` le legge solo per l'utente del token), gli schemi di Supabase Auth (`auth.users` e le sessioni) e i log di Supabase Auth e di Render, che contengono email e IP. Il catalogo dei generici e lo schema non lo sono. Le regole valgono già oggi, anche se l'unico utente è Enrico, così l'abitudine c'è prima che arrivino i dati degli amici.

- **Niente strumenti AI sui dati personali di produzione.** Nessuna interrogazione delle tabelle personali di produzione con assistenti di programmazione, server MCP o chat, nemmeno per un conteggio o un debug veloce. Una query fatta da un assistente manda il risultato al suo fornitore: per i dati di salute di altre persone è una comunicazione a un terzo senza base giuridica né DPA. Lo stesso vale per i log di Supabase Auth e di Render: si leggono nel pannello, non si incollano in chat.
- **Server MCP di Supabase solo in sola lettura, oppure su un progetto di sviluppo.** Con il progetto di produzione l'MCP serve per schema, advisor e catalogo, in sola lettura; le scritture (migrazioni, `bootstrap.sql`, prove) passano dal CD, dall'SQL editor del pannello o da un progetto Supabase di sviluppo senza dati veri. Il server MCP ufficiale ha le opzioni `--read-only` e `--project-ref`; per il connettore di claude.ai la sola lettura è **da verificare**: finché non è chiaro, vale la regola sopra e l'MCP non tocca le tabelle personali.
- **Un registro degli accessi.** Ogni accesso amministrativo ai dati personali di produzione (lettura, modifica, export, anche un conteggio) va in `docs/privacy/registro-accessi.md` prima di chiudere la sessione: data, strumento, tabelle, motivo, numero di utenti. Il file è pubblico: niente email, id, valori o risultati.
- **Accesso minimo.** Quando serve davvero (una richiesta di un utente, la verifica di una cancellazione, un incidente) si usa l'SQL editor del pannello di Supabase o una finestra di PowerShell dedicata, con la query più stretta possibile: conteggi ed esistenza invece del contenuto.
- **I dati restano dove sono.** Mai dati personali di produzione in issue, PR, commit, log dei workflow, fixture dei test o file locali fuori da una finestra dedicata. I test usano dati sintetici.

Una violazione di queste regole che espone dati di altri è un data breach: si segue `docs/privacy/data-breach.md`.

## Lavoro con agenti e chat

Lo sviluppo con Claude Code segue queste regole fisse (del 19/12/2026, riviste il 26/12/2026 alla chiusura della F1). Servono a far avanzare il lavoro senza blocchi, a contenere il consumo di token e a non lavorare su un contesto stantio.

### La coordinatrice

Una sola alla volta. Lavora nella cartella di coordinamento `%USERPROFILE%\tara-wt\coordinamento`, fuori dal repository.

- **Fa:** ordina i lavori con Enrico, scrive i brief, apre le chat, le segue, controlla i risultati, sposta o divide il lavoro, raccoglie segnalazioni e domande, assegna emulatore e `C:\tb`, aggiorna `STATO.md`.
- **Non fa:** codice, build, prove sull'emulatore, commit, PR, unioni, deploy, APK, bozzetti, studi, lettura di log o diff lunghi. Ognuna di queste cose va in una chat.
- **Tiene leggero il contesto:**
  - legge i resoconti brevi e `STATO.md`, non le trascrizioni; un file lungo solo se serve a decidere;
  - lo stato vive nei file, non nella conversazione: ogni decisione di Enrico si scrive subito in `STATO.md`;
  - i controlli che fa da sé sono di poche righe: stato della PR, CI, `/health`.

### Le altre chat

- **Una chat, un obiettivo.** Finito l'obiettivo si ferma; un lavoro nuovo prende una chat nuova.
- **Al massimo due chat o agenti al lavoro insieme**, mai sugli stessi file.
- Il codice si scrive in un worktree proprio, da `origin/main`.
- **Revisione indipendente** per dati, sync, privacy, migrazioni e sicurezza, fatta da una chat diversa da quella che ha scritto il codice. I rilievi li corregge chi ha scritto. Per il resto bastano i controlli della chat e la CI.
- **Modello:** opus per i lavori rischiosi e le loro revisioni; sonnet per quelli meccanici (Dependabot, correzioni minori, documentazione).
- **Lavoro troppo grande:** se supera una PR, tocca aree separate o il contesto è stato compattato una volta, la chat si ferma a un punto pulito, scrive a che punto è e propone come dividerlo. Le chat nuove le apre la coordinatrice.
- `STATO.md` lo scrive solo la coordinatrice: le novità vanno nel resoconto.
- Emulatore e `C:\tb` si chiedono alla coordinatrice prima di usarli.
- Enrico può scrivere direttamente in ogni chat. Una decisione presa lì va riportata nel resoconto.
- Una chat ferma per un limite d'uso o un errore si riprende con un messaggio; se non riparte, una chat nuova riparte dall'ultimo commit.

### Resoconto alla coordinatrice

I dettagli vanno in un file `report-<breve>.md` nella cartella di coordinamento. Il messaggio finale ha al massimo 10 righe:

1. esito: finito, fermo o da decidere;
2. PR, branch o file prodotti;
3. che cosa è stato provato, con i numeri, e che cosa no;
4. domande per Enrico, ognuna con una proposta;
5. che cosa viene dopo.

### Ok di Enrico

Unioni, deploy, APK, cancellazioni e scelte di prodotto richiedono il suo ok esplicito. Può darlo nella chat coordinatrice o in quella del lavoro. Se lo dà alla coordinatrice, lei lo inoltra citando le sue parole e che cosa riguardano (PR e commit). L'esecuzione tocca a una chat `Rilascio`.

### Nomi e tipi di lavoro

Ogni sessione si chiama `Tara <fase> · <Tipo> · <Obiettivo>`:

- **fase:** quella in corso quando il lavoro si apre (F2, F3, F4, F5), anche se il requisito è di un'altra;
- **tipo:** uno solo della tabella;
- **obiettivo:** che cosa si ottiene, in 2–5 parole semplici, senza sigle. Gli ID dei requisiti vanno nel brief e nella PR; nei rilasci si aggiunge la data.

La coordinatrice non ha obiettivo: `Tara F2 · Coordinatrice`. Quando passa le consegne diventa `Tara F2 · Coordinatrice (chiusa)`.

| Tipo | Quando | Esempio | Branch | Finisce quando |
| --- | --- | --- | --- | --- |
| Coordinatrice | una alla volta | `Tara F2 · Coordinatrice` | nessuno | consegne passate |
| Studio | ricerca, proposta o bozzetti, niente codice | `Tara F2 · Studio · Foto dell'etichetta` | nessuno | Enrico ha scelto |
| Funzione | funzione nuova o modificata | `Tara F2 · Funzione · Promemoria integratori` | `feat/<ID>-<breve>` | PR unita e provata |
| Correzione | errore non urgente, di solito a gruppi | `Tara F2 · Correzione · Segnalazioni 37–42` | `fix/<ID>-<breve>` | PR unita |
| Revisione | controllo indipendente di una PR a rischio, sola lettura | `Tara F2 · Revisione · Notifiche` | nessuno | esito scritto |
| Hotfix | errore grave sull'app o sul server in uso | `Tara F2 · Hotfix · Diario non si salva` | `hotfix/<breve>` | correzione in uso e verificata |
| Infrastruttura | server, database, backup, CI, dipendenze | `Tara F2 · Infrastruttura · Backup notturno` | `ci/`, `build/` o `chore/<breve>` | in funzione e provata |
| Rilascio | unione delle PR approvate, deploy, APK da installare | `Tara F2 · Rilascio · APK 2027-01-10` | nessuno | Enrico l'ha installato e provato |
| Documenti | requisiti, processo, privacy | `Tara F2 · Documenti · Chiusura F1` | `docs/<breve>` | PR unita |
| Pubblicazione | Play Store, scheda, adempimenti, primi amici | `Tara F5 · Pubblicazione · Prova chiusa Play Store` | secondo il lavoro | versione disponibile |

I titoli di commit e PR seguono sempre [Conventional Commits](#conventional-commits). `hotfix` non è un tipo ammesso: la PR di un hotfix si intitola `fix(...)`.

Nella barra laterale la coordinatrice in carica sta al primo livello, nella sezione «Tara», e le chat che apre le stanno sotto. Una chat non ne apre altre: lo chiede alla coordinatrice. Il worktree è `%USERPROFILE%\tara-wt\<breve>`, con la stessa parola del branch. Finito il lavoro, la chat si archivia con l'ok di Enrico.

### Percorsi

**Funzione:** Studio (se ci sono scelte di prodotto) → ok di Enrico → Funzione → PR e CI → Revisione, se a rischio → ok di Enrico → Rilascio.

**Correzione:** la coordinatrice registra la segnalazione in `segnalazioni-telefono.md` (cartella di coordinamento); le correzioni si fanno a gruppi ed entrano nel prossimo APK.

**Hotfix:** solo per dati persi o sbagliati, app che si chiude o non si apre, accesso impossibile, server fermo, problema di privacy o sicurezza.

1. Ha la precedenza: usa subito emulatore e `C:\tb`, gli altri lavori aspettano.
2. Parte da `origin/main` e contiene solo quella correzione, con un test che riproduce l'errore.
3. Unione e APK sempre con l'ok di Enrico. Il server si corregge in avanti, entro i limiti delle [regole per le migrazioni](#delivery).
4. Alla fine la coordinatrice scrive in `STATO.md` che cosa è successo, perché e come si evita.

**Rilascio:**

- **Server:** ogni unione su `main` lo pubblica da sola quando la CI è verde. La chat di Rilascio unisce (squash, con `--match-head-commit`), aspetta CI e CD, controlla `/health` e fa i passi a mano, per esempio il caricamento del catalogo.
- **APK:** uno per giro. La chat di Rilascio controlla che la versione sia nuova (vedi [Versioni](#versioni)) e prepara `tara-<versione>-prova.apk`; dopo la firma di Enrico diventa `tara-<versione>-firmata.apk`. Un secondo APK, anche nello stesso giorno, prende il numero dopo.
- Se server e app cambiano insieme, prima il server.

**Pubblicazione:** in F5, quando il gate di F4 è superato. Account, pagamenti, invio allo store e termini li fa Enrico.

### Passaggio di consegne

- La coordinatrice passa le consegne **solo** se il contesto è stato compattato più di due volte, se le risposte diventano lente o incoerenti, o se lo chiede Enrico.
- Prima aggiorna `STATO.md`, sezione "RIPRENDERE QUI": stato, PR aperte, prossimo passo, blocchi.
- La nuova chat la avvia la vecchia, poi la nuova si stacca e va al primo livello. Prompt di apertura: "Sei la coordinatrice di Tara: leggi `%USERPROFILE%\tara-wt\coordinamento\STATO.md` (RIPRENDERE QUI) e `docs/processo.md` (Lavoro con agenti e chat), poi continua dal prossimo passo."
- `docs/handoff.md` si aggiorna solo ai traguardi, con una chat `Documenti` e una PR `docs:`.

### Niente punti bloccanti

- **Due code in `STATO.md`:** "Lavorabile ora" e "Bloccato su Enrico". Quando il lavoro in corso si blocca, si passa al primo lavorabile.
- **Domande a Enrico raggruppate** in un solo messaggio, ognuna con un default proposto. Senza risposta il default vale solo per le scelte reversibili che non richiedono il suo ok (vedi "Ok di Enrico").

### Risorse condivise

- **Emulatore e Metro:** una sola istanza, usata da chi ha il lock scritto in `STATO.md`. Si accendono per un giro di e2e e si spengono subito dopo; l'emulatore parte con `-memory 2048`, perché con poca RAM Claude Code chiude i processi in background.
- **Copia corta per la build:** `C:\tb`, da non cancellare (vedi "Build nativa in locale" in "Test dell'interfaccia").
- **Worktree:** uno per lavoro; quelli finiti si rimuovono con l'ok di Enrico.

## Preparare una nuova macchina

Prerequisiti: Git, Node 22 (vedi `.nvmrc`), [uv](https://docs.astral.sh/uv/), Docker.

```powershell
winget install --id astral-sh.uv -e
winget install --id koalaman.shellcheck -e   # actionlint lo usa per gli script dei workflow, come in CI
uv tool install pre-commit
pre-commit install                 # hook pre-commit, commit-msg e pre-push

cd apps/mobile; npm ci; cd ../..
cd services/api; uv sync; cd ../..
cd pipelines/catalog; uv sync; cd ../..
docker compose -f infra/docker-compose.yml up -d
```

`uv sync` installa anche Python 3.12 se manca (la versione è in `.python-version`).

Il Postgres di sviluppo ascolta su `localhost:55432`, non sulla 5432: così non si scontra con un PostgreSQL installato su Windows. I test del backend creano e cancellano database temporanei su quel server: va avviato prima di `uv run pytest` e prima del push, perché l'hook pre-push lancia i test.

Per l'app servono anche:

- **Android Studio**, con un emulatore (AVD) Android 14 o successivo con Play Store, e le cartelle `platform-tools` ed `emulator` dell'SDK nel PATH.
- **Maestro**: estrarre `maestro.zip` della [release ufficiale](https://github.com/mobile-dev-inc/maestro/releases) in `%USERPROFILE%\.maestro`, dopo averne verificato il checksum, e aggiungere `%USERPROFILE%\.maestro\bin` al PATH.
- **Login Expo**: `npx eas-cli@latest login --device`. Su Windows `npx expo login` si interrompe aprendo il browser: il link contiene `&` che `cmd /c start` non protegge.
