"""Formato sul filo della sync (RNF-03, spec 6.1): righe del telefono e loro conversione.

Le righe viaggiano con i nomi di colonna del telefono: istanti nel formato di
`Date.prototype.toISOString()`, date `YYYY-MM-DD`, numeri JSON, booleani `true`/`false`,
`nutrients_snapshot` come oggetto. Ogni tabella ha un modello che rifiuta colonne in più o
mancanti (tranne le facoltative di `PieceRow`): una riga che non lo rispetta è `rejected` con
`invalid`.

Push, pull ed export usano le stesse conversioni: `parse_row` (filo → valori del database) e
`to_wire` (riga del database → filo).
"""

from __future__ import annotations

import math
import re
import uuid
from collections.abc import Mapping, Sequence
from datetime import UTC, date, datetime
from decimal import Decimal
from typing import Annotated, Any, Literal, NamedTuple, Self, cast

from pydantic import (
    BaseModel,
    BeforeValidator,
    ConfigDict,
    Field,
    StrictBool,
    StrictInt,
    StrictStr,
    model_validator,
)
from sqlalchemy import Table

from tara_api.db import models
from tara_api.enums import BaseUnit, FoodSource, FoodState, Provenance

MIN_SCHEMA_VERSION = 17
"""Versione dello schema del telefono più vecchia che il server accetta: la prima con la
migrazione della sync (R10). Un telefono senza quella migrazione non chiama mai la sync.
Va alzata solo per un cambio del filo non compatibile."""

MAX_ROWS = 500
MAX_BYTES = 1_000_000
CLOCK_TOLERANCE_SECONDS = 5 * 60


class Version(NamedTuple):
    """Versione di una riga: vince la maggiore (spec 6.2)."""

    updated_at: datetime
    origin_device: uuid.UUID


def wins(a: Version, b: Version) -> bool:
    """`a` batte `b`: prima l'istante, poi l'id del dispositivo come testo. È la stessa
    regola del telefono, così due scritture nello stesso millisecondo convergono."""
    return (a.updated_at, str(a.origin_device)) > (b.updated_at, str(b.origin_device))


def to_wire_instant(value: datetime) -> str:
    """Un istante come `Date.prototype.toISOString()`: UTC, millisecondi, `Z`."""
    utc = value.astimezone(UTC)
    return utc.strftime("%Y-%m-%dT%H:%M:%S.") + f"{utc.microsecond // 1000:03d}Z"


# --- Tipi del filo -------------------------------------------------------------------------

_DATE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
# Exactly `Date.prototype.toISOString()`: UTC, milliseconds, `Z`.
_INSTANT = re.compile(r"^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$")


def _instant(value: object) -> datetime:
    if not isinstance(value, str) or not _INSTANT.match(value):
        raise ValueError("istante nel formato di toISOString atteso")
    return datetime.fromisoformat(value).astimezone(UTC)


def _date(value: object) -> date:
    if not isinstance(value, str) or not _DATE.match(value):
        raise ValueError("data YYYY-MM-DD attesa")
    return date.fromisoformat(value)


def _number(value: object) -> Decimal:
    # bool is an int subclass: `true` is not a quantity.
    if isinstance(value, bool) or not isinstance(value, int | float):
        raise ValueError("numero atteso")
    if isinstance(value, float) and not math.isfinite(value):
        raise ValueError("numero finito atteso")
    # repr keeps the shortest decimal form: 82.4 stays 82.4, not 82.40000000000000568.
    return Decimal(repr(value)) if isinstance(value, float) else Decimal(value)


Instant = Annotated[datetime, BeforeValidator(_instant)]
Day = Annotated[date, BeforeValidator(_date)]
Number = Annotated[Decimal, BeforeValidator(_number)]
Text = StrictStr
Integer = StrictInt
JsonObject = dict[str, Any]


