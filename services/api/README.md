# API di Tara

Server FastAPI: distribuisce il catalogo, sincronizza i dati personali e fa da tramite con Open Food Facts. Gira in produzione come immagine Docker.

## Avvio

Con Docker acceso, dalla radice del repository:

```powershell
docker compose -f infra/docker-compose.yml up -d --wait db
cd services/api
uv sync
uv run alembic upgrade head
uv run uvicorn tara_api.main:app --reload
```

Senza altre impostazioni usa il Postgres locale sulla porta 55432. Per cambiarle copia `.env.example` in `.env`. Senza `TARA_SUPABASE_URL` gli endpoint che richiedono l'accesso rispondono 503.

Per caricare gli alimenti serve il file prodotto dalla [pipeline del catalogo](../../pipelines/catalog/README.md):

```powershell
uv run python -m tara_api.catalog_load ../../pipelines/catalog/data/build/ciqual-2025/catalogo.jsonl
```

## Endpoint

| Endpoint | Accesso | A che cosa serve |
| --- | --- | --- |
| `GET /health`, `GET /ready` | pubblico | Servizio attivo; database raggiungibile |
| `GET /v1/catalog` | pubblico | Catalogo completo per l'uso senza rete |
| `GET /v1/foods/search`, `GET /v1/foods/{food_id}` | pubblico | Ricerca e scheda di un alimento |
| `GET /v1/products/{barcode}` | con token | Prodotto di Open Food Facts, con la categoria della Dispensa (`food_group`, `null` se non si sa) |
| `POST /v1/sync/push`, `GET /v1/sync/pull` | con token | Sincronizzazione dei dati personali |
| `GET /v1/me`, `DELETE /v1/me`, `GET /v1/me/export` | con token | Utente, eliminazione, esportazione |

Il dettaglio è su `http://localhost:8000/docs`. Per le prove a mano c'è una [collezione Postman](postman/README.md).

## Dove sta che cosa

| Percorso | Contenuto |
| --- | --- |
| `src/tara_api/main.py` | Applicazione, `/health` e `/ready` |
| `src/tara_api/foods.py`, `products.py`, `users.py`, `export.py`, `sync.py` | Endpoint, un file per area |
| `src/tara_api/sync_*.py` | Formato, salvataggio e pulizia della sincronizzazione |
| `src/tara_api/auth.py`, `supabase_admin.py` | Verifica dei token e cancellazione dell'utente |
| `src/tara_api/db/` | Modelli e sessioni del database |
| `src/tara_api/catalog_load.py`, `db_role.py` | Comandi da terminale |
| `migrations/` | Migrazioni Alembic |
| `tests/fixtures/sync/contract.json` | Contratto della sincronizzazione, letto anche dai test dell'app |

## Controlli

```powershell
uv run ruff check .; uv run ruff format --check .; uv run mypy; uv run pytest --cov
```

I test creano ed eliminano database temporanei sul Postgres locale. Regole per le migrazioni, rilascio e segreti: [docs/processo.md](../../docs/processo.md#delivery).
