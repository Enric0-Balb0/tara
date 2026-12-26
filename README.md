# Tara

[![CI](https://github.com/Enric0-Balb0/tara/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/Enric0-Balb0/tara/actions/workflows/ci.yml)
[![CD](https://github.com/Enric0-Balb0/tara/actions/workflows/cd.yml/badge.svg?branch=main)](https://github.com/Enric0-Balb0/tara/actions/workflows/cd.yml)

Diario alimentare per chi fa bodybuilding e pesa quello che mangia, interamente in italiano. Prende il nome dal tasto della bilancia: si registra in grammi, a crudo, con pochi tocchi e anche senza rete.

Il repository contiene tutto il progetto: app Android, server, catalogo degli alimenti e documentazione.

## Stato

Tara è un progetto personale, usato ogni giorno da una persona. L'MVP (fase F1) è chiuso da dicembre 2026 ed è in corso la fase F2.

- **App:** solo Android, distribuita come APK. Non è sugli store. Il codice è multipiattaforma, ma iOS non è mai stato provato.
- **Account:** iscrizioni chiuse. L'app si può compilare e provare con un proprio progetto Supabase ([Avvio in locale](#avvio-in-locale)).
- **Limiti noti:** il server usa piani gratuiti e si addormenta quando nessuno lo usa; il database non ha ancora un backup automatico.

Tara non è un dispositivo medico e non dà consigli medici.

## Che cosa fa

| Area | Funzioni |
| --- | --- |
| Diario | Pasti della giornata in grammi, millilitri o pezzi; copia di pasti e giornate; calendario; immagine della giornata da condividere |
| Alimenti | Oltre 3.500 alimenti generici in italiano, scansione del codice a barre con Open Food Facts, alimenti personali scritti dall'etichetta |
| Ricette e pasti salvati | Resa in porzioni o a peso finale, valori calcolati dagli ingredienti |
| Obiettivi e piano | Calorie e macro diversi per tipo di giornata (per esempio allenamento e riposo), piano alimentare, primo accesso guidato |
| Corpo e routine | Peso con media a 7 giorni, acqua, integratori |
| Dati | Uso senza rete, sincronizzazione tra telefono e server, esportazione in JSON, eliminazione dell'account |

**Non ci sono ancora:** lettura dell'etichetta con la fotocamera, notifiche, passi e cardio, stima di un pasto da una foto. L'elenco completo, con priorità e fasi, è in [docs/requisiti.md](docs/requisiti.md).

### Due regole di fondo

1. **L'AI capisce, il database conta.** I valori nutrizionali vengono da un'etichetta o da una tabella pubblicata, mai da un modello. Oggi l'AI serve solo a tradurre i nomi del catalogo; l'app non la usa.
2. **Un dato mancante non vale zero.** Ogni valore porta la sua provenienza e un grado di affidabilità.

## Architettura

```mermaid
flowchart LR
  subgraph phone["Telefono"]
    app["App Expo<br/>React Native"]
    sqlite[("SQLite cifrato<br/>catalogo e diario")]
    app <--> sqlite
  end

  subgraph cloud["Server nell'UE"]
    api["API FastAPI<br/>Render"]
    auth["Supabase Auth<br/>codice via email"]
    pg[("Postgres<br/>Supabase")]
  end

  subgraph pipeline["Pipeline del catalogo, sul PC"]
    sources["CIQUAL, BLS, USDA"] --> steps["Import, traduzione,<br/>revisione"] --> file["catalogo.jsonl"]
  end

  off["Open Food Facts"]

  app -- "accesso" --> auth
  app -- "catalogo, sync,<br/>codici a barre" --> api
  api --> pg
  api -- "prodotti" --> off
  api -. "chiavi pubbliche<br/>dei token" .-> auth
  file -- "caricamento" --> pg
```

- **Prima il telefono.** L'app legge e scrive su SQLite. Le modifiche entrano in una coda e partono in sottofondo; a parità di riga vince la modifica più recente ([progetto della sincronizzazione](docs/progetti/sincronizzazione.md)).
- **Un solo passaggio verso l'esterno.** Il telefono parla con l'API di Tara e con l'accesso di Supabase. Open Food Facts lo interroga il server, senza dati dell'utente.
- **Isolamento nel database.** L'API usa un ruolo soggetto alla sicurezza per riga (RLS): ogni utente vede solo le proprie righe. Le migrazioni usano un ruolo diverso.

| Parte | Tecnologie |
| --- | --- |
| App | Expo SDK 58, React Native, TypeScript `strict`, Expo Router, expo-sqlite con SQLCipher |
| Server | Python 3.12, FastAPI, SQLAlchemy, Alembic, Postgres 17 |
| Catalogo | Python 3.12, Pydantic AI |
| Strumenti | uv, npm, Docker, GitHub Actions, Vitest, pytest, Maestro |

Le scelte e le alternative scartate sono in [docs/requisiti.md, «Architettura»](docs/requisiti.md#architettura).

## Struttura del repository

```
apps/mobile/        App Expo
  src/app/          schermate (Expo Router)
  src/providers/    provider React: database, sessione, consenso, sincronizzazione
  src/components/   componenti dell'interfaccia, generici (ui) e per area
  src/domain/       regole e calcoli, TypeScript puro
  src/data/         database sul telefono e sincronizzazione
  src/theme/        colori, caratteri, spazi
  .maestro/         flussi di prova sull'emulatore
services/api/       API FastAPI, migrazioni, collezione Postman
pipelines/catalog/  import, traduzione e controllo del catalogo
infra/              Postgres locale e preparazione di Supabase
scripts/            prova dell'immagine Docker, usata anche dalla CI
docs/               requisiti, design, processo, privacy
.github/            CI, CD, Dependabot, modelli di issue e PR
```

Ogni pacchetto ha un suo README: [app](apps/mobile/README.md), [API](services/api/README.md), [catalogo](pipelines/catalog/README.md).

## Avvio in locale

I comandi sono per PowerShell e ogni blocco parte dalla radice del repository. Servono Git, Docker, [uv](https://docs.astral.sh/uv/) (installa da solo Python 3.12) e Node 22. Per l'app serve anche Android Studio con un emulatore.

**1. Server e database**

```powershell
docker compose -f infra/docker-compose.yml up -d --wait db
cd services/api
uv sync
uv run alembic upgrade head
uv run uvicorn tara_api.main:app --reload
```

L'API risponde su `http://localhost:8000`, con la documentazione interattiva su [`/docs`](http://localhost:8000/docs). Il database parte senza alimenti: per averli va costruito il [catalogo](pipelines/catalog/README.md#costruire-il-catalogo).

**2. App**

```powershell
cd apps/mobile
npm ci
Copy-Item .env.example .env.local
npx expo run:android
```

- **Expo Go non basta:** il database cifrato richiede una development build, che l'ultimo comando compila e installa sull'emulatore.
- **Accesso:** `.env.example` punta al progetto Supabase di Tara, che non accetta iscrizioni. Per entrare serve un proprio progetto Supabase: indirizzo e chiave pubblica vanno in `.env.local`, l'indirizzo anche in `TARA_SUPABASE_URL` per l'API.
- **Su Windows** la compilazione può superare il limite di lunghezza dei percorsi: la soluzione è in [docs/processo.md](docs/processo.md#test-dellinterfaccia), «Build nativa in locale».

**3. Hook di git**, se vuoi modificare il codice

```powershell
uv tool install pre-commit
pre-commit install
```

La preparazione completa di una macchina è in [docs/processo.md](docs/processo.md#preparare-una-nuova-macchina).

## Test e qualità

| Pacchetto | Comandi |
| --- | --- |
| `apps/mobile` | `npm run typecheck`, `npm run lint`, `npm run test:coverage` |
| `services/api` | `uv run ruff check .`, `uv run ruff format --check .`, `uv run mypy`, `uv run pytest --cov` (con Postgres acceso) |
| `pipelines/catalog` | gli stessi quattro di `services/api`, senza Postgres |

- **Copertura:** minimo 80% in ogni pacchetto. Nell'app riguarda `domain`, `data` e `theme`; schermate e componenti si provano sull'emulatore con i flussi Maestro.
- **CI:** ogni pull request esegue i controlli dei pacchetti modificati e cerca segreti nei commit; su `main` gira tutto. L'immagine Docker viene costruita e avviata prima di essere accettata.
- **Prove sull'emulatore:** sono manuali, fuori dalla CI.

## Rilascio

- **Server:** ogni unione su `main` con la CI verde pubblica l'immagine su GHCR, applica le migrazioni, aggiorna Render, aspetta che risponda la versione nuova e prova l'API con la collezione Postman ([`cd.yml`](.github/workflows/cd.yml)).
- **App:** l'APK si compila e si firma a mano. Gli aggiornamenti a distanza e gli store non sono attivi.

Procedure, regole per le migrazioni e ritorno a una versione precedente: [docs/processo.md, «Delivery»](docs/processo.md#delivery).

## Privacy e sicurezza

Diario, peso, obiettivi e integratori sono trattati come dati di salute (art. 9 GDPR).

- **Sul telefono:** database cifrato con SQLCipher, sessione cifrata con AES-256-GCM, chiavi nel Keystore, nessun backup automatico di Android.
- **Sul server:** dati nell'UE, solo dopo il consenso; senza un consenso attivo la sincronizzazione si ferma.
- **Diritti:** esportazione dei dati ed eliminazione dell'account dall'app.
- **Log:** nessun codice a barre, ricerca, email, token o indirizzo IP nei log dell'API.
- **Codice:** gitleaks cerca segreti a ogni commit e in CI. Le chiavi `sb_publishable_` che si vedono nel codice sono pubbliche per costruzione.

Informativa, valutazione d'impatto e registro dei trattamenti sono in [docs/privacy](docs/privacy/README.md). Sono bozze tecniche, non un parere legale.

## Fonti dei dati

I dati nutrizionali appartengono alle rispettive fonti e seguono le loro licenze, qualunque sia quella del codice. Tara traduce i nomi in italiano e, dove è indicato, integra o corregge i valori.

| Fonte | Uso | Licenza e attribuzione |
| --- | --- | --- |
| [CIQUAL 2025](https://doi.org/10.57745/RDMHWY) | Base del catalogo | [Licence Ouverte / Etalab 2.0](https://www.etalab.gouv.fr/licence-ouverte-open-licence/) · Anses. 2025. Table de composition nutritionnelle des aliments Ciqual, versione del 19/11/2025 |
| [BLS 4.0](https://www.blsdb.de/download) | Alimenti assenti in CIQUAL, minerali mancanti, correzioni | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/deed.it) · Max Rubner-Institut. 2025. Bundeslebensmittelschlüssel (BLS) 4.0 |
| [USDA FoodData Central](https://fdc.nal.usda.gov/) | Singoli alimenti e valori | CC0 1.0 · SR Legacy, 2018 |
| [Open Food Facts](https://world.openfoodfacts.org/) | Prodotti dal codice a barre | © Open Food Facts contributors · database [ODbL](https://opendatacommons.org/licenses/odbl/1-0/), contenuti [DbCL](https://opendatacommons.org/licenses/dbcl/1-0/) |
| [Banca dati svizzera 7.1](https://valorinutritivi.ch/it/downloads/) | Solo confronto: nessun valore entra nel catalogo | Uso libero con citazione · USAV |

I caratteri sono [Archivo](apps/mobile/assets/fonts/OFL.txt), con licenza SIL OFL 1.1.

## Documentazione

L'indice completo è in [docs/README.md](docs/README.md).

- [Requisiti](docs/requisiti.md): funzioni, architettura, modello dei dati, fasi
- [Processo](docs/processo.md): controlli, rilascio, segreti, test
- [Design](docs/design.md) e [testi](docs/testi.md): aspetto e linguaggio dell'app
- [Come contribuire](CONTRIBUTING.md): segnalazioni e modifiche

## Licenza

Il codice non ha una licenza d'uso: si può leggere, ma tutti i diritti restano riservati. I dati e i caratteri seguono le licenze indicate sopra.