class WireRow(BaseModel):
    """Riga di una tabella sincronizzata: tutte le colonne del telefono, niente di più."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    user_id: uuid.UUID
    updated_at: Instant


class MealSlotRow(WireRow):
    id: uuid.UUID
    name: Text
    position: Integer
    expected_time: Text | None
    deleted_at: Instant | None
    archived_at: Instant | None


class DayTypeRow(WireRow):
    id: uuid.UUID
    name: Text
    position: Integer
    deleted_at: Instant | None


class DayTypeTargetRow(WireRow):
    id: uuid.UUID
    day_type_id: uuid.UUID
    valid_from: Day
    kcal: Number | None
    protein_g: Number | None
    carbs_g: Number | None
    fat_g: Number | None
    deleted_at: Instant | None


class DayPlanRow(WireRow):
    id: uuid.UUID
    date: Day
    day_type_id: uuid.UUID
    deleted_at: Instant | None


class DayTypeWaterRow(WireRow):
    id: uuid.UUID
    day_type_id: uuid.UUID
    ml: Number
    deleted_at: Instant | None


class PieceRow(WireRow):
    """Riga con una quantità che si può inserire a pezzi (RF-41): "2 uova". I grammi restano
    la verità. Le uniche colonne facoltative del filo: un'app prima dello schema 19 non le
    manda, e allora valgono NULL, anche al posto di pezzi già salvati. Così chi cambia i
    grammi da un'app vecchia non lascia "2 uova" accanto a 200 g."""

    pieces: Number | None = None
    piece_name: Text | None = None


class PlanItemRow(PieceRow):
    id: uuid.UUID
    day_type_id: uuid.UUID
    meal_slot_id: uuid.UUID
    food_id: uuid.UUID
    food_name: Text
    food_state: Text
    quantity: Number
    unit: Text
    nutrients_snapshot: JsonObject
    created_at: Instant
    deleted_at: Instant | None


class DiaryEntryRow(PieceRow):
    id: uuid.UUID
    date: Day
    meal_slot_id: uuid.UUID
    food_id: uuid.UUID
    food_name: Text
    food_state: Text
    quantity: Number
    unit: Text
    nutrients_snapshot: JsonObject
    created_at: Instant
    deleted_at: Instant | None
    plan_item_id: uuid.UUID | None


class FavoriteFoodRow(WireRow):
    id: uuid.UUID
    food_id: uuid.UUID
    food_name: Text
    food_state: Text
    created_at: Instant
    deleted_at: Instant | None


class WireNutrient(BaseModel):
    """Un valore per 100 di un alimento personale, con provenienza e confidenza."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    code: Text
    amount_per_100: Number
    provenance: Provenance
    confidence: Number


class FoodRow(WireRow):
    """Alimento personale. `user_id`, `source` e gli istanti sono obbligatori anche se il
    telefono li ammette vuoti: viaggiano solo gli alimenti personali (R9)."""

    id: uuid.UUID
    name: Text
    state: FoodState
    base_unit: BaseUnit
    source: FoodSource
    cooking: Text | None
    brand: Text | None
    created_at: Instant
    deleted_at: Instant | None
    serving_g: Number | None
    serving_name: Text | None
    nutrients: list[WireNutrient] | None = None
    """Valori dell'alimento; mai per una ricetta, che il telefono ricalcola (spec 6.1)."""

    @model_validator(mode="after")
    def _nutrients_only_without_recipe(self) -> Self:
        if self.source == FoodSource.RECIPE:
            if self.nutrients:
                raise ValueError("una ricetta non porta valori")
        elif self.nutrients is None:
            raise ValueError("un alimento porta i suoi valori")
        codes = [n.code for n in self.nutrients or []]
        if len(codes) != len(set(codes)):
            raise ValueError("nutriente ripetuto")
        return self


class RecipeRow(WireRow):
    food_id: uuid.UUID
    yield_mode: Literal["portions", "weight"]
    portions: Number | None
    cooked_weight_g: Number | None
    created_at: Instant

    @model_validator(mode="after")
    def _yield_complete(self) -> Self:
        # `recipe_yield_complete` lets NULL portions through (NULL > 0 is NULL): the phone
        # always fills the field of its mode, so the wire requires it.
        if self.yield_mode == "portions":
            complete = self.portions is not None and self.cooked_weight_g is None
        else:
            complete = self.cooked_weight_g is not None and self.portions is None
        if not complete:
            raise ValueError("resa incompleta")
        return self


