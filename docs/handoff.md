# Stato del lavoro

Da dove ripartire: che cosa c'è, che cosa resta aperto e che cosa è bloccato. Le decisioni di progetto e la cronaca di F0 e F1 stanno in [storia/handoff-f0-f1.md](storia/handoff-f0-f1.md).

## Riprendere il lavoro (aggiornato al 26/12/2026)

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
- **`main` non è protetto:** il ruleset `.github/rulesets/main.json` non è importato. Enrico ha scelto il repository privato (26/12), e lì il ruleset richiede GitHub Pro.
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

Regole in `docs/processo.md`, sezione "Lavoro con agenti e chat": una chat coordinatrice che non sviluppa e non rilascia, e una chat per ogni lavoro. Stato vivo e code di lavoro in `%USERPROFILE%\tara-wt\coordinamento\STATO.md`, sezione "RIPRENDERE QUI". Restano le regole di sempre: Enrico unico autore di commit e PR; niente stringhe di connessione o chiavi in chat, nel repository o negli screenshot; le azioni nei pannelli di Render, Supabase e GitHub che creano, cancellano o pagano le fa Enrico; build solo in locale, niente EAS senza chiedere; non cancellare `C:\tb`.
