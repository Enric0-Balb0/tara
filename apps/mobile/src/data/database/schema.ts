/**
 * Schema del database sul telefono: catalogo dei generici (RF-01, RF-03) e stato della
 * sincronizzazione. Le regole del backend sono vincoli anche qui; le tabelle sono STRICT,
 * così un valore del tipo sbagliato fallisce invece di finire salvato come testo.
 */

import { keyPragma } from './dbKey';
import { BUSY_TIMEOUT_PRAGMA } from './keyedDatabase';
import type { SqlDatabase } from './sql';

/**
 * Le tabelle sincronizzate al momento della migrazione 18, con le colonne della chiave. Copia
 * congelata di `SYNC_TABLES`: una migrazione già distribuita non si riscrive se il contratto
 * cambia. Una tabella nuova avrà i suoi trigger in una migrazione nuova (lo verifica un test
 * sullo schema, che confronta `sqlite_master` con `SYNC_TABLES`).
 */
const MIGRATION_18_TABLES: readonly { table: string; key: string }[] = [
  'meal_slot',
  'day_type',
  'day_type_target',
  'day_plan',
  'day_type_water',
  'plan_item',
  'diary_entry',
  'favorite_food',
  'food',
  'recipe',
  'recipe_item',
  'saved_meal',
  'saved_meal_item',
  'water_entry',
  'weight_entry',
  'user_setting',
  'consent_record',
].map((table) => ({
  table,
  key: table === 'recipe' ? 'food_id' : table === 'user_setting' ? 'key' : 'id',
}));

const NOW_SQL = "strftime('%Y-%m-%dT%H:%M:%fZ','now')";

/**
 * Accoda (o riaccoda) una riga. `queued_at` cresce sempre: se l'istante è lo stesso (o
 * minore) di quello già in coda, vale quello in coda più un millisecondo, così una modifica
 * fatta subito dopo la lettura del push non viene tolta dalla coda insieme alla vecchia.
 */
const UPSERT_OUTBOX = `ON CONFLICT (user_id, table_name, row_key) DO UPDATE SET
       queued_at = CASE WHEN excluded.queued_at > sync_outbox.queued_at THEN excluded.queued_at
         ELSE strftime('%Y-%m-%dT%H:%M:%fZ', sync_outbox.queued_at, '+0.001 seconds') END,
       attempts = 0, last_error = NULL`;

/** Condizione dei trigger: le scritture della sincronizzazione stessa non si riaccodano. */
const NOT_APPLYING = "NOT EXISTS (SELECT 1 FROM sync_state WHERE key = 'applying')";

/** Trigger che accodano le scritture su una tabella sincronizzata, uno per evento. */
function syncTriggers(table: string, key: string): string[] {
  // Del catalogo condiviso (food con user_id NULL) non si accoda niente.
  const when = table === 'food' ? `NEW.user_id IS NOT NULL AND ${NOT_APPLYING}` : NOT_APPLYING;
  const queue = `INSERT INTO sync_outbox (user_id, table_name, row_key, queued_at)
    VALUES (NEW.user_id, '${table}', json_array(NEW.${key}), ${NOW_SQL})
    ${UPSERT_OUTBOX};`;
  return ['insert', 'update'].map(
    (event) => `
  CREATE TRIGGER ${table}_sync_${event} AFTER ${event.toUpperCase()} ON ${table}
  WHEN ${when}
  BEGIN
    ${queue}
  END;`,
  );
}

/**
 * I valori di un alimento personale non sono righe sul filo: viaggiano dentro il `food`. Una
 * modifica ai valori accoda l'alimento, ma non le ricette (i loro valori si ricalcolano) né
 * il catalogo condiviso (un download ne riscrive migliaia): la WHEN resta una ricerca per
 * chiave.
 */
function nutrientValueTriggers(): string[] {
  return (
    [
      ['insert', 'NEW'],
      ['update', 'NEW'],
      ['delete', 'OLD'],
    ] as const
  ).map(
    ([event, row]) => `
  CREATE TRIGGER nutrient_value_sync_${event} AFTER ${event.toUpperCase()} ON nutrient_value
  WHEN ${NOT_APPLYING}
  BEGIN
    INSERT INTO sync_outbox (user_id, table_name, row_key, queued_at)
    SELECT f.user_id, 'food', json_array(f.id), ${NOW_SQL} FROM food AS f
    WHERE f.id = ${row}.food_id AND f.user_id IS NOT NULL AND f.source IS NOT 'recipe'
      AND f.deleted_at IS NULL
    ${UPSERT_OUTBOX};
  END;`,
  );
}

/**
 * 20: gli alimenti del BLS tedesco nel catalogo. SQLite non cambia un CHECK: la colonna si
 * ricrea. I trigger che la leggono, e quello che accoderebbe ogni alimento personale durante la
 * copia, si tolgono prima e si ricreano identici.
 */