class RecipeItemRow(PieceRow):
    id: uuid.UUID
    recipe_id: uuid.UUID
    ingredient_food_id: uuid.UUID
    grams_raw: Number
    position: Integer
    created_at: Instant
    deleted_at: Instant | None


class SavedMealRow(WireRow):
    id: uuid.UUID
    name: Text
    created_at: Instant
    deleted_at: Instant | None


class SavedMealItemRow(PieceRow):
    id: uuid.UUID
    saved_meal_id: uuid.UUID
    food_id: uuid.UUID
    food_name: Text
    food_state: Text
    quantity: Number
    unit: Text
    position: Integer
    created_at: Instant
    deleted_at: Instant | None


class WaterEntryRow(WireRow):
    id: uuid.UUID
    date: Day
    ml: Number
    created_at: Instant
    deleted_at: Instant | None


class WeightEntryRow(WireRow):
    id: uuid.UUID
    date: Day
    kg: Number
    source: Text
    created_at: Instant
    deleted_at: Instant | None


class SupplementRow(WireRow):
    id: uuid.UUID
    name: Text
    brand: Text | None
    kind: Text | None
    note: Text | None
    schedule: JsonObject
    label_values: JsonObject | None
    created_at: Instant
    deleted_at: Instant | None


class SupplementIntakeRow(WireRow):
    id: uuid.UUID
    date: Day
    supplement_id: uuid.UUID
    dose_id: uuid.UUID
    status: Text
    supplement_name: Text
    place: Text
    dose: Number
    unit: Text
    created_at: Instant
    deleted_at: Instant | None


class UserSettingRow(WireRow):
    key: Text
    value: Text


class ConsentRecordRow(WireRow):
    id: uuid.UUID
    purpose: Text
    policy_version: Text
    age_confirmed: StrictBool
    granted_at: Instant
    revoked_at: Instant | None
    created_at: Instant
    deleted_at: Instant | None
    app_version: Text | None


WIRE_MODELS: dict[str, type[WireRow]] = {
    "meal_slot": MealSlotRow,
    "day_type": DayTypeRow,
    "day_type_target": DayTypeTargetRow,
    "day_plan": DayPlanRow,
    "day_type_water": DayTypeWaterRow,
    "plan_item": PlanItemRow,
    "diary_entry": DiaryEntryRow,
    "food": FoodRow,
    "favorite_food": FavoriteFoodRow,
    "recipe": RecipeRow,
    "recipe_item": RecipeItemRow,
    "saved_meal": SavedMealRow,
    "saved_meal_item": SavedMealItemRow,
    "water_entry": WaterEntryRow,
    "weight_entry": WeightEntryRow,
    "supplement": SupplementRow,
    "supplement_intake": SupplementIntakeRow,
    "user_setting": UserSettingRow,
    "consent_record": ConsentRecordRow,
}
"""Le tabelle sincronizzate nell'ordine del contratto: genitori prima dei figli."""

ORDER = list(WIRE_MODELS)

TABLES: dict[str, Table] = {
    name: cast(Table, model.__table__)
    for name, model in {
        "meal_slot": models.MealSlot,
        "day_type": models.DayType,
        "day_type_target": models.DayTypeTarget,
        "day_plan": models.DayPlan,
        "day_type_water": models.DayTypeWater,
        "plan_item": models.PlanItem,
        "diary_entry": models.DiaryEntry,
        "food": models.Food,
        "favorite_food": models.FavoriteFood,
        "recipe": models.Recipe,
        "recipe_item": models.RecipeItem,
        "saved_meal": models.SavedMeal,
        "saved_meal_item": models.SavedMealItem,
        "water_entry": models.WaterEntry,
        "weight_entry": models.WeightEntry,
        "supplement": models.Supplement,
        "supplement_intake": models.SupplementIntake,
        "user_setting": models.UserSetting,
        "consent_record": models.ConsentRecord,
    }.items()
}

WIRE_KEYS: dict[str, tuple[str, ...]] = {
    name: ("key",) if name == "user_setting" else ("food_id",) if name == "recipe" else ("id",)
    for name in WIRE_MODELS
}
"""Chiave della riga sul filo (spec 6.1); sul server `user_setting` aggiunge `user_id`."""

