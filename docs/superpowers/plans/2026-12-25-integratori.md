# Integratori: piano

> Esecuzione: in una sessione sola, un task alla volta, test prima del codice, revisione indipendente alla fine.

**Obiettivo:** pagina «Integratori» e spunta unica in Oggi.
**Progetto:** `docs/superpowers/specs/2026-12-25-integratori-design.md`
**Stack:** quello del repository, nessuna dipendenza nuova.

## Vincoli

- Commit in inglese, Conventional Commits, unico autore Enrico.
- Dentro `withTransactionAsync(async (txn) => …)` solo `txn`; le scritture su righe esistenti usano `stampAbove`.
- Solo token del tema; tocco da 44; testo al 130%; 320 dp; mai solo il colore.
- Nessuna dose proposta.

## Da guardare in revisione

1. Telefono aggiornato dopo l'altro: riceve gli integratori già inseriti.
2. Cambio di dose con il giorno già segnato: oggi resta com'era.
3. Pasto archiviato o tipo eliminato: l'integratore non sparisce in silenzio.
4. Doppio tocco su «Tutti presi», o due telefoni sullo stesso giorno: una riga per dose.
5. `schedule` illeggibile: Oggi si apre lo stesso.

## PR 1: dati (`feat/RF-80-integratori`)

- [ ] **1. Server.** Migrazione Alembic, modelli `Supplement` e `SupplementIntake`, righe sul filo, chiave naturale `("date", "dose_id")`, `contract.json`. Test: vincoli per nome, RLS, push/pull, gemelli, purge, export, cancellazione.
- [ ] **2. Telefono, schema 22.** Tabelle, trigger della coda, pull completo dopo l’aggiornamento; `SYNC_TABLES`, `PERSONAL_TABLES`, `NATURAL_KEYS`. Test: migrazione sopra dati esistenti, contratto, pull completo.
- [ ] **3. Dominio** `src/domain/supplements.ts`: `parseSchedule`, `versionOn`, `dosesOn`, `editSchedule`, `suspendSchedule`, `resumeSchedule`, `mapSchedule`, testi. `src/domain/supplementKinds.ts`: `SUPPLEMENT_KINDS`, `searchKinds`.
- [ ] **4. Archivio** `src/data/supplementsStore.ts`: `supplements`, `saveSupplement`, `suspendSupplement`, `resumeSupplement`, `deleteSupplement`, `supplementDay`, `setIntake`, `takeAll`, `undoTakeAll`. Unione per nome e `slotsInUse`.

## PR 2: schermate (`feat/RF-82-spunta-integratori`, sopra la prima)

- [ ] **5. Pagina, scheda, aggiunta:** `integratori.tsx`, `integratore.tsx`, `aggiungi-integratore.tsx`; scanner con `integratore=1`; voce nel Piano.
- [ ] **6. Oggi:** `SupplementsRow.tsx` nella scheda degli obiettivi.
- [ ] **7. Privacy:** informativa, registro, consenso, versione.
- [ ] **8. Flusso Maestro** `integratori.yaml`, `docs/design.md`, prova sull'emulatore, migrazione sopra dati.
- [ ] **9. Revisione indipendente** e correzioni.