function migration20(): string {
  return `
  DROP TRIGGER nutrient_value_sync_insert;
  DROP TRIGGER nutrient_value_sync_update;
  DROP TRIGGER nutrient_value_sync_delete;
  DROP TRIGGER food_sync_insert;
  DROP TRIGGER food_sync_update;

  ALTER TABLE food ADD COLUMN new_source TEXT
    CONSTRAINT food_source_valid
    CHECK (new_source IN ('ciqual', 'bls', 'usda', 'open_food_facts', 'label', 'manual', 'recipe'));
  UPDATE food SET new_source = source;
  ALTER TABLE food DROP COLUMN source;
  ALTER TABLE food RENAME COLUMN new_source TO source;
${[...syncTriggers('food', 'id'), ...nutrientValueTriggers()].join('\n')}
`;
}

/**
 * 22: integratori (RF-80, RF-81, RF-82). `schedule` porta tutta la storia di un integratore in
 * una riga sola; `supplement_intake` è una dose segnata in un giorno, con la copia di nome,
 * posto e dose, senza riferimento all'integratore (come `diary_entry.food_id`).
 *
 * Un'app più vecchia salta le tabelle che non conosce ma fa avanzare il cursore: gli integratori
 * inseriti intanto su un altro telefono non arriverebbero più. Chi ha già fatto il primo pull
 * chiede quindi un pull completo (`resyncKey`).
 */
function migration22(): string {
  return `
  CREATE TABLE supplement (
    id TEXT PRIMARY KEY NOT NULL,
    user_id TEXT NOT NULL,
    name TEXT NOT NULL
      CONSTRAINT supplement_name_not_blank CHECK (length(trim(name)) > 0),
    brand TEXT,
    kind TEXT,
    note TEXT,
    schedule TEXT NOT NULL
      CONSTRAINT supplement_schedule_json CHECK (json_valid(schedule)),
    label_values TEXT
      CONSTRAINT supplement_label_values_json
      CHECK (label_values IS NULL OR json_valid(label_values)),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT
  ) STRICT;

  CREATE INDEX supplement_user ON supplement (user_id);

  CREATE TABLE supplement_intake (
    id TEXT PRIMARY KEY NOT NULL,
    user_id TEXT NOT NULL,
    date TEXT NOT NULL
      CONSTRAINT supplement_intake_date_valid
      CHECK (date GLOB '[0-9][0-9][0-9][0-9]-[0-1][0-9]-[0-3][0-9]'),
    supplement_id TEXT NOT NULL,
    dose_id TEXT NOT NULL,
    status TEXT NOT NULL
      CONSTRAINT supplement_intake_status_valid CHECK (status IN ('taken', 'skipped')),
    supplement_name TEXT NOT NULL,
    place TEXT NOT NULL,
    dose REAL NOT NULL
      CONSTRAINT supplement_intake_dose_positive CHECK (dose > 0),
    unit TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT
  ) STRICT;

  -- Una dose si segna una volta al giorno: un doppio tocco non la raddoppia.
  CREATE UNIQUE INDEX supplement_intake_once ON supplement_intake (user_id, date, dose_id)
    WHERE deleted_at IS NULL;
${[...syncTriggers('supplement', 'id'), ...syncTriggers('supplement_intake', 'id')].join('\n')}

  INSERT INTO sync_state (key, value)
  SELECT 'resync:' || substr(key, length('initial_pull_done:') + 1), 'supplements'
  FROM sync_state WHERE key LIKE 'initial\\_pull\\_done:%' ESCAPE '\\' AND value = '1'
  ON CONFLICT (key) DO NOTHING;
`;
}