SERVER_COLUMNS: dict[str, dict[str, str]] = {"food": {"serving_g": "serving_size"}}
"""Colonne con un nome diverso sul server (spec 6.1). È il `server_columns` del contratto,
che vive fra i test e non entra nell'immagine: un test li tiene uguali."""

EMBEDDED = {"nutrients"}


def wire_columns(table: str) -> list[str]:
    """Colonne del telefono, nell'ordine del modello, senza i figli incorporati."""
    return [c for c in WIRE_MODELS[table].model_fields if c not in EMBEDDED]


def server_column(table: str, column: str) -> str:
    return SERVER_COLUMNS.get(table, {}).get(column, column)


def parse_row(table: str, row: Mapping[str, Any]) -> WireRow:
    """Valida una riga del filo; `KeyError` per una tabella sconosciuta, `ValidationError`
    per una riga che non rispetta il contratto."""
    return WIRE_MODELS[table].model_validate(row)


def server_values(table: str, row: WireRow) -> dict[str, Any]:
    """I valori di una riga validata, con i nomi delle colonne del server."""
    return {server_column(table, c): getattr(row, c) for c in wire_columns(table)}


def wire_key(table: str, row: Mapping[str, Any]) -> dict[str, str]:
    """La chiave di una riga del filo, come testo; vuota se la tabella non esiste."""
    return {c: str(row[c]) for c in WIRE_KEYS.get(table, ()) if c in row}


def _wire_value(value: Any) -> Any:
    if isinstance(value, datetime):
        return to_wire_instant(value)
    if isinstance(value, date):
        return value.isoformat()
    if isinstance(value, Decimal):
        return float(value)
    if isinstance(value, uuid.UUID):
        return str(value)
    return value


def to_wire(
    table: str, row: Mapping[Any, Any], nutrients: Sequence[Mapping[Any, Any]] | None = None
) -> dict[str, Any]:
    """Una riga del database (nomi del server) nel formato del filo. Per un alimento che
    non è una ricetta servono i suoi `nutrient_value` in `nutrients`."""
    wire = {c: _wire_value(row[server_column(table, c)]) for c in wire_columns(table)}
    if table == "food" and wire["source"] != FoodSource.RECIPE:
        wire["nutrients"] = [
            {
                "code": n["nutrient_code"],
                "amount_per_100": _wire_value(n["amount_per_100"]),
                "provenance": n["provenance"],
                "confidence": n["confidence"],
            }
            for n in sorted(nutrients or [], key=lambda n: str(n["nutrient_code"]))
        ]
    return wire


# --- Richiesta e risposta del push ---------------------------------------------------------


class Change(BaseModel):
    """Una riga del telefono; la sua forma si controlla per tabella, riga per riga."""

    model_config = ConfigDict(extra="forbid")

    table: str
    row: dict[str, Any]


class PushRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    device_id: uuid.UUID
    schema_version: StrictInt
    changes: list[Change]


Status = Literal["applied", "stale", "rejected"]


class PushResult(BaseModel):
    """Esito di una riga. `stale` porta la versione del server in `row`, che il telefono
    applica; `rejected` porta il motivo in `reason`."""

    table: str
    key: dict[str, str]
    status: Status
    reason: str | None = None
    row: dict[str, Any] | None = None


class PushResponse(BaseModel):
    results: list[PushResult] = Field(default_factory=list)


# --- Risposta del pull ---------------------------------------------------------------------


class PullResponse(BaseModel):
    """Una pagina di righe dopo il cursore del telefono (spec 6.4).

    `next` è il cursore da mandare al pull dopo: l'ultimo `server_seq` letto, comprese le
    righe dello stesso dispositivo che non viaggiano. Con `reset` la pagina è vuota e il
    telefono riparte da `since=0` con l'`epoch` del server (spec 6.7, 6.11).
    """

    epoch: uuid.UUID
    changes: list[Change]
    next: int
    has_more: bool
    reset: bool


class ConsentMissingResponse(BaseModel):
    """Il 403 del pull (spec 6.9): `changes` ha solo le righe `consent_record` dell'utente.
    Non è una pagina: niente cursore e niente epoch, il telefono non deve avanzare."""

    detail: str
    changes: list[Change]
