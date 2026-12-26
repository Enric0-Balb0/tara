# Handoff: dalla progettazione allo sviluppo

Questo file riassume la conversazione di progettazione del 22 ottobre 2026 (claude.ai) da cui nasce il repository, così che una nuova sessione di Claude Code possa ripartire senza perdere contesto.

## Riprendere il lavoro (aggiornato al 26/12/2026)

Questa sezione è lo stato vivo. Tutto quello che la segue è storico: restano utili le note pratiche, ma dove dice altro vale questa sezione.

### Dove siamo

- **Fase:** F1 chiusa il 26/12/2026 per decisione di Enrico («gate f1 raggiunto»); F2 in corso. Il gate chiedeva due settimane di uso esclusivo senza FatSecret: il primo APK firmato è del 19/12 e le due settimane non sono state verificate.
- **Server in produzione:** il codice di b15cd5f (#162). Il 26/12 CI e CD erano verdi e `/health` di https://tara-api-eu.onrender.com riportava quel commit.
- **Catalogo in produzione:** 3.534 alimenti, versione `28730117099a0fc7`, caricato da Enrico il 26/12. Con gli alimenti del BLS il server non torna a un'immagine precedente alla migrazione `2f6d0a9b7c14` (`docs/processo.md`, "Delivery").
- **App sul telefono di Enrico:** APK firmato del 26/12, da b15cd5f, schema 22, informativa del 2026-12-25.
- **Che cosa è entrato dal 19/12:**
  - correzioni dalla prova sul telefono, primo accesso guidato (RF-160) e quantità a pezzi (RF-41);
  - ricette distinte dai pasti salvati, avatar, traguardi, giorni della settimana, testi riscritti;
  - fogli trascinabili, «Annulla» e menu per fare le cose con meno tocchi;
  - alimenti e valori da BLS e USDA, alimenti di nicchia in fondo alla ricerca;
  - scanner dal «+» di un pasto e «solo in Dispensa»;
  - integratori con una spunta al giorno (RF-80, RF-81, RF-82).

### Che cosa resta aperto

- **Backup: non esiste nessun backup automatico** del database di produzione, che contiene dati veri. RNF-08 lo voleva in F1. È il rischio più alto. Prima i passi di Enrico su Backblaze B2 (account, bucket, chiave) e la chiave `age`, poi il workflow del backup.
- **Prova sul telefono vero:** fogli, menu e trascinamento, scanner e «solo in Dispensa», integratori.
- **`main` non è protetto:** il repository è pubblico e il ruleset `.github/rulesets/main.json` non è importato.
- **Dependabot:** #132, #133 e #134 hanno la CI verde. La #135 è rossa: il nuovo mypy chiede tre annotazioni di tipo in `services/api/tests/test_sync_push.py`.
- **Debiti piccoli:**
  - cancellare un alimento o una ricetta può chiudere le schermate sbagliate, e due scritture del Piano falliscono in silenzio;
  - testi e dettagli: «1 ricetta» al posto di «4 porzioni», «Calcolato da ricette» in una giornata di sole ricette, data in formato ISO nel titolo dell'immagine condivisa, posizione di «pan» nella ricerca;
  - integratori: cambiando la dose a uno terminato si legge «Sospeso» invece di «Ultimo giorno», e uno sospeso prima di cominciare non lascia spostare l'inizio se la data è passata;
  - da verificare: il test su `saveDayType`, «Cancella tutti i miei dati» che tiene l'account, due telefoni che partono da un account vuoto, un eventuale seguito di `has_active_consent`, `npm audit`;
  - prima di F5: la telemetria di ML Kit.

### F2

Il primo filone è quello delle **notifiche** (RF-150…RF-157, RNF-11), con l'ok di Enrico del 26/12 per **solo studio e bozzetti**: lo sviluppo parte dopo la sua scelta. Servirà `expo-notifications`, quindi una build nativa.

Gli altri filoni, di cui scegliere l'ordine con Enrico:

- **Integratori, seguito:** scorta (RF-83), storico (RF-84), limiti e caffeina (RF-58); idee discusse: cicli con pause e somma dei nutrienti.
- **Cardio e passi** (RF-110…RF-114): Health Connect è nativo e apre un tema di privacy.
- **Fasi della dieta e TDEE adattivo** (RF-54, RF-55, RF-56, RF-71).
- **Corpo:** misure (RF-72), foto dei progressi (RF-73, cifrate e mai a un modello AI), grasso corporeo (RF-74).
- **Biofeedback e check-in settimanale** (RF-120, RF-121, RF-122): dopo cardio, misure e fasi, che il check-in usa.
- **Inserimento testuale rapido e meal prep** (RF-46, RF-131, RF-132).
- **Etichetta e valori mancanti:** per Enrico (25/12) non possono mancare la foto dell'etichetta e i valori mancanti presi dall'alimento simile del catalogo, compilati da soli, visibili prima di «Salva», con un segno e un interruttore. Tempi, lettura e tetto di spesa sono solo proposte, senza sua risposta. La roadmap chiede ancora due settimane di uso reale prima di altre funzioni AI.
- **Chiudere i macro:** «come chiudo i macro» e sostituzioni a pari macro, senza AI; proposta senza risposta.

### Bloccato su Enrico

- Ordine dei filoni di F2 dopo le notifiche.
- Backup: account, bucket e chiave su Backblaze B2, segreti su GitHub, chiave `age`.
- Ruleset su `main` e registro delle violazioni in un posto privato.
- Scelte sui testi ancora aperte.
- Conferma del minimo di calorie per il Cut (1200 o 1500 kcal) e dei 100 g di carboidrati.
- Riga delle fibre in Oggi (facoltativa). Registrando da un'altra scheda mentre Oggi mostra ieri, deve saltare al giorno corrente?
- Rimozione dei worktree finiti e degli APK vecchi: solo dopo averglielo chiesto.

### Cose da ricordare

- **Email con il codice:** partono da Brevo, con mittente `brevosend.com`: da valutare un dominio prima di invitare altri. La chiave SMTP scade il 19/12/2027 (`docs/processo.md`, "Segreti").
- **`expo-router` fissato a `~58.0.35`** ed escluso dal controllo di `expo-doctor`: con 58.1.0 `useFocusEffect` non rigirava quando cambiava la callback. Il pin va tolto quando Expo corregge il problema.
- **Il codice a barre di un alimento personale resta solo sul telefono** (RF-10, decisione provvisoria).

### Come lavora Claude su questo progetto

Regole in `docs/processo.md`, sezione "Lavoro con agenti e chat": una chat coordinatrice che non sviluppa e non rilascia, e una chat per ogni lavoro. Stato vivo e code di lavoro in `C:\Users\enric\tara-wt\coordinamento\STATO.md`, sezione "RIPRENDERE QUI". Restano le regole di sempre: Enrico unico autore di commit e PR; niente stringhe di connessione o chiavi in chat, nel repository o negli screenshot; le azioni nei pannelli di Render, Supabase e GitHub che creano, cancellano o pagano le fa Enrico; build solo in locale, niente EAS senza chiedere; non cancellare `C:\tb`.

## Dal 3/12 al 19/12: sync e primo APK (storico)

- **Sync lato app, su `main` dal 19/12** (piano `docs/superpowers/plans/2026-12-05-sync.md`, task A1–A6):
  - **coda delle modifiche** con trigger (migrazione 18; la 17 è il barcode) (#105);
  - **client HTTP** della sync (#106);
  - **push e applicazione** delle righe scaricate; `food.barcode` resta solo sul telefono (#111);
  - **giro di sync:** pull tutto o niente in una transazione, reset ed epoch nuovo, token ricontrollato prima di ogni richiesta, pulizia dei tombstone che risparmia gli alimenti ancora usati, ricalcolo delle ricette con nuovo tentativo (#113);
  - **quando sincronizzare:** avvio, primo piano, 10 s dopo una modifica, con attese crescenti dopo un errore. Riga "Sincronizzazione" nel Profilo e schermata `/sincronizzazione` con le modifiche rifiutate. Senza consenso valido sul telefono, il giro invia solo le righe del consenso. Uscita con cancellazione protetta (#115);
  - **ripristino al primo avvio:** i predefiniti si creano dopo il primo pull (o dopo 90 s offline); unione per nome di pasti e tipi di giornata (#116).
- **E2e:** prima di ogni flusso `scripts/e2e.mjs` azzera l'account di prova (`DELETE /v1/me` e ricreazione dello stesso indirizzo confermato).
- **Chiave di cancellazione su Render:** quella vecchia era rifiutata da Supabase Auth (401), quindi la cancellazione dell'account si fermava a metà (503). Il 19/12 Enrico l'ha sostituita.
- **Primo APK release** per il telefono compilato e provato il 19/12 con tutti i flussi e2e sull'emulatore.

## Dettaglio della F1 fino al 2/12 (storico)

Stato al 23/11, con aggiornamenti fino al 2/12. Per lo stato attuale vale "Riprendere il lavoro".

- **Fase:** F1 (MVP «disinstallo FatSecret»), passo 8 di 9 (i passi d'interfaccia prima della sincronizzazione, che va fatta prima della build per il telefono). Dal 21/11 Enrico chiede di completare in autonomia l'MVP lato interfaccia; le funzioni AI vengono dopo. La F0 è chiusa salvo il ruleset (vedi sotto); gate F0 superato il 18/11, autenticazione fatta il 19/11.
  - Backend online dall'08/11: ogni merge su `main` con CI verde va online da solo su `https://tara-api-eu.onrender.com`.
- **Privacy P5** (RNF-15, RNF-09c): cifratura di database e sessione, `allowBackup: false`, export in app e pulizia dei file condivisi sono implementati sul branch `feat/RNF-09-sicurezza-telefono`; resta la verifica sul telefono con la development build (Task G: SQLCipher, tempi con `TARA_BENCH`, controllo con `adb` e `sqlite3`) prima del merge. Task F deve scrivere l'immagine con `sharedFile()`.
- **Piano della F1** (ordine proposto il 21/11, ogni passo usabile sull'emulatore, con test e flussi Maestro):
  1. ~~**Diario**~~ (RF-40, 41, 42, 43, 45), fatto il 21/11 (#58): pasti predefiniti Colazione, Spuntino, Pranzo, Merenda, Cena (scelta di Enrico, poi modificabili), aggiunta dalla ricerca, totali, modifica ed eliminazione, copia dei valori nella voce.
  2. ~~Tipi di giornata e target~~ (RF-50, 51, 53), fatto il 21/11: Allenamento e Riposo predefiniti (Enrico li personalizza), target nel Piano validi da oggi in poi, selettore e barre graduate in Oggi. Resta RF-52 (ciclo ricorrente, S); RF-57 (proteine in g/kg) è fatto con il peso, vedi il passo 8.
  3. ~~Piano alimentare per tipo di giornata~~ (RF-130), fatto il 21/11: nel Piano, per il tipo scelto, target, totale del piano e pasti con alimenti e grammi; in Oggi le voci previste tratteggiate con "Conferma" (o un tocco per cambiare i grammi), "Registra come da piano" per il pasto, "2 di 3" nell'intestazione, pasto completo chiuso in una riga, previsto tratteggiato nelle barre. Il piano vale da oggi in avanti: i giorni passati non hanno voci previste. Rifinitura possibile: la scheda dei target nel Piano potrebbe ridursi a una riga con "Modifica".
  4. Sincronizzazione con il backend, backup pianificati e ruolo del database senza permessi sullo schema, prima dei diari veri. Al primo sync i pasti predefiniti creati su due telefoni vanno riconciliati.
     - Ricette: il server deve rifiutare, come fa il telefono (`recipesStore`, `insertRecipeRows`), un ingrediente che non sia un generico condiviso o un alimento dello stesso utente.
     - Pasti salvati: il server deve imporre che `saved_meal_item.user_id` sia quello del suo pasto (`saved_meal.user_id`) e che `food_id` sia un generico condiviso o un alimento dello stesso utente, come per le ricette.
     - Da non dimenticare: se il ricalcolo delle ricette dopo un catalogo nuovo fallisce (oggi solo un `console.error`, la sync del catalogo riesce lo stesso), nessuno lo riprova fino al catalogo successivo; va ripreso, per esempio all'avvio o con la sync.
  5. ~~Velocità~~ (RF-44), fatto il 21/11: con la ricerca vuota preferiti e recenti (con l'ultimo peso), stella dei preferiti sulla scheda, "Copia da ieri" su un pasto vuoto e "Copia la giornata di ieri" su un giorno vuoto, nascosti quando ci sono voci previste dal piano. Copiare da un giorno qualsiasi (con un calendario) resta da fare se servirà.
  6. Prodotti. ~~6a, inserimento manuale~~ (RF-18 righe obbligatorie, RF-15, RF-16, marca di RF-02), fatto il 21/11: "Nuovo alimento" dalla Dispensa o "Crea «…»" in fondo alla ricerca (anche senza catalogo scaricato), etichetta da compilare con "Avanti" da riga a riga, kJ e kcal ricavati l'uno dall'altro, controllo delle calorie che avvisa senza bloccare, sodio dal sale. Gli alimenti personali vengono prima dei generici nella ricerca, si modificano e si eliminano dalla scheda; il diario non cambia. Restano: voci facoltative dell'etichetta, categoria (RF-05), porzione dichiarata e generico di riferimento (RF-17).
     6b: barcode con Open Food Facts (proxy nel backend; scanner `expo-camera`, catena e form precompilato nell'app, fatti; resta da provare sulla development build nuova). Poi la lettura dell'etichetta con l'AI, dopo l'MVP.
  7. ~~Ricette e pasti salvati~~. ~~7a, ricette~~ (RF-20, 21, 22, 23, 24, 26), fatto il 21/11: bozza in memoria, editor `/ricetta` (ingredienti dalla ricerca, resa a porzioni o a peso da cotto), valori per 100 g materializzati e ricalcolati quando cambia un ingrediente, sezione Ricette nella Dispensa, scheda con ingredienti a crudo, "Per porzione" e per 100 g, "Modifica", "Duplica" (si apre la copia) e il peso da cotto di oggi (le voci già registrate non cambiano), "Elimina ricetta" nell'editor, scorciatoie "1 porzione" e "2 porzioni" nel foglio dei grammi, che ora parla anche in ml (`unit`). Flusso Maestro `ricette.yaml`. Tornando dalla ricerca l'editor riceve di nuovo `id` (`dismissTo` sostituisce i parametri). ~~7b, pasti salvati~~ (RF-30, 31, 32), fatto il 22/11: "Salva come pasto" su un pasto con voci in Oggi (nome proposto "Pranzo del 21 novembre"), sezione "Pasti salvati" in cima alla ricerca vuota solo arrivando da un pasto di Oggi (non dal piano né da una ricetta), foglio "Registra «nome»" con i grammi modificabili per quella volta e "Registra a Pranzo"; gli alimenti che non ci sono più vengono saltati e lo si dice. Nella Dispensa la sezione Pasti salvati e la schermata `/pasto/[id]` (nome, grammi, rimozione delle voci, "Elimina pasto salvato"); le voci già nel diario non cambiano. Flusso Maestro `pasti-salvati.yaml`.
  8. ~~Acqua~~ (RF-60, 61), fatto il 22/11: in Oggi una riga sotto gli obiettivi con litri bevuti e target del tipo di giornata ("1,25 di 3 l", senza target "1,25 l" e senza barra), barra graduata, un pulsante per incremento (predefiniti +250 e +500 ml) e "Annulla" per l'ultima aggiunta del giorno mostrato; nel Piano il quinto campo "Acqua (ml)" nella scheda del tipo (senza storia: vale il valore di adesso) e "Incrementi dell'acqua" (da uno a tre interi tra 50 e 2000 ml, nelle impostazioni dell'utente `user_setting`). Tabelle `water_entry`, `day_type_water`, `user_setting` (migrazione 11); la sincronizzazione dovrà portarle con le altre. Flusso Maestro `acqua.yaml`. ~~Peso~~ (RF-70, RF-57), fatto il 23/11: in Andamento "Peso di oggi" con "Pesati" (foglio col tastierino a virgola, un decimale, da 20 a 400 kg; una pesata al giorno, la seconda sostituisce la prima), "Media 7 giorni" (solo i giorni con una pesata), variazione settimanale in kg e % rispetto alla media di sette giorni prima, grafico SVG degli ultimi 30 giorni (punti e linea della media, asse zoomato) e ultime 14 pesate da correggere o eliminare con un tocco. In Oggi, accanto alle proteine, "2,1 g/kg" (proteine registrate del giorno sulla media mobile di quel giorno; niente senza pesate; le proteine per pasto di RF-57 restano da fare). Tabella `weight_entry` (migrazione 12, `source` manual o health per la futura lettura da Salute); la sincronizzazione dovrà portarla. Il tastierino ha l'opzione `decimal` (virgola al posto di Tara). Le scorciatoie del foglio dei grammi si leggono "grammi". Flusso Maestro `peso.yaml`. Il passo 8 è completo.
  9. Immagine della giornata (RF-47), pasti configurabili, colori dei macro. Poi la build per il telefono (con SMTP) e il gate: due settimane senza FatSecret.
     - ~~Pasti configurabili~~ (RF-40), fatto il 24/11: in Profilo, riga "Pasti della giornata" che apre `/pasti` (intestazione propria): nome modificabile, orario facoltativo "HH:MM" che propone il pasto quando si registra, frecce su e giù, elimina con conferma e "Aggiungi un pasto". Un pasto con voci di diario o di piano, o l'ultimo rimasto, non si elimina (`mealSlotsStore`, `MealSlotError`). La scheda alimento rilegge i pasti al focus; Oggi, Piano e ricerca già lo facevano. Dopo la revisione: un pasto con voci non si elimina ma si archivia (`archived_at`, migrazione 13; "Archivia" e "Ripristina" in `/pasti`, Oggi lo mostra solo nei giorni con voci), nomi unici tra gli attivi, le voci di piano di un tipo eliminato non bloccano l'eliminazione. Aprire dal pulsante "Aggiungi" di un pasto archiviato in Oggi propone un altro pasto nella scheda alimento (da rifinire). Flusso Maestro `pasti-giornata.yaml`.
     - ~~Colori dei macro~~ (RF-59), fatto il 28/11: in Profilo "Colori dei macro" apre `/colori` (intestazione propria): per ogni macro il predefinito e sei tinte in una riga (`src/theme/macroColors.ts`, distanti almeno ΔE 10 nella tavolozza e 15 tra macro), salvate subito in `user_setting` (`macro_colors`) e applicate in un solo punto, `useTheme()`, tramite `MacroColorsProvider` (logica in `macroColorsController.ts`, testata: rilettura a ogni accesso, coda delle scritture, ripristino dopo un errore). Una tinta sotto 4,5:1 si corregge da sola e lo si dice (oggi Bordeaux nel tema scuro e Limone nel chiaro); "Ripristina i colori predefiniti" chiede conferma. Flusso Maestro `colori.yaml`, con un riavvio senza cancellare lo stato (`subflows/riavvia.yaml`).
     - ~~Immagine della giornata~~ (RF-47), fatta il 02/12: icona "Condividi la giornata" nell'intestazione di Oggi (disattivata su un giorno senza voci né acqua) che cattura in PNG una vista fuori schermo (`DayImage`, contenuto in `domain/dayImage.ts`, testato) e apre il foglio di sistema; etichetta bianca e nera con totali contro il piano ("≥" se incompleti), pasti, acqua e le sole fonti presenti nello snapshot delle voci (`reference` → CIQUAL, `open_food_facts`, `manual`/`label` → "Inserito a mano", `estimated` → "Calcolato da ricette"); nessun dato personale. I colori dei macro non si applicano (carta e inchiostro). `react-native-view-shot` e `expo-sharing` sono moduli nativi caricati con `import()` solo al tocco: servono nella nuova development build. Flusso Maestro `condividi.yaml`, non ancora eseguito. Restano la build per il telefono e il gate.
     - ~~Rimandati dal peso~~ (RF-70), chiusi il 27/11: pesata per un giorno passato ("Aggiungi una pesata", scelta del giorno, media ricalcolata alla lettura), linea della media spezzata sui vuoti, riferimenti "30 giorni fa" e "oggi", token `scrim` usato da GramSheet, WeightSheet e SavedMealSheet (resta il nero scritto a mano nel dialogo "Salva come pasto" di Oggi, da riconciliare dopo il merge con il ridisegno di Oggi). La riga dell'acqua compatta è nel ridisegno di Oggi. Resta g/kg per pasto (RF-57). Flusso `peso.yaml` con la pesata di ieri.
- **Bloccato su Enrico:**
  - Ruleset su `main`: importare `.github/rulesets/main.json` (`docs/processo.md`, "Configurazione di GitHub"). È l'ultimo pezzo della F0.
  - Email vere: Supabase permette di modificare il template solo con un SMTP proprio. Scelta consigliata: Brevo gratuito (300 email al giorno, basta confermare l'indirizzo mittente, senza dominio). Poi il template Magic Link con oggetto "Il tuo codice per Tara" e `{{ .Token }}`. Serve prima della build per il telefono, non per gli e2e.
- **Note pratiche su questa macchina:**
  - Dopo un riavvio Docker Desktop è spento: `Start-Process "C:\Program Files\Docker\Docker\Docker Desktop.exe"`, poi `docker compose -f infra/docker-compose.yml up -d`. Senza, i test del backend falliscono alla connessione.
  - Development build locale (gratis, al posto di EAS): Gradle vuole JDK 17+, ma `JAVA_HOME` di sistema è Zulu 8, quindi `$env:JAVA_HOME='C:\Program Files\Android\Android Studio\jbr'`. Con il limite di 260 caratteri di Windows si compila da una copia corta, `C:\tb`, con i passi di `docs/processo.md`, "Build nativa in locale"; `subst` non funziona con Gradle. Per installarla sopra l'APK preview serve prima `adb uninstall com.enricobalbo.tara` (firma diversa).
  - Su Android con l'edge-to-edge (SDK 58) la finestra non si ridimensiona per la tastiera: una schermata con campi in basso usa `KeyboardAvoidingView` con `behavior="padding"` e un'intestazione propria (così il calcolo parte da 0), come "Nuovo alimento".
  - Emulatore: la scrittura con la penna è spenta (`adb shell settings put secure stylus_handwriting_enabled 0`, `docs/processo.md`). Con un AVD nuovo o azzerato va rifatto, altrimenti `hideKeyboard` dei flussi esce dall'app.
  - Screenshot dell'emulatore da Bash (`adb exec-out screencap -p > file.png`): la redirezione di PowerShell corrompe i PNG. `uiautomator dump` fallisce mentre una barra animata si muove e lascia il file vecchio: meglio lo screenshot.
  - Con la chiave e2e salvata, `[Environment]::SetEnvironmentVariable(..., 'User')` può restare appeso dopo aver scritto il valore: aspetta che tutte le finestre rispondano. Il valore c'è già; la finestra si chiude.
  - Le azioni che creano, cancellano o pagano qualcosa nei pannelli di Render, Supabase e GitHub le fa Enrico, salvo autorizzazione esplicita. L'08/11, con l'autorizzazione, Claude ha creato un servizio Render dal Chrome "Browser 2", dove Enrico ha la sessione di Render; il controllo dei permessi ha comunque bloccato la cancellazione, che resta a Enrico. Le letture sono possibili: MCP di Supabase per log, advisor e SQL sullo schema o sul catalogo, mai sulle tabelle personali di produzione (`docs/processo.md`, "Accesso ai dati personali"); `gh` per PR, run e nomi dei segreti.
  - Gli agenti in background dei workflow si sono bloccati per ore sulle ricerche (ricognizione del 01/11). Per lavori brevi conviene procedere direttamente.

## Da dove nasce

Enrico è un AI engineer e un appassionato di bodybuilding. Usa la versione gratuita di FatSecret e la trova limitante: contatore acqua, scanner di etichette, pasti personalizzati e altre funzioni utili sono a pagamento. Vuole un'app sua, in italiano, che copra le esigenze di un bodybuilder e usi l'AI per togliere lavoro ricorrente. All'inizio la usa solo lui; se funziona, la installeranno anche alcuni amici, e servirà un'infrastruttura web.

## Cosa ha chiesto, in ordine

1. **Brainstorming e piano incrementale**, con priorità ai requisiti più importanti. Idee AI iniziali: stima dei macro da foto o video per i pasti fuori casa, comandi vocali che si riferiscono ai pasti salvati, avvisi di carenze di micronutrienti, stima dei micronutrienti che l'etichetta non riporta (es. il potassio di un albume).
2. **L'AI è un plus.** Serve come stima solo quando non c'è la tabella nutrizionale. Il flusso base per un alimento nuovo è la lettura dell'etichetta con la fotocamera (macro, nome, categoria, con campi correggibili a mano) oppure il barcode se le informazioni sono pubbliche. Deve poter salvare ricette, es. "pancake1" con albume, avena ecc.
3. **L'utente target pesa tutto.** Un bodybuilder conosce le grammature degli alimenti della sua dieta: il logging va ottimizzato per i grammi.
4. **Distinzione per marca** quando serve.
5. **Funzioni da bodybuilder**: monitoraggio del peso, target calorico, cardio, NEAT, giorni ON e OFF, acqua con target, notifiche per gli integratori dello stack, "e tutto quello che può tornare utile a un bodybuilder".
6. **Scelte architetturali**: nome originale scelto da Claude; usa Android con Google Fit ma vuole poter supportare Apple; lingua italiana con dati che arrivano in inglese, quindi attenzione al layer di traduzione; peso a crudo di default.
7. Creare lo scheletro del progetto, primo commit, e continuare lo sviluppo da Claude Code con Remote Control.

## Decisioni prese

| Tema | Decisione | Perché |
| --- | --- | --- |
| Nome | **Tara** | Il tasto della bilancia, il gesto prima di ogni pesata; richiama il peso a crudo. Esiste un'app di pilates "CORE Tara": verificare gli store prima di pubblicare. |
| Ruolo dell'AI | Trascrive, riconosce, stima quantità; i valori arrivano dal database | Gli studi su LLM e foto di cibo mostrano errori del 40% circa su peso ed energia e oltre il 60% sulle proteine. Separare "cosa c'è nel piatto" dal calcolo nutrizionale migliora l'affidabilità. |
| Micronutrienti mancanti | Ereditati dall'alimento generico collegato (`parent_food_id`), con verifica di coerenza sui macro e metrica di copertura | Esempio guida: l'albume in brick ha solo i macro in etichetta; potassio e sodio arrivano da "albume d'uovo crudo". |
| Client | Expo + TypeScript | Health Connect (Android) e HealthKit (iOS) con librerie mature, OTA con EAS Update. Una PWA non legge i dati salute. |
| Google Fit | Non si integra direttamente: si legge Health Connect | Le API di Google Fit sono supportate fino a fine 2026; Google Fit scrive in Health Connect. |
| Dati sul telefono | Local-first con SQLite e coda di sync | Ricerca istantanea, uso offline sui mezzi. |
| Backend | FastAPI + Postgres/pgvector; chiavi AI solo lato server | Stesso linguaggio di pipeline ed eval. |
| Traduzione | Una volta, nella pipeline, come dato versionato; glossario + validatori deterministici | Vedi `docs/requisiti.md`, sezione "Layer di traduzione". |
| Catalogo | CIQUAL 2025 al posto di CIQUAL 2020 + CALNUT; proteine ed energia come in etichetta (N × 6,25); tracce e "< x" = 0 con confidenza ridotta | Versione più recente (19/11/2025); generici e prodotti di marca confrontabili; un valore trascurabile non è un valore mancante. |
| Notifiche | Locali, programmate dall'app | Funzionano offline, nessun server di push. |
| MVP | Fase F1, senza AI oltre alla lettura etichette; gate: due settimane senza FatSecret | Se il logging base non è più veloce di FatSecret, l'AI non lo salva. |

## Casi d'uso reali da tenere presenti

- Carb cycling: tipi di giornata con target diversi (OFF, ON per sessione Upper/Lower, giorno High), con proteine costanti.
- Sale arricchito di potassio pesato in bustine: va registrato come alimento con i suoi micronutrienti, altrimenti sodio e potassio risultano sbagliati.
- Meal prep nei giorni di riposo, con 5–6 pasti pronti portati al lavoro: ricette in teglia con peso da cotto, pasti salvati, copia della giornata.
- Integratori assunti a orari diversi e solo in certi giorni (es. solo nei giorni di allenamento, o esclusi in un tipo di sessione): servono regole sui tipi di giornata.
- Fasi della dieta (cut, reverse, bulk) con tasso settimanale e aggiustamento del target dal trend del peso.

## Stato del repository

Scheletro più processo di sviluppo completo; ancora nessuna funzione di prodotto.

- `apps/mobile`: Expo SDK 58 con Expo Router e quattro tab segnaposto (Oggi, Alimenti, Progressi, Profilo). `src/domain/nutrition.ts` contiene il controllo kcal 4/4/9/2 (RF-15) e la conversione sale → sodio (RF-16), con test Vitest. Verificati typecheck, lint, test e bundle Android.
- `services/api`: FastAPI con `/health`, configurazione da variabili `TARA_*`, test.
- `pipelines/catalog`: glossario (`data/glossario.toml`), tabella dei nutrienti in italiano (`data/nutrienti.csv`), validatore di coerenza dello stato crudo/cotto, test.
- `infra/docker-compose.yml`: Postgres 17 con pgvector; con `--profile api` anche il backend in container.
- Processo e CI/CD (`docs/processo.md`, RNF-13 e RNF-14):
  - uv con lockfile e Python 3.12 fissato; mypy `strict`; coverage minima dell'80% su backend, pipeline e `src/domain`; lint dell'app con zero warning; `expo-doctor` in CI.
  - Hook pre-commit, commit-msg e pre-push, con gitleaks, actionlint e Conventional Commits.
  - `ci.yml` con job per pacchetto, scansione dei segreti, build e smoke test dell'immagine dell'API e il controllo aggregato "CI passata"; `pr.yml` controlla il titolo della PR; `cd.yml` pubblica l'immagine su GHCR quando `main` è verde.
  - Dependabot, modelli di PR e issue.
- `docs/strumenti.md`: ricerca su plugin, skill, MCP e librerie, con l'ordine di adozione.
- Test dell'interfaccia (`docs/processo.md`): progetto EAS `@enricobalbo/tara` con `expo-dev-client` e profili `development`, `preview` e `production`; prima development build Android installata sull'emulatore `Pixel_6a`; flusso Maestro di navigazione tra le tab (`npm run e2e:dev`).

### Problemi noti dell'interfaccia

Trovati con la prima verifica sull'emulatore, da risolvere con il design system (F0, passo 5):

- Le tab non hanno icone: compare un `?` al posto del glifo, perché lo scheletro non definisce `tabBarIcon`.
- Quel `?` entra nell'etichetta di accessibilità ("?, Alimenti").
- ~~Manca `expo-splash-screen`~~: aggiunto il 24/12/2026 con l'icona nuova, insieme a `react-native-gesture-handler` (trascinamento dei fogli). Servono una development build e un APK nuovi.

### Azioni manuali in sospeso

Non si possono fare dal repository; dettagli in `docs/processo.md`:

1. Ruleset su `main` (PR obbligatoria, controlli "CI passata" e "Titolo Conventional Commits", squash merge). Sul repository privato serve GitHub Pro (Student Developer Pack) oppure il repository pubblico.
2. ~~`gh`, plugin `expo` e `pyright-lsp`, impostazioni di merge del repository~~: fatti.
3. ~~Scegliere l'hosting~~: Supabase Free + Render Free (vedi `docs/requisiti.md`). Progetto Supabase `tara` creato (`eu-central-1`); restano l'account Render e i segreti (passo 8).

## Prossimi passi (fase F0)

1. ~~**Schema del database**~~: fatto. Tabelle del catalogo e utenti con i vincoli di dominio, migrazione Alembic con i 25 nutrienti, test di integrazione su Postgres (`services/api/migrations`, `tara_api/db`).
2. ~~**Import CIQUAL**~~: fatto con CIQUAL 2025. Download verificato (`tara_catalog.fetch`), mappatura sui 24 nutrienti di Tara che CIQUAL copre (`data/mappatura_ciqual.toml`), snapshot normalizzato con provenienza e confidenza (`tara_catalog.build` → `data/build/ciqual-2025/`). La pipeline usa ora i valori di stato del database (`raw`/`cooked`/`not_applicable`). Il caricamento nel database avviene dopo la traduzione, perché `food.name` richiede il nome italiano.
3. ~~**Traduzione**~~: fatta per tutti i 3.484 alimenti di CIQUAL; layer multi-provider con Pydantic AI, prompt `prompts/traduzione-v3.md`, controlli deterministici sulle sole contraddizioni crudo/cotto, set di valutazione di 53 alimenti, traduzione a lotti con ripresa (`python -m tara_catalog.translate eval|ciqual`). Modello: `gemini-3.1-flash-lite` (vedi `docs/valutazioni.md`). Revisione: `translate revisione` scrive `data/build/ciqual-2025/revisione.csv` per Excel (in alto gli alimenti della dieta); `translate applica` salva le correzioni in `data/revisioni.csv`, versionato, che prevale sulle traduzioni del modello. Le traduzioni sono caricate come `llm` (non riviste) finché Enrico non le rivede. `export ciqual` scrive `data/build/ciqual-2025/catalogo.jsonl`, il contratto con il caricatore del backend.
4. ~~**Caricamento del catalogo**~~: fatto; migrazione `source_code` (unico per fonte, obbligatorio per i generici condivisi) e `python -m tara_api.catalog_load`, che legge `catalogo.jsonl` e inserisce o aggiorna in una transazione; 3.484 alimenti in circa 4 secondi.
5. **API di ricerca**: fatte `GET /v1/foods/search` (sottostringa senza accenti con indice a trigrammi, ogni parola deve comparire, crudo prima del cotto; circa 3 ms sul catalogo reale), `GET /v1/foods/{id}` (scheda con provenienza e confidenza) e `GET /v1/catalog` (snapshot per l'app: 5,5 MB in JSON, 382 KB compresso, ETag per non riscaricarlo). Prove a mano: Swagger su `/docs` e la collezione Postman in `services/api/postman/`. L'autenticazione arriva dopo il gate (passo 10).
6. ~~**Design system**~~: fatto. Stile "Bilancia" con i colori dei dischi e l'etichetta (`docs/design.md`); token in `apps/mobile/src/theme`, logica in `src/domain`, componenti in `src/components`, tab Oggi, Piano, Dispensa, Andamento; catalogo dei componenti solo in sviluppo (`tara://design`, flusso Maestro `design.yaml`). La development build si fa con EAS: in locale su Windows Reanimated supera il limite dei percorsi di CMake. Da riprendere: il foglio dei grammi è un overlay della schermata (l'intestazione resta visibile): quando lo userà la scheda alimento, valutare un modal di Expo Router a tutta finestra; caratteri da incorporare in build con il plugin `expo-font` invece di `useFonts`; i minori rimandati dalla revisione finale (lettore dello schermo che legge "g" e "–", separatore delle migliaia non presente in Archivo, alcuni valori visivi ancora scritti a mano).
7. **App**: fatti SQLite e snapshot del catalogo (`apps/mobile/src/data`).
   - All'avvio l'app scarica `GET /v1/catalog` e lo sostituisce in una transazione: se arriva rotto resta quello di prima, e gli alimenti personali non si toccano.
   - Dopo il primo download chiede solo se il catalogo è cambiato (ETag); senza server usa la copia sul telefono.
   - Ricerca e scheda leggono da SQLite con le regole del backend (senza accenti, ogni parola deve comparire, crudo prima), tranne la somiglianza a trigrammi.
   - Stato e "Aggiorna catalogo" nel menu Sviluppo del profilo; flusso Maestro `catalogo.yaml` (tag `api`, serve il backend acceso).
   - Compromesso: le build preview bloccano l'HTTP in chiaro, quindi per provarle con il backend locale serve `expo-build-properties` (`usesCleartextTraffic`) oppure il backend online.
   - Fatte anche ricerca e scheda alimento:
     - la barra "Cerca un alimento" sta sopra le tab; accanto c'è il pulsante dello scanner (RF-10);
     - la ricerca cerca a ogni lettera sul telefono (circa 1 ms per query sul catalogo reale) e tratta l'apostrofo tipografico e le legature come `unaccent`;
     - la scheda mostra l'etichetta per 100 g e la fonte (lo snapshot è al formato 2, con `source`; sul telefono è la migrazione v2);
     - il foglio dei grammi, per decisione di Enrico, in F0 **calcola soltanto**: "Usa 200 g" riporta l'etichetta a 200 g, e dallo stesso foglio si passa alla variante cruda o cotta. Il diario arriva in F1.
   - Attribuzione di CIQUAL (RNF-10) nel profilo, sezione "Fonti dei dati".
   - Doppioni del catalogo risolti: la cottura arriva dalla traduzione fino all'app (food.cooking, snapshot formato 3, migrazione v3 sul telefono) e le correzioni rivedute da Enrico stanno in pipelines/catalog/data/revisioni.csv (47 allora, 88 alimenti dal 16/11 con la PR #41). L'export si ferma se due alimenti sembrerebbero uguali nell'app (stessi nome e cottura, entrambi cotti o entrambi no: crudo e n.a. non hanno etichetta); il vincolo ex_food_shared_name_state_cooking fa lo stesso nel database, al commit. Su un database locale con il catalogo vecchio: alembic upgrade 6794f1e91aaf, poi catalog_load, poi alembic upgrade head.
   - Flusso Maestro `ricerca.yaml` (tag `api`). Sull'emulatore Gboard propone a volte la prova della penna e si prende il testo digitato: i flussi la chiudono e riscrivono.
Ordine approvato da Enrico il 31/10/2026 per chiudere la F0: prima il backend online, poi il gate sul telefono, poi l'autenticazione. USDA è rimandato a quando manca un generico della dieta reale.

8. ~~**Backend online**~~: fatto l'08/11/2026 (PR #32, #33, #34). Supabase Free per Postgres e Render Free per l'API, con i vincoli verificati in `docs/requisiti.md`; procedura e segreti in `docs/processo.md`, "Delivery" e "Segreti".
   - **Fatto, PR #32 (`64a9f99`):**
     - sicurezza per riga su tutte le tabelle, imposta da un test;
     - ID stabili (uuid5 da fonte e codice) per i generici;
     - `/ready` che interroga il database e `release` (SHA dell'immagine) in `/health`;
     - pool adatto al pooler di Supabase;
     - ETag che regge i proxy (`W/`, liste, `*`);
     - nell'app, attesa del risveglio di Render al primo download (90 s, poi nuovi tentativi per circa un minuto);
     - documenti e `infra/supabase/bootstrap.sql`.
   - **Supabase, fatto e verificato il 07/11/2026.** Progetto `tara`, ref `fbwlepzrrvtngvbyktiv`, `eu-central-1`, piano Free.
     - Estensioni `unaccent` e `pg_trgm` nello schema `extensions`.
     - Schema alla revisione `3cf402a41280`.
     - Catalogo caricato: 3.484 alimenti, 13.438 nomi, 68.817 valori, tutti con ID stabile.
     - Data API spenta: nei log di PostgREST compare `db-schemas=pg_pgrst_no_exposed_schemas` e le richieste ricevono 503 `PGRST002`, che è l'effetto atteso.
     - Advisor di sicurezza: solo l'avviso informativo `rls_enabled_no_policy`, voluto.
     - Connessione: *session pooler* `aws-1-eu-central-1.pooler.supabase.com:5432`, utente `tara.fbwlepzrrvtngvbyktiv`, database `postgres`, con `?sslmode=require`. L'host `aws-0-…` non conosce il progetto.
     - **Ruolo `tara`, dall'08/11.** Due reset della password di `postgres` dal pannello e un riavvio del progetto non hanno cambiato l'impronta in `pg_authid`, e l'editor SQL del pannello ha cominciato a dare 28P01. La causa: su Postgres 17 `postgres` è membro di `supabase_privileged_role`, e `ALTER ROLE postgres` dà «Only superusers can alter privileged roles». Da allora:
       - `tara` possiede le 7 tabelle e `tara_search_text` e ha USAGE su `extensions` (senza, la ricerca dava 500);
       - `postgres` ha i permessi su tabelle presenti e future;
       - la password di `tara` esiste solo nel segreto GitHub e su Render, e si cambia con `python -m tara_api.db_role`;
       - un progetto nuovo crea il ruolo con `infra/supabase/bootstrap.sql`.
     - La password di `postgres` è cambiata il 14/11: il reset dal pannello di Supabase è arrivato al database (impronta in `pg_authid` cambiata), quindi il frammento finito nell'output di una sessione di Claude dell'08/11 non vale più e non serve un ticket al supporto. Tara quella password non la usa: backend e migrazioni usano `tara`.
     - Il progetto riporta `release_channel: withdrawn` e una data di creazione anteriore alla creazione vera. Causa non trovata; finora nessun effetto.
   - **Render.**
     - Account creato, con la credenziale del registry `ghcr-tara`: token GitHub *classic* con solo `read:packages`, scadenza un anno. Render scarica l'immagine privata.
     - **Servizio buono: `tara-api-eu`**, `srv-dbnsfkou01pc73dkc95g`, `https://tara-api-eu.onrender.com`, Frankfurt (EU Central), piano Free, progetto `tara-api` / Production. Creato da Claude l'08/11 con l'autorizzazione di Enrico, con `PORT=8000` e health check `/health`. Il primo deploy è andato online in 20 s; `/health` risponde in circa 90 ms contro i 250 ms del servizio in Oregon.
     - Il nome `tara-api` è ancora preso dal servizio in Oregon. Il modulo propone come nome il riferimento dell'immagine (`tara-api:latest`): da lì veniva l'URL `tara-api-latest`. Il *Pre-Deploy Command* è bloccato sul piano Free.
     - Il servizio `tara-api` in Oregon (`tara-api-latest.onrender.com`) è stato cancellato da Enrico l'08/11. Anche l'access token Supabase usato per creare `tara` è revocato.
     - Segreti GitHub: `RENDER_DEPLOY_HOOK_URL` con l'hook di `tara-api-eu` dall'08/11 alle 11:25 UTC; `TARA_DATABASE_URL` con il ruolo `tara` dalle 15:18 UTC, lo stesso valore impostato su Render.
   - **Seconda PR del passo 8** (PR #33, unita l'08/11 come `d6f77da`, dopo la #34 con le patch di Expo che chiude l'issue #24). Procedura in `docs/processo.md`, "Delivery". Il polling di `/health` è provato in Git Bash contro il servizio in Oregon: release giusta con `/ready` a 503, release diversa e servizio inesistente fanno tutti fallire il job. Cosa contiene:
     - in `cd.yml`, un job dopo la pubblicazione dell'immagine:
       - controlla che i segreti non siano vuoti;
       - esegue `docker run --rm -e TARA_DATABASE_URL "$IMAGE:$SHA" alembic upgrade head`;
       - chiama l'hook con `curl -fsS -G --data-urlencode "imgURL=$IMAGE:$SHA"`, perché l'URL dell'hook contiene già `?key=`;
       - fa polling di `/health` finché `release` coincide con lo SHA, con timeout di 10 minuti e 503 tollerati, poi chiama `/ready`;
       - espone i segreti solo negli `env:` degli step che li usano;
     - un workflow a cron due volte al giorno che chiama `/ready` con nuovi tentativi (`curl --retry 8 --retry-all-errors --retry-delay 15 --max-time 90`), contro la pausa di Supabase dopo 7 giorni senza attività;
     - `EXPO_PUBLIC_API_URL` con l'URL https di Render nei profili `preview` e `production` di `apps/mobile/eas.json`, con un test che lo imponga https: senza, `src/config.ts` ripiega in silenzio sull'emulatore;
     - un ambiente Postman per l'URL di Render, e Newman sulla collezione `services/api/postman/` in un terzo job del CD, senza segreti né token. Lanciato a mano l'08/11 sull'URL online: 22 controlli su 22, ETag compreso;
     - ruolo `tara`: `tara_api.db_role` con i suoi test e `infra/supabase/bootstrap.sql`, provato due volte su un Postgres 17 locale configurato come Supabase;
     - prova a freddo, l'08/11 alle 20:22 UTC dopo 22 minuti senza richieste: la prima `GET /v1/catalog` risponde 200 in 33,7 s, risveglio compreso, entro i 90 s che l'app concede al primo download; a caldo 9,7 s;
     - intestazione di `cd.yml` e `docs/processo.md` aggiornate.
   - Misure con 0,1 CPU e database locale, prima del deploy: snapshot in circa 10 s, 304 in meno di 0,05 s, picco di memoria intorno ai 220 MiB (390 MiB con quattro download insieme). Su Render l'08/11 lo snapshot (5,6 MB, circa 430 kB compressi) richiede 9,7 s a caldo e 33,7 s a freddo; la memoria si legge nelle metriche del servizio.
9. ~~**Gate F0**~~: superato il 18/11/2026. la ricerca di un generico restituisce valori corretti. Percorso della demo: "cerco albume, vedo i valori giusti, inserisco i grammi, funziona offline", da provare dall'inizio su un telefono con una build preview che parla con il backend online, dopo almeno 20 minuti di inattività del server, e poi senza rete. Prima, Enrico rivede i nomi degli alimenti della sua dieta.
   - **Nomi della dieta di Enrico: fatto il 16/11 (PR #41, `2f1c36c`).** Alimenti presi da due screenshot del suo diario.
     - `pipelines/catalog/data/revisioni.csv` ha 88 alimenti rivisti (45 nuovi): alias per plurali e nomi comuni; un nome cambiato (15005 "Gherigli di noce, essiccati" → "Noci sgusciate"); tolti gli alias sbagliati del modello che facevano vincere l'alimento più grasso o sbagliato (petto e coscia di pollo con pelle, pane di tipo 2 per "pane integrale", latte a ridotto contenuto di lattosio, farina di riso, carne di pollo e di gallina con o senza pelle).
     - Ricerca offline dell'app (`apps/mobile/src/data/catalogStore.ts`): un alimento con nome o alias uguale alla ricerca viene subito dopo il criterio del crudo. Prima, sul telefono, 10 ricerche della dieta su 32 davano l'alimento sbagliato (vinceva il nome canonico più corto); dopo, 32 su 32.
     - Verifica: tre agenti di revisione; Newman 22/22 in locale e in produzione; i flussi Maestro reggono; nessun alimento uguale a un altro. Catalogo di produzione ricaricato da Enrico il 16/11 (3.484 aggiornati): 23 ricerche della dieta su 23 corrette sull'API online.
     - Un test della pipeline (`tests/test_translate_cli.py`) leggeva il `revisioni.csv` versionato: ora è isolato.
     - Non coperti da CIQUAL:
       - whey protein, maltodestrine, crema di riso, EAA: prodotti confezionati, da etichetta o barcode in F1;
       - skyr e fiocchi di latte;
       - lo "yogurt alla greca" di CIQUAL è quello francese cremoso (3 g di proteine);
       - 143 alimenti senza energia;
       - "latte" mostra ancora per primo il latte di capra crudo, perché il crudo viene prima del nome esatto.
    - **Prova sul telefono: superata il 18/11/2026.** APK preview contro Render, dopo più di 20 minuti di inattività del server e poi in modalità aereo: ricerca, valori, grammi e uso offline senza problemi.
      - Prima, PR #45: `/ready` scrive nel log perché il database non risponde, senza la password.
      - Prima, PR #46: `npm run e2e` esegue i flussi `api` sulla build preview contro Render.
      - Unico rilievo di Enrico: il primo download non mostra l'avanzamento, non avvisa quando finisce, e la ricerca va rifatta a mano (correzione nel branch `feat/RNF-03-avanzamento-catalogo`).
10. ~~**Autenticazione**~~ con codice via email (Supabase Auth): fatta il 19/11. Resta a Enrico SMTP e template email, necessari solo per le email vere.
    - Decisioni di Enrico: tutta l'app chiusa finché non si accede (il catalogo resta pubblico); iscrizioni chiuse, utenti creati a mano e `shouldCreateUser: false`; nei test un codice generato via admin, nessuna scorciatoia nell'app.
    - API: token verificati con la JWKS pubblica del progetto (ES256/RS256, `aud` e `iss` controllati), `GET /v1/me` crea l'utente con lo stesso id di `auth.users` (#48).
    - App: sessione nel localStorage di expo-sqlite, letta senza rete; `Stack.Protected`; "Esci" solo sul telefono (#49, #51).
    - E2E: `scripts/e2e.mjs` chiede un codice nuovo prima di ogni flusso; il primo download si prova con «Svuota e riscarica il catalogo» del menu Sviluppo, perché il catalogo si scarica già durante l'accesso.
11. **Chiusura della F0**:
    - ruleset su `main`;
    - PR di Dependabot ancora aperte (le patch di Expo sono arrivate con la #34, che ha assorbito la #31);
    - aggiornamento di questo documento.
    - Minori rimandati dei passi 6 e 7:
      - nella scheda alimento non c'è «Indietro» durante il caricamento e `getFood` non gestisce gli errori;
      - «Torna a 100 g» resta visibile dopo «Usa 100 g»;
      - «Usa» fa partire la vibrazione di successo;
      - «Indietro» non fa nulla se si arriva da un deep link;
      - in `SearchField` la dimensione dell'icona è scritta a mano (20);
      - nel profilo la dicitura «dei generici»;
      - `CatalogProvider` non gestisce gli errori;
      - ~~SQLite senza `busy_timeout`~~: risolto il 21/11 (5 s); i pasti e i tipi predefiniti si creano con un'istruzione sola, senza transazione esclusiva, perché durante il download del catalogo fallivano con `SQLITE_BUSY`;
      - nutrienti orfani;
      - nessun confronto di versione oltre all'ETag.
    - Restano per la F1:
      - backup pianificati del database prima dei diari reali;
      - un ruolo del database per l'API senza permessi sullo schema, distinto da `tara` che resta alle migrazioni (con le policy di sicurezza per riga che gli servono);
      - una cache dello snapshot, se le misure su Render la chiederanno.

Prima di toccare API di Expo, leggere `apps/mobile/CLAUDE.md`: Expo cambia a ogni SDK.

## Riferimenti

- Documento vivo dei requisiti: https://claude.ai/artifact/Ks8ELqYdsPiqUY8gtM2tGg
- Fonti dati e licenze: `docs/requisiti.md`, sezione "Fonti dati e licenze". L'attribuzione di CIQUAL (Etalab 2.0) è nel profilo, sezione "Fonti dei dati" (RNF-10).