function migration18(): string {
  const parts: string[] = [
    `
  -- Le modifiche personali non ancora inviate: una riga per riga modificata, tolta quando il
  -- server la conferma. row_key è la chiave come JSON ('["<id>"]'). Una voce con last_error è
  -- stata rifiutata dal server e non si rimanda finché la riga non cambia.
  CREATE TABLE sync_outbox (
    user_id TEXT NOT NULL,
    table_name TEXT NOT NULL,
    row_key TEXT NOT NULL,
    queued_at TEXT NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 0,
    last_error TEXT,
    PRIMARY KEY (user_id, table_name, row_key)
  ) STRICT;

  -- Da quale dispositivo viene l'ultima scrittura nota di ogni riga: serve a decidere chi
  -- vince a parità di istante.
  CREATE TABLE sync_row_origin (
    user_id TEXT NOT NULL,
    table_name TEXT NOT NULL,
    row_key TEXT NOT NULL,
    origin_device TEXT NOT NULL,
    PRIMARY KEY (user_id, table_name, row_key)
  ) STRICT;

  -- Il server ammette zero tipi di giornata: una riga scaricata (con 'applying') non deve
  -- essere bloccata dal vincolo "resta almeno un tipo". ensureDayTypes ricrea i predefiniti.
  DROP TRIGGER day_type_keep_last;
  CREATE TRIGGER day_type_keep_last BEFORE UPDATE OF deleted_at ON day_type
  WHEN OLD.deleted_at IS NULL AND NEW.deleted_at IS NOT NULL
    AND NOT EXISTS (SELECT 1 FROM sync_state WHERE key = 'applying')
    AND NOT EXISTS (
      SELECT 1 FROM day_type
      WHERE user_id = NEW.user_id AND deleted_at IS NULL AND id <> NEW.id
    )
  BEGIN
    SELECT RAISE(ABORT, 'day_type_last_one');
  END;
`,
  ];
  for (const { table, key } of MIGRATION_18_TABLES) {
    parts.push(...syncTriggers(table, key));
    const select = `INSERT INTO sync_outbox (user_id, table_name, row_key, queued_at)
  SELECT user_id, '${table}', json_array(${key}), ${NOW_SQL} FROM ${table}
  WHERE ${table === 'food' ? 'user_id IS NOT NULL' : 'true'}
  ON CONFLICT (user_id, table_name, row_key) DO NOTHING;`;
    parts.push(`\n  ${select}`);
  }
  parts.push(...nutrientValueTriggers());
  return parts.join('\n');
}

