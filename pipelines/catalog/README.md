# Catalogo degli alimenti

Trasforma le tabelle nutrizionali pubbliche nel catalogo in italiano che l'app scarica. Si esegue a mano, sul PC, quando il catalogo cambia.

## Costruire il catalogo

Dalla cartella `pipelines/catalog`:

```powershell
uv sync
Copy-Item .env.example .env

uv run python -m tara_catalog.fetch ciqual; uv run python -m tara_catalog.build ciqual
uv run python -m tara_catalog.fetch bls;    uv run python -m tara_catalog.build bls
uv run python -m tara_catalog.fetch usda;   uv run python -m tara_catalog.build usda

uv run python -m tara_catalog.export ciqual
```

Il risultato è `data/build/ciqual-2025/catalogo.jsonl`, da caricare con [`tara_api.catalog_load`](../../services/api/README.md#avvio).

Non serve nessuna chiave: le traduzioni dei nomi sono già in `data/traduzioni.jsonl`.

### Tradurre di nuovo

Serve solo quando cambia la versione di CIQUAL, il modello o il prompt. È l'unico passo che usa un modello AI e riguarda i nomi, mai i valori. Dopo aver scritto `GOOGLE_API_KEY` in `.env`, o scelto un modello locale:

```powershell
uv run python -m tara_catalog.translate ciqual
```

Il comando riprende da dove si era fermato e aggiunge righe in fondo al file. Con un modello o un prompt nuovo, prima di salvare in git si tolgono le righe vecchie: lo controlla un test.

## Come funziona

1. **`fetch`** scarica i file elencati in `data/fonti.toml` e ne verifica l'MD5.
2. **`build`** li porta in un formato unico, con provenienza e affidabilità di ogni valore.
3. **`translate`** traduce i nomi e segnala le contraddizioni, per esempio un alimento crudo tradotto come cotto.
4. **`export`** unisce traduzioni, correzioni a mano e integrazioni dalle altre tabelle. Si ferma se due alimenti sembrerebbero uguali nell'app.

`tara_catalog.crosscheck` confronta CIQUAL con BLS e con la banca dati svizzera, da scaricare e costruire prima con il nome `svizzera`, e trova i valori da rileggere.

## File versionati

Sono in `data/` e, tranne le traduzioni, si modificano a mano. Dopo una modifica si rifanno `export` e caricamento.

| File | Contenuto |
| --- | --- |
| `traduzioni.jsonl` | Traduzioni del modello, scritte da `translate`: non si correggono qui |
| `revisioni.csv` | Nomi corretti a mano: prevalgono sulla traduzione |
| `aggiunte.csv` | Alimenti presi da BLS o USDA perché CIQUAL non li ha |
| `correzioni.csv` | Valori sostituiti perché smentiti da altre tabelle |
| `completamenti.csv` | Minerali che CIQUAL non pubblica |
| `in_dubbio.csv` | Valori da considerare poco affidabili |
| `ricerca.csv` | Alimenti di nicchia, in fondo alla ricerca o nascosti |
| `glossario.toml`, `mappatura_*.toml`, `nutrienti.csv` | Termini, corrispondenze e nutrienti |

Il modello e il prompt si cambiano solo dopo una prova sul [set di valutazione](data/eval/README.md). I risultati sono in [docs/valutazioni.md](../../docs/valutazioni.md).

## Controlli

```powershell
uv run ruff check .; uv run ruff format --check .; uv run mypy; uv run pytest --cov
```

Licenze e attribuzioni delle fonti: [README principale](../../README.md#fonti-dei-dati).
