-- Ruolo dell'API (spec 6.5), solo in locale: Postgres esegue questo file alla prima
-- inizializzazione del volume. La password vale solo qui; in produzione la imposta
-- `python -m tara_api.db_role`. Su un volume già esistente il ruolo lo creano i test del
-- backend (tests/database.py) o, a mano, questo stesso file.
-- Permessi e policy arrivano dalla migrazione `api_role`, eseguita da tara.
DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'tara_api') THEN
    CREATE ROLE tara_api LOGIN PASSWORD 'tara_api';
  END IF;
END
$$;