/** La migrazione `i` porta il database dalla versione `i` alla `i + 1`. Esportate per i test. */
export const MIGRATIONS: readonly string[] = [
  `
  CREATE TABLE nutrient (
    code TEXT PRIMARY KEY NOT NULL,
    name TEXT NOT NULL,
    unit TEXT NOT NULL,
    display_order INTEGER NOT NULL
  ) STRICT;

  -- user_id NULL: catalogo condiviso. Gli alimenti personali (F1) avranno il loro.
  CREATE TABLE food (
    id TEXT PRIMARY KEY NOT NULL,
    user_id TEXT,
    name TEXT NOT NULL,
    state TEXT NOT NULL
      CONSTRAINT food_state_valid CHECK (state IN ('raw', 'cooked', 'not_applicable')),
    base_unit TEXT NOT NULL
      CONSTRAINT food_base_unit_valid CHECK (base_unit IN ('g', 'ml')),
    -- Nomi senza accenti e in minuscolo (searchKey), uno per riga.
    search_text TEXT NOT NULL
  ) STRICT;

  -- Un nutriente sconosciuto non ha riga: mancante non vuol dire zero (principio 2).
  CREATE TABLE nutrient_value (
    food_id TEXT NOT NULL REFERENCES food (id),
    nutrient_code TEXT NOT NULL REFERENCES nutrient (code),
    amount_per_100 REAL NOT NULL
      CONSTRAINT nutrient_value_amount_non_negative CHECK (amount_per_100 >= 0),
    provenance TEXT NOT NULL
      CONSTRAINT nutrient_value_provenance_valid
      CHECK (provenance IN ('label', 'open_food_facts', 'reference', 'estimated', 'manual')),
    confidence REAL NOT NULL
      CONSTRAINT nutrient_value_confidence_range CHECK (confidence BETWEEN 0 AND 1),
    PRIMARY KEY (food_id, nutrient_code)
  ) STRICT, WITHOUT ROWID;

  CREATE TABLE sync_state (
    key TEXT PRIMARY KEY NOT NULL,
    value TEXT NOT NULL
  ) STRICT;
  `,
  // v2: da dove vengono i valori (snapshot del formato 2). NULL per il catalogo scaricato
  // prima: la fonte arriva con il download successivo.
  `
  ALTER TABLE food ADD COLUMN source TEXT
    CONSTRAINT food_source_valid
    CHECK (source IN ('ciqual', 'usda', 'open_food_facts', 'label', 'manual', 'recipe'));
  `,
  // v3: metodo di cottura dei cotti (snapshot del formato 3), dettaglio in secondo piano.
  // NULL per il catalogo scaricato prima: la cottura arriva con il download successivo.
  `
  ALTER TABLE food ADD COLUMN cooking TEXT
    CONSTRAINT food_cooking_valid
    CHECK (cooking IS NULL OR (length(trim(cooking)) > 0 AND state = 'cooked'));
  `,
  // v4: diario (RF-40, RF-43). Già pronto per la sincronizzazione: id UUIDv7 creati sul
  // telefono, updated_at per "vince l'ultima scrittura", deleted_at al posto di DELETE.
  `
  CREATE TABLE meal_slot (
    id TEXT PRIMARY KEY NOT NULL,
    user_id TEXT NOT NULL,
    name TEXT NOT NULL
      CONSTRAINT meal_slot_name_not_blank CHECK (length(trim(name)) > 0),
    position INTEGER NOT NULL,
    expected_time TEXT
      CONSTRAINT meal_slot_expected_time_valid
      CHECK (expected_time IS NULL OR expected_time GLOB '[0-2][0-9]:[0-5][0-9]'),
    updated_at TEXT NOT NULL,
    deleted_at TEXT
  ) STRICT;

  CREATE TABLE diary_entry (
    id TEXT PRIMARY KEY NOT NULL,
    user_id TEXT NOT NULL,
    date TEXT NOT NULL
      CONSTRAINT diary_entry_date_valid
      CHECK (date GLOB '[0-9][0-9][0-9][0-9]-[0-1][0-9]-[0-3][0-9]'),
    meal_slot_id TEXT NOT NULL REFERENCES meal_slot (id),
    -- Nessun riferimento a food: il catalogo si sostituisce, la voce resta con la sua copia.
    food_id TEXT NOT NULL,
    food_name TEXT NOT NULL,
    food_state TEXT NOT NULL
      CONSTRAINT diary_entry_food_state_valid
      CHECK (food_state IN ('raw', 'cooked', 'not_applicable')),
    quantity REAL NOT NULL
      CONSTRAINT diary_entry_quantity_positive CHECK (quantity > 0),
    unit TEXT NOT NULL
      CONSTRAINT diary_entry_unit_valid CHECK (unit IN ('g', 'ml')),
    -- Valori per 100 al momento della registrazione (RF-43), solo i nutrienti noti.
    nutrients_snapshot TEXT NOT NULL
      CONSTRAINT diary_entry_snapshot_json CHECK (json_valid(nutrients_snapshot)),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT
  ) STRICT;

  CREATE INDEX diary_entry_day ON diary_entry (user_id, date);
  CREATE INDEX diary_entry_food_slot ON diary_entry (user_id, food_id, meal_slot_id);
  `,
  // v5: tipi di giornata, target con storico e tipo assegnato a ogni giorno (RF-50, RF-51,
  // RF-53). Come il diario, pronti per la sincronizzazione.
  `
  CREATE TABLE day_type (
    id TEXT PRIMARY KEY NOT NULL,
    user_id TEXT NOT NULL,
    name TEXT NOT NULL
      CONSTRAINT day_type_name_not_blank CHECK (length(trim(name)) > 0),
    position INTEGER NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT
  ) STRICT;

  -- Un target vale da valid_from fino al successivo dello stesso tipo. NULL = non impostato.
  CREATE TABLE day_type_target (
    id TEXT PRIMARY KEY NOT NULL,
    user_id TEXT NOT NULL,
    day_type_id TEXT NOT NULL REFERENCES day_type (id),
    valid_from TEXT NOT NULL
      CONSTRAINT day_type_target_valid_from_valid
      CHECK (valid_from GLOB '[0-9][0-9][0-9][0-9]-[0-1][0-9]-[0-3][0-9]'),
    kcal REAL,
    protein_g REAL,
    carbs_g REAL,
    fat_g REAL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT,
    CONSTRAINT day_type_target_values_non_negative CHECK (
      coalesce(kcal, 0) >= 0 AND coalesce(protein_g, 0) >= 0
      AND coalesce(carbs_g, 0) >= 0 AND coalesce(fat_g, 0) >= 0
    )
  ) STRICT;

  CREATE UNIQUE INDEX day_type_target_one_per_day
    ON day_type_target (day_type_id, valid_from) WHERE deleted_at IS NULL;

  CREATE TABLE day_plan (
    id TEXT PRIMARY KEY NOT NULL,
    user_id TEXT NOT NULL,
    date TEXT NOT NULL
      CONSTRAINT day_plan_date_valid
      CHECK (date GLOB '[0-9][0-9][0-9][0-9]-[0-1][0-9]-[0-3][0-9]'),
    day_type_id TEXT NOT NULL REFERENCES day_type (id),
    updated_at TEXT NOT NULL,
    deleted_at TEXT
  ) STRICT;

  CREATE UNIQUE INDEX day_plan_one_per_day ON day_plan (user_id, date) WHERE deleted_at IS NULL;

  -- Una giornata ha sempre un tipo: l'ultimo tipo di un utente non si elimina.
  CREATE TRIGGER day_type_keep_last BEFORE UPDATE OF deleted_at ON day_type
  WHEN OLD.deleted_at IS NULL AND NEW.deleted_at IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM day_type
    WHERE user_id = NEW.user_id AND deleted_at IS NULL AND id <> NEW.id
  )
  BEGIN
    SELECT RAISE(ABORT, 'day_type_last_one');
  END;
  `,
  // v6: piano alimentare per tipo di giornata (RF-130). Ogni alimento del piano porta la copia
  // dei suoi valori, come una voce del diario; una voce confermata dal piano lo ricorda in
  // plan_item_id, così quel giorno la voce prevista non compare più.
  `
  CREATE TABLE plan_item (
    id TEXT PRIMARY KEY NOT NULL,
    user_id TEXT NOT NULL,
    day_type_id TEXT NOT NULL REFERENCES day_type (id),
    meal_slot_id TEXT NOT NULL REFERENCES meal_slot (id),
    food_id TEXT NOT NULL,
    food_name TEXT NOT NULL,
    food_state TEXT NOT NULL
      CONSTRAINT plan_item_food_state_valid
      CHECK (food_state IN ('raw', 'cooked', 'not_applicable')),
    quantity REAL NOT NULL
      CONSTRAINT plan_item_quantity_positive CHECK (quantity > 0),
    unit TEXT NOT NULL
      CONSTRAINT plan_item_unit_valid CHECK (unit IN ('g', 'ml')),
    nutrients_snapshot TEXT NOT NULL
      CONSTRAINT plan_item_snapshot_json CHECK (json_valid(nutrients_snapshot)),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT
  ) STRICT;

  CREATE INDEX plan_item_day_type ON plan_item (user_id, day_type_id);

  ALTER TABLE diary_entry ADD COLUMN plan_item_id TEXT;

  -- Una voce del piano si conferma una volta al giorno: un doppio tocco non la raddoppia.
  CREATE UNIQUE INDEX diary_entry_plan_item_once
    ON diary_entry (user_id, date, plan_item_id)
    WHERE plan_item_id IS NOT NULL AND deleted_at IS NULL;
  `,
  // v7: alimenti preferiti (RF-44), con nome e stato per mostrarli anche senza il catalogo.
  `
  CREATE TABLE favorite_food (
    id TEXT PRIMARY KEY NOT NULL,
    user_id TEXT NOT NULL,
    food_id TEXT NOT NULL,
    food_name TEXT NOT NULL,
    food_state TEXT NOT NULL
      CONSTRAINT favorite_food_state_valid
      CHECK (food_state IN ('raw', 'cooked', 'not_applicable')),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT
  ) STRICT;

  CREATE UNIQUE INDEX favorite_food_once
    ON favorite_food (user_id, food_id) WHERE deleted_at IS NULL;
  `,
  // v8: alimenti personali inseriti a mano (RF-18, RF-02), pronti per la sincronizzazione
  // come il diario. I nutrienti dell'etichetta ci sono da subito, così un alimento si salva
  // anche prima del primo download; il catalogo ne aggiorna poi nomi e ordine.
  `
  ALTER TABLE food ADD COLUMN brand TEXT;
  ALTER TABLE food ADD COLUMN created_at TEXT;
  ALTER TABLE food ADD COLUMN updated_at TEXT
    CONSTRAINT food_personal_dated
    CHECK (user_id IS NULL OR (created_at IS NOT NULL AND updated_at IS NOT NULL));
  ALTER TABLE food ADD COLUMN deleted_at TEXT;

  INSERT INTO nutrient (code, name, unit, display_order) VALUES
    ('energy_kcal', 'Energia', 'kcal', 0),
    ('energy_kj', 'Energia', 'kJ', 1),
    ('protein_g', 'Proteine', 'g', 2),
    ('carbs_g', 'Carboidrati', 'g', 3),
    ('sugars_g', 'di cui zuccheri', 'g', 4),
    ('fat_g', 'Grassi', 'g', 5),
    ('sat_fat_g', 'di cui saturi', 'g', 6),
    ('fiber_g', 'Fibre', 'g', 7),
    ('salt_g', 'Sale', 'g', 8),
    ('sodium_mg', 'Sodio', 'mg', 9)
  ON CONFLICT (code) DO NOTHING;
  `,
  // v9: ricette (RF-20, RF-21). Una ricetta è un alimento personale (source 'recipe') con la
  // sua resa e i suoi ingredienti; i valori per 100 g stanno in nutrient_value, ricalcolati.
  `
  CREATE TABLE recipe (
    food_id TEXT PRIMARY KEY NOT NULL REFERENCES food (id),
    user_id TEXT NOT NULL,
    yield_mode TEXT NOT NULL
      CONSTRAINT recipe_yield_mode_valid CHECK (yield_mode IN ('portions', 'weight')),
    portions REAL,
    cooked_weight_g REAL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    CONSTRAINT recipe_yield_complete CHECK (
      (yield_mode = 'portions' AND portions > 0 AND cooked_weight_g IS NULL) OR
      (yield_mode = 'weight' AND cooked_weight_g > 0 AND portions IS NULL))
  ) STRICT;

  CREATE TABLE recipe_item (
    id TEXT PRIMARY KEY NOT NULL,
    user_id TEXT NOT NULL,
    recipe_id TEXT NOT NULL REFERENCES recipe (food_id),
    -- Senza riferimento a food, come il diario: un nuovo catalogo può non avere più il generico.
    ingredient_food_id TEXT NOT NULL,
    grams_raw REAL NOT NULL
      CONSTRAINT recipe_item_grams_positive CHECK (grams_raw > 0),
    position INTEGER NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT,
    CONSTRAINT recipe_item_not_itself CHECK (ingredient_food_id <> recipe_id)
  ) STRICT;

  CREATE INDEX recipe_item_recipe ON recipe_item (recipe_id);
  CREATE INDEX recipe_item_ingredient ON recipe_item (ingredient_food_id);
  `,
  // v10: pasti salvati (RF-30, RF-31, RF-32). Un elenco con nome di alimenti e quantità, da
  // registrare in un tocco. Le voci tengono nome e stato come il diario, senza riferimento a
  // food: l'alimento può sparire, la voce allora si salta.
  `
  CREATE TABLE saved_meal (
    id TEXT PRIMARY KEY NOT NULL,
    user_id TEXT NOT NULL,
    name TEXT NOT NULL CONSTRAINT saved_meal_name_not_blank CHECK (trim(name) <> ''),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT
  ) STRICT;

  CREATE TABLE saved_meal_item (
    id TEXT PRIMARY KEY NOT NULL,
    user_id TEXT NOT NULL,
    saved_meal_id TEXT NOT NULL REFERENCES saved_meal (id),
    food_id TEXT NOT NULL,
    food_name TEXT NOT NULL,
    food_state TEXT NOT NULL CONSTRAINT saved_meal_item_state_valid
      CHECK (food_state IN ('raw', 'cooked', 'not_applicable')),
    quantity REAL NOT NULL CONSTRAINT saved_meal_item_quantity_positive CHECK (quantity > 0),
    unit TEXT NOT NULL CONSTRAINT saved_meal_item_unit_valid CHECK (unit IN ('g', 'ml')),
    position INTEGER NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT
  ) STRICT;

  CREATE INDEX saved_meal_item_meal ON saved_meal_item (saved_meal_id);
  `,
  // 11: acqua (RF-60, RF-61): le aggiunte del giorno, il target per tipo di giornata e le
  // impostazioni dell'utente (gli incrementi dei pulsanti).
  `
  CREATE TABLE water_entry (
    id TEXT PRIMARY KEY NOT NULL,
    user_id TEXT NOT NULL,
    date TEXT NOT NULL CONSTRAINT water_entry_date_valid
      CHECK (date GLOB '[0-9][0-9][0-9][0-9]-[0-1][0-9]-[0-3][0-9]'),
    ml REAL NOT NULL CONSTRAINT water_entry_ml_positive CHECK (ml > 0),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT
  ) STRICT;

  CREATE INDEX water_entry_day ON water_entry (user_id, date);

  CREATE TABLE day_type_water (
    id TEXT PRIMARY KEY NOT NULL,
    user_id TEXT NOT NULL,
    day_type_id TEXT NOT NULL REFERENCES day_type (id),
    ml REAL NOT NULL CONSTRAINT day_type_water_ml_positive CHECK (ml > 0),
    updated_at TEXT NOT NULL,
    deleted_at TEXT
  ) STRICT;

  CREATE UNIQUE INDEX day_type_water_once ON day_type_water (day_type_id) WHERE deleted_at IS NULL;

  CREATE TABLE user_setting (
    user_id TEXT NOT NULL,
    key TEXT NOT NULL,
    value TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    PRIMARY KEY (user_id, key)
  ) STRICT;
  `,
  // 12: peso (RF-70): una pesata al giorno per utente, in chili.
  `
  CREATE TABLE weight_entry (
    id TEXT PRIMARY KEY NOT NULL,
    user_id TEXT NOT NULL,
    date TEXT NOT NULL CONSTRAINT weight_entry_date_valid
      CHECK (date GLOB '[0-9][0-9][0-9][0-9]-[0-1][0-9]-[0-3][0-9]'),
    kg REAL NOT NULL CONSTRAINT weight_entry_kg_range CHECK (kg BETWEEN 20 AND 400),
    source TEXT NOT NULL DEFAULT 'manual'
      CONSTRAINT weight_entry_source_valid CHECK (source IN ('manual', 'health')),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT
  ) STRICT;

  CREATE UNIQUE INDEX weight_entry_one_per_day ON weight_entry (user_id, date)
    WHERE deleted_at IS NULL;
  `,
  // 13: un pasto con voci non si elimina, si archivia (RF-40): sparisce dai pasti futuri e
  // Oggi lo mostra solo nei giorni in cui ha voci.
  `
  ALTER TABLE meal_slot ADD COLUMN archived_at TEXT;

  -- Il nome di un pasto attivo è unico per utente, senza maiuscole né spazi ai bordi.
  CREATE UNIQUE INDEX meal_slot_name_once ON meal_slot (user_id, lower(trim(name)))
    WHERE deleted_at IS NULL AND archived_at IS NULL;
  `,
  // 14: porzione dichiarata (RF-02, RF-41): grammi (o ml) e nome facoltativo ("vasetto").
  // I grammi senza nome valgono "porzione"; il nome senza grammi no.
  `
  ALTER TABLE food ADD COLUMN serving_g REAL
    CONSTRAINT food_serving_positive CHECK (serving_g IS NULL OR serving_g > 0);
  ALTER TABLE food ADD COLUMN serving_name TEXT
    CONSTRAINT food_serving_name_needs_grams CHECK (serving_name IS NULL OR serving_g IS NOT NULL);
  `,
  // 15: consenso esplicito ai dati di salute con la dichiarazione dei 18 anni (RNF-09a).
  // Append-only: un nuovo consenso è una riga nuova, la revoca valorizza revoked_at.
  `
  CREATE TABLE consent_record (
    id TEXT PRIMARY KEY NOT NULL,
    user_id TEXT NOT NULL,
    purpose TEXT NOT NULL CONSTRAINT consent_purpose_valid CHECK (purpose IN ('health_data')),
    policy_version TEXT NOT NULL,
    age_confirmed INTEGER NOT NULL
      CONSTRAINT consent_age_confirmed_valid CHECK (age_confirmed IN (0, 1)),
    granted_at TEXT NOT NULL,
    revoked_at TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT,
    -- Tara è solo per maggiorenni: il consenso ai dati di salute vale con i 18 anni dichiarati.
    CONSTRAINT consent_health_needs_age CHECK (purpose <> 'health_data' OR age_confirmed = 1)
  ) STRICT;

  CREATE INDEX consent_record_user ON consent_record (user_id, purpose);
  `,
  // 16: versione dell'app che ha registrato il consenso (RNF-09a), per la prova. NULL nei
  // consensi già dati prima di questa migrazione e quando la versione non è disponibile.
  `
  ALTER TABLE consent_record ADD COLUMN app_version TEXT;
  `,
  // 17: barcode degli alimenti personali (RF-10), normalizzato come nel backend (EAN-13 con
  // lo zero davanti per gli UPC-A). Unico per utente tra gli alimenti non eliminati.
  `
  ALTER TABLE food ADD COLUMN barcode TEXT
    CONSTRAINT food_barcode_valid
    CHECK (barcode IS NULL OR (length(barcode) BETWEEN 8 AND 14 AND barcode NOT GLOB '*[^0-9]*'));

  CREATE UNIQUE INDEX food_barcode_once ON food (user_id, barcode)
    WHERE user_id IS NOT NULL AND barcode IS NOT NULL AND deleted_at IS NULL;
  `,
  // 18: coda delle modifiche personali per la sincronizzazione (RNF-03): i trigger accodano ogni
  // scrittura, e le righe già presenti si accodano subito.
  migration18(),
  // 19: quantità a pezzi (RF-41): come si è inserita la quantità, "2 uova", accanto ai grammi
  // che restano la verità. Una fotografia, come il nome dell'alimento; piece_name al singolare,
  // NULL per "pezzo". ADD COLUMN non fa scattare i trigger della coda: niente da rimandare.
  `
  ALTER TABLE plan_item ADD COLUMN pieces REAL
    CONSTRAINT plan_item_pieces_positive CHECK (pieces IS NULL OR pieces > 0);
  ALTER TABLE plan_item ADD COLUMN piece_name TEXT
    CONSTRAINT plan_item_piece_name_needs_pieces
    CHECK (piece_name IS NULL OR pieces IS NOT NULL);
  ALTER TABLE diary_entry ADD COLUMN pieces REAL
    CONSTRAINT diary_entry_pieces_positive CHECK (pieces IS NULL OR pieces > 0);
  ALTER TABLE diary_entry ADD COLUMN piece_name TEXT
    CONSTRAINT diary_entry_piece_name_needs_pieces
    CHECK (piece_name IS NULL OR pieces IS NOT NULL);
  ALTER TABLE recipe_item ADD COLUMN pieces REAL
    CONSTRAINT recipe_item_pieces_positive CHECK (pieces IS NULL OR pieces > 0);
  ALTER TABLE recipe_item ADD COLUMN piece_name TEXT
    CONSTRAINT recipe_item_piece_name_needs_pieces
    CHECK (piece_name IS NULL OR pieces IS NOT NULL);
  ALTER TABLE saved_meal_item ADD COLUMN pieces REAL
    CONSTRAINT saved_meal_item_pieces_positive CHECK (pieces IS NULL OR pieces > 0);
  ALTER TABLE saved_meal_item ADD COLUMN piece_name TEXT
    CONSTRAINT saved_meal_item_piece_name_needs_pieces
    CHECK (piece_name IS NULL OR pieces IS NOT NULL);
  `,
  migration20(),
  // 21: quanto un generico è visibile nella ricerca (RF-07): quelli di nicchia in fondo o
  // nascosti. Arriva con il catalogo; gli alimenti personali restano sempre normali.
  `
  ALTER TABLE food ADD COLUMN search_visibility TEXT NOT NULL DEFAULT 'normal'
    CONSTRAINT food_search_visibility_valid
    CHECK (search_visibility IN ('normal', 'low', 'hidden'));
  `,
  migration22(),
];

export const SCHEMA_VERSION = MIGRATIONS.length;

export interface InitDatabaseOptions {
  /** Chiave del database cifrato (RNF-15), da `dbKey.ts`; null o assente: database in chiaro. */
  key?: string | null;
  /**
   * Con la chiave, pretende SQLCipher: un binario senza ignora `PRAGMA key` in silenzio e
   * scriverebbe in chiaro credendo di cifrare. Sul telefono sempre true; false nei test,
   * dove node:sqlite non ha SQLCipher.
   */
  requireCipher?: boolean;
}

/**
 * Pragma della connessione e migrazioni fino a `SCHEMA_VERSION`; da `onInit` di SQLiteProvider
 * (`initAppDatabase` in `databaseBoot.ts`).
 * Con la chiave, `PRAGMA key` è la prima istruzione sulla connessione. Subito dopo, e prima di
 * ogni lettura, `busy_timeout`: un'altra connessione può avere il file in mano proprio adesso, e
 * senza attesa Tara non si aprirebbe. Segue una lettura che fa emergere subito una chiave
 * sbagliata, prima di qualunque migrazione.
 */
export async function initDatabase(
  db: SqlDatabase,
  options: InitDatabaseOptions = {},
): Promise<void> {
  const { key = null, requireCipher = false } = options;
  if (key !== null) await db.execAsync(keyPragma(key));
  // Le scritture dell'app si aspettano già in coda (`keyedDatabase.ts`). busy_timeout serve per chi
  // non passa dalla coda, un'altra connessione allo stesso file: aspetta invece di fallire (SQLITE_BUSY).
  await db.execAsync(BUSY_TIMEOUT_PRAGMA);
  if (key !== null) {
    if (requireCipher) {
      const cipher = await db.getFirstAsync<{ cipher_version?: string }>('PRAGMA cipher_version');
      if (!cipher?.cipher_version) {
        throw new Error(
          'SQLCipher non è disponibile in questa build: il database non verrebbe cifrato.',
        );
      }
    }
    await db.getFirstAsync('SELECT count(*) FROM sqlite_master');
  }
  await db.execAsync('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
  const row = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
  for (let version = row?.user_version ?? 0; version < SCHEMA_VERSION; version++) {
    const migration = MIGRATIONS[version] ?? '';
    await db.withExclusiveTransactionAsync(async (txn) => {
      await txn.execAsync(migration);
      await txn.execAsync(`PRAGMA user_version = ${version + 1}`);
    });
  }
}

/**
 * Tabelle di servizio della sincronizzazione che hanno `user_id` ma non sono dati personali da
 * esportare: si svuotano per utente con la pulizia, ma non stanno in `PERSONAL_TABLES`.
 */
export const SYNC_BOOKKEEPING_TABLES: readonly string[] = ['sync_outbox', 'sync_row_origin'];

/**
 * Le tabelle con una colonna `user_id`: i dati personali sul telefono, da pulire (RNF-09b) ed
 * esportare (RNF-09c). L'ordine è quello della pulizia, dai figli ai genitori, così le chiavi
 * esterne non bloccano nessun DELETE (un test lo verifica sullo schema). `sync_state` e
 * `nutrient` non ne fanno parte.
 *
 * Due casi da conoscere:
 * - `food` ha `user_id` NULL per i generici del catalogo: si tolgono solo gli alimenti
 *   dell'utente.
 * - `nutrient_value` non ha `user_id`: appartiene all'utente tramite il suo `food`, quindi
 *   `privacyStore` lo gestisce insieme a `food` (lo prova un test).
 */
export const PERSONAL_TABLES: readonly string[] = [
  'diary_entry',
  'plan_item',
  'day_type_target',
  'day_plan',
  'day_type_water',
  'day_type',
  'meal_slot',
  'favorite_food',
  'recipe_item',
  'recipe',
  'food',
  'saved_meal_item',
  'saved_meal',
  'water_entry',
  'weight_entry',
  'supplement_intake',
  'supplement',
  'user_setting',
  'consent_record',
];
