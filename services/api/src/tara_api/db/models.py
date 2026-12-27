"""Schema del catalogo (RF-03, RNF-04).

Le regole di dominio stanno nel database come vincoli, non solo nel codice: valgono per
l'API, per la pipeline del catalogo e per chiunque scriva nelle tabelle.
"""

from __future__ import annotations

import datetime as dt
import uuid
from datetime import datetime
from decimal import Decimal
from typing import Any

from sqlalchemy import (
    BigInteger,
    Boolean,
    CheckConstraint,
    Date,
    DateTime,
    Float,
    ForeignKey,
    ForeignKeyConstraint,
    Index,
    Integer,
    Numeric,
    SmallInteger,
    Text,
    UniqueConstraint,
    func,
    literal_column,
    text,
)
from sqlalchemy.dialects.postgresql import JSONB, ExcludeConstraint
from sqlalchemy.orm import Mapped, mapped_column, relationship
from sqlalchemy.sql.elements import conv

from tara_api.db.base import Base, new_id, str_enum
from tara_api.enums import (
    REFERENCE_SOURCES,
    BaseUnit,
    FoodSource,
    FoodState,
    Language,
    NameOrigin,
    NutrientUnit,
    Provenance,
    SearchVisibility,
)

SNAKE_CASE_CODE = "~ '^[a-z][a-z0-9_]*$'"


class AppUser(Base):
    """Proprietario dei dati personali.

    `id` è l'id dell'utente in `auth.users` di Supabase (il `sub` del token): `GET /v1/me`
    crea la riga al primo accesso. Nessuna chiave esterna verso `auth.users`, perché lo
    schema `auth` esiste solo su Supabase, non in locale né in CI.
    """

    __tablename__ = "app_user"

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=new_id)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    sync_seq: Mapped[int] = mapped_column(BigInteger, server_default=text("0"))
    """Ultimo numero assegnato alle righe dell'utente: il push lo incrementa sotto lock."""
    purged_seq: Mapped[int] = mapped_column(BigInteger, server_default=text("0"))
    """Fino a qui i tombstone sono stati purgati: un pull con cursore più basso riparte."""
    purged_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    """Ultima pulizia dei tombstone dell'utente."""


class AccountDeletion(Base):
    """Traccia degli account cancellati (RNF-09b): resta dopo la cancellazione dei dati per
    riapplicarla se si ripristina un backup precedente. Contiene solo l'id e la data, niente
    chiave esterna: la riga di `app_user` non c'è più.
    """

    __tablename__ = "account_deletion"

    user_id: Mapped[uuid.UUID] = mapped_column(primary_key=True)
    deleted_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


class Category(Base):
    """Tassonomia fissa delle categorie (RF-05), con un livello di gerarchia o più."""

    __tablename__ = "category"
    __table_args__ = (CheckConstraint(f"code {SNAKE_CASE_CODE}", name="code_format"),)

    code: Mapped[str] = mapped_column(Text, primary_key=True)
    name_it: Mapped[str] = mapped_column(Text)
    parent_code: Mapped[str | None] = mapped_column(
        ForeignKey("category.code", ondelete="RESTRICT"), index=True
    )


class Nutrient(Base):
    """Nutrienti tracciati, nell'ordine in cui si mostrano (tabella scritta a mano)."""

    __tablename__ = "nutrient"
    __table_args__ = (CheckConstraint(f"code {SNAKE_CASE_CODE}", name="code_format"),)

    code: Mapped[str] = mapped_column(Text, primary_key=True)
    name_it: Mapped[str] = mapped_column(Text)
    unit: Mapped[NutrientUnit] = mapped_column(str_enum(NutrientUnit, "unit"))
    display_order: Mapped[int] = mapped_column(SmallInteger, unique=True)


class Food(Base):
    """Alimento generico, prodotto di marca o ricetta.

    `user_id` vuoto: catalogo condiviso dei generici importati dalle tabelle di
    composizione. Valorizzato: catalogo personale dell'utente.
    """

    __tablename__ = "food"
    __table_args__ = (
        CheckConstraint(
            "user_id IS NOT NULL OR source IN ("
            + ", ".join(f"'{source.value}'" for source in REFERENCE_SOURCES)
            + ")",
            name="shared_only_reference_sources",
        ),
        CheckConstraint("length(btrim(name)) > 0", name="name_not_blank"),
        CheckConstraint("barcode ~ '^[0-9]{8,14}$'", name="barcode_format"),
        CheckConstraint("density_g_ml > 0", name="density_positive"),
        CheckConstraint("serving_size > 0", name="serving_size_positive"),
        # Phone names (R7, R8): checks the catalog constraints do not already cover.
        CheckConstraint(
            "serving_name IS NULL OR serving_size IS NOT NULL",
            name=conv("food_serving_name_needs_grams"),
        ),
        # Personal foods only arrive through the sync, generics never do.
        CheckConstraint(
            "user_id IS NULL OR (server_seq IS NOT NULL AND origin_device IS NOT NULL "
            "AND received_at IS NOT NULL)",
            name=conv("personal_food_synced"),
        ),
        # Target of `recipe`'s composite key: a recipe is a food of the same user.
        UniqueConstraint("id", "user_id"),
        CheckConstraint("parent_food_id <> id", name="not_own_parent"),
        # I generici condivisi si ricaricano dalla fonte: il codice li identifica.
        CheckConstraint(
            "user_id IS NOT NULL OR source_code IS NOT NULL", name="shared_has_source_code"
        ),
        CheckConstraint("length(btrim(source_code)) > 0", name="source_code_not_blank"),
        CheckConstraint("length(btrim(cooking)) > 0", name="cooking_not_blank"),
        CheckConstraint("cooking IS NULL OR state = 'cooked'", name="cooking_only_cooked"),
        # Nell'app due generici con stessi nome e cottura, entrambi cotti o entrambi no,
        # sembrerebbero uguali con valori diversi: crudo e n.a. non hanno etichetta. Si
        # controlla al commit: un ricaricamento può scambiare due nomi.
        ExcludeConstraint(
            (text("lower(name)"), "="),
            (text("(state = 'cooked')"), "="),
            (text("coalesce(cooking, '')"), "="),
            name="ex_food_shared_name_state_cooking",
            using="btree",
            where=text("user_id IS NULL"),
            deferrable=True,
            initially="DEFERRED",
        ),
        Index(
            "uq_food_user_id_source_source_code",
            "user_id",
            "source",
            "source_code",
            unique=True,
            postgresql_nulls_not_distinct=True,
            postgresql_where=text("source_code IS NOT NULL"),
        ),
        # Un barcode identifica un solo prodotto per catalogo; lo stesso barcode può
        # stare nei cataloghi personali di utenti diversi.
        Index(
            "uq_food_user_id_barcode",
            "user_id",
            "barcode",
            unique=True,
            postgresql_nulls_not_distinct=True,
            postgresql_where=text("barcode IS NOT NULL"),
        ),
        Index("ix_food_user_id_server_seq", "user_id", "server_seq"),
    )

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=new_id)
    user_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("app_user.id", ondelete="CASCADE"), index=True
    )
    name: Mapped[str] = mapped_column(Text)
    """Nome canonico in italiano, quello mostrato nell'app."""
    brand: Mapped[str | None] = mapped_column(Text)
    category_code: Mapped[str | None] = mapped_column(
        ForeignKey("category.code", ondelete="RESTRICT"), index=True
    )
    barcode: Mapped[str | None] = mapped_column(Text)
    base_unit: Mapped[BaseUnit] = mapped_column(
        str_enum(BaseUnit, "base_unit"), default=BaseUnit.G, server_default=BaseUnit.G.value
    )
    density_g_ml: Mapped[Decimal | None] = mapped_column(Numeric)
    serving_size: Mapped[Decimal | None] = mapped_column(Numeric)
    """Porzione dichiarata, nell'unità base."""
    state: Mapped[FoodState] = mapped_column(
        str_enum(FoodState, "state"), default=FoodState.RAW, server_default=FoodState.RAW.value
    )
    cooking: Mapped[str | None] = mapped_column(Text)
    """Metodo di cottura dei cotti ("al vapore", "lessato"): dettaglio secondario."""
    search_visibility: Mapped[SearchVisibility] = mapped_column(
        str_enum(SearchVisibility, "search_visibility"),
        default=SearchVisibility.NORMAL,
        server_default=SearchVisibility.NORMAL.value,
    )
    """Solo per i generici condivisi: in fondo alla ricerca o nascosti, se di nicchia."""
    parent_food_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("food.id", ondelete="SET NULL"), index=True
    )
    """Alimento generico di riferimento: ricerca, sostituzioni, micronutrienti ereditati."""
    source: Mapped[FoodSource] = mapped_column(str_enum(FoodSource, "source"))
    source_code: Mapped[str | None] = mapped_column(Text)
    """Codice dell'alimento nella fonte (CIQUAL `alim_code`, BLS `BLS Code`, USDA `fdc_id`)."""
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    """Tombstone di un alimento personale eliminato sul telefono."""
    serving_name: Mapped[str | None] = mapped_column(Text)
    """Nome della porzione ("vasetto"); senza nome i grammi valgono "porzione"."""
    # Sync columns, empty for the shared generics (see `SyncColumns`).
    server_seq: Mapped[int | None] = mapped_column(BigInteger)
    origin_device: Mapped[uuid.UUID | None]
    received_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    names: Mapped[list[FoodName]] = relationship(
        back_populates="food", cascade="all, delete-orphan", passive_deletes=True
    )
    nutrient_values: Mapped[list[NutrientValue]] = relationship(
        back_populates="food", cascade="all, delete-orphan", passive_deletes=True
    )


class FoodName(Base):
    """Nomi alternativi per la ricerca: nomi originali delle fonti e alias in italiano."""

    __tablename__ = "food_name"
    __table_args__ = (
        CheckConstraint("length(btrim(name)) > 0", name="name_not_blank"),
        Index(
            "uq_food_name_food_id_lang_lower_name",
            "food_id",
            "lang",
            text("lower(name)"),
            unique=True,
        ),
        # Ricerca per sottostringa senza accenti né maiuscole (trigrammi): "caffe" trova "Caffè".
        Index(
            "ix_food_name_search_text",
            func.tara_search_text(literal_column("name")).label("search_text"),
            postgresql_using="gin",
            postgresql_ops={"search_text": "gin_trgm_ops"},
            postgresql_where=text("lang = 'it'"),
        ),
    )

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=new_id)
    food_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("food.id", ondelete="CASCADE"))
    lang: Mapped[Language] = mapped_column(str_enum(Language, "lang"))
    name: Mapped[str] = mapped_column(Text)
    origin: Mapped[NameOrigin] = mapped_column(str_enum(NameOrigin, "origin"))

    food: Mapped[Food] = relationship(back_populates="names")


class NutrientValue(Base):
    """Un valore per 100 g o 100 ml, sempre con provenienza e confidenza (principio 2).

    Un nutriente sconosciuto non ha riga: un dato mancante non vale zero.
    """

    __tablename__ = "nutrient_value"
    __table_args__ = (
        CheckConstraint("amount_per_100 >= 0", name="amount_not_negative"),
        CheckConstraint("confidence BETWEEN 0 AND 1", name="confidence_range"),
    )

    food_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("food.id", ondelete="CASCADE"), primary_key=True
    )
    nutrient_code: Mapped[str] = mapped_column(
        ForeignKey("nutrient.code", ondelete="RESTRICT"), primary_key=True, index=True
    )
    amount_per_100: Mapped[Decimal] = mapped_column(Numeric)
    provenance: Mapped[Provenance] = mapped_column(str_enum(Provenance, "provenance"))
    confidence: Mapped[float] = mapped_column(Float)

    food: Mapped[Food] = relationship(back_populates="nutrient_values")


# --- Tabelle personali sincronizzate (RNF-03, spec 6.5) -------------------------------------
#
# Same columns and constraint names as the phone (`apps/mobile/src/data/database/schema.ts`),
# with real types. Phone CHECK names are kept verbatim with `conv()`; composite and user foreign
# keys use the naming convention. `food_ref_allowed` (a constraint trigger) lives in the
# migration only.

FOOD_STATES = "('raw', 'cooked', 'not_applicable')"
UNITS = "('g', 'ml')"
LIVE = text("deleted_at IS NULL")


def phone_check(sql: str, name: str) -> CheckConstraint:
    """CHECK con il nome esatto del telefono, senza il prefisso della convenzione."""
    return CheckConstraint(sql, name=conv(name))


def piece_checks(table: str) -> tuple[CheckConstraint, CheckConstraint]:
    """I vincoli di `PieceColumns`, gli stessi del telefono."""
    return (
        phone_check("pieces > 0", f"{table}_pieces_positive"),
        phone_check("piece_name IS NULL OR pieces IS NOT NULL", f"{table}_piece_name_needs_pieces"),
    )


def owned_by_same_user(column: str, parent: str, parent_key: str = "id") -> ForeignKeyConstraint:
    """Figlio e genitore dello stesso utente; al commit, così un lotto può arrivare in
    qualunque ordine."""
    return ForeignKeyConstraint(
        [column, "user_id"],
        [f"{parent}.{parent_key}", f"{parent}.user_id"],
        deferrable=True,
        initially="DEFERRED",
    )


def sync_index(table: str) -> Index:
    """Il pull legge le righe dell'utente in ordine di `server_seq`."""
    return Index(f"ix_{table}_user_id_server_seq", "user_id", "server_seq")


class SyncColumns:
    """Colonne di ogni tabella sincronizzata: proprietario e colonne solo del server."""

    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("app_user.id", ondelete="CASCADE"))
    server_seq: Mapped[int] = mapped_column(BigInteger)
    """Posizione della riga nel cursore dell'utente (`app_user.sync_seq`)."""
    origin_device: Mapped[uuid.UUID]
    """Dispositivo dell'ultima scrittura: decide i pareggi di `updated_at`."""
    received_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )
    """Arrivo sul server: da qui contano i 30 giorni dei tombstone."""


class PieceColumns:
    """Quantità inserita a pezzi (RF-41): "2 uova", o 1,5. I grammi (`quantity`, `grams_raw`)
    restano la verità; questi campi sono la fotografia di come si è inserita la quantità.
    `piece_name` al singolare; NULL con `pieces` valorizzato vuol dire "pezzo"."""

    pieces: Mapped[Decimal | None] = mapped_column(Numeric)
    piece_name: Mapped[str | None] = mapped_column(Text)


def instant() -> Any:
    return mapped_column(DateTime(timezone=True))


class MealSlot(SyncColumns, Base):
    """Pasto della giornata (RF-40)."""

    __tablename__ = "meal_slot"
    __table_args__ = (
        phone_check("length(btrim(name)) > 0", "meal_slot_name_not_blank"),
        phone_check("expected_time ~ '^[0-2][0-9]:[0-5][0-9]$'", "meal_slot_expected_time_valid"),
        UniqueConstraint("id", "user_id"),
        Index(
            "meal_slot_name_once",
            "user_id",
            text("lower(btrim(name))"),
            unique=True,
            postgresql_where=text("deleted_at IS NULL AND archived_at IS NULL"),
        ),
        sync_index("meal_slot"),
    )

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(Text)
    position: Mapped[int] = mapped_column(Integer)
    expected_time: Mapped[str | None] = mapped_column(Text)
    updated_at: Mapped[datetime] = instant()
    deleted_at: Mapped[datetime | None] = instant()
    archived_at: Mapped[datetime | None] = instant()


class DayType(SyncColumns, Base):
    """Tipo di giornata (RF-50). Il trigger "ultimo tipo" del telefono qui non c'è (6.5)."""

    __tablename__ = "day_type"
    __table_args__ = (
        phone_check("length(btrim(name)) > 0", "day_type_name_not_blank"),
        UniqueConstraint("id", "user_id"),
        sync_index("day_type"),
    )

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(Text)
    position: Mapped[int] = mapped_column(Integer)
    updated_at: Mapped[datetime] = instant()
    deleted_at: Mapped[datetime | None] = instant()


class DayTypeTarget(SyncColumns, Base):
    """Target di un tipo di giornata, valido da `valid_from` (RF-51)."""

    __tablename__ = "day_type_target"
    __table_args__ = (
        phone_check(
            "coalesce(kcal, 0) >= 0 AND coalesce(protein_g, 0) >= 0 "
            "AND coalesce(carbs_g, 0) >= 0 AND coalesce(fat_g, 0) >= 0",
            "day_type_target_values_non_negative",
        ),
        owned_by_same_user("day_type_id", "day_type"),
        Index(
            "day_type_target_one_per_day",
            "day_type_id",
            "valid_from",
            unique=True,
            postgresql_where=LIVE,
        ),
        sync_index("day_type_target"),
    )

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True)
    day_type_id: Mapped[uuid.UUID] = mapped_column(index=True)
    valid_from: Mapped[dt.date] = mapped_column(Date)
    kcal: Mapped[Decimal | None] = mapped_column(Numeric)
    protein_g: Mapped[Decimal | None] = mapped_column(Numeric)
    carbs_g: Mapped[Decimal | None] = mapped_column(Numeric)
    fat_g: Mapped[Decimal | None] = mapped_column(Numeric)
    updated_at: Mapped[datetime] = instant()
    deleted_at: Mapped[datetime | None] = instant()


class DayPlan(SyncColumns, Base):
    """Tipo assegnato a un giorno (RF-53)."""

    __tablename__ = "day_plan"
    __table_args__ = (
        owned_by_same_user("day_type_id", "day_type"),
        Index("day_plan_one_per_day", "user_id", "date", unique=True, postgresql_where=LIVE),
        sync_index("day_plan"),
    )

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True)
    date: Mapped[dt.date] = mapped_column(Date)
    day_type_id: Mapped[uuid.UUID] = mapped_column(index=True)
    updated_at: Mapped[datetime] = instant()
    deleted_at: Mapped[datetime | None] = instant()


class DayTypeWater(SyncColumns, Base):
    """Target dell'acqua di un tipo di giornata (RF-61)."""

    __tablename__ = "day_type_water"
    __table_args__ = (
        phone_check("ml > 0", "day_type_water_ml_positive"),
        owned_by_same_user("day_type_id", "day_type"),
        Index("day_type_water_once", "day_type_id", unique=True, postgresql_where=LIVE),
        sync_index("day_type_water"),
    )

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True)
    day_type_id: Mapped[uuid.UUID] = mapped_column(index=True)
    ml: Mapped[Decimal] = mapped_column(Numeric)
    updated_at: Mapped[datetime] = instant()
    deleted_at: Mapped[datetime | None] = instant()


class PlanItem(PieceColumns, SyncColumns, Base):
    """Alimento del piano di un tipo di giornata (RF-130), con la copia dei suoi valori.
    `food_id` senza controllo, come sul telefono: la voce porta la sua copia (principio 7)."""

    __tablename__ = "plan_item"
    __table_args__ = (
        phone_check(f"food_state IN {FOOD_STATES}", "plan_item_food_state_valid"),
        phone_check("quantity > 0", "plan_item_quantity_positive"),
        phone_check(f"unit IN {UNITS}", "plan_item_unit_valid"),
        phone_check("jsonb_typeof(nutrients_snapshot) = 'object'", "plan_item_snapshot_object"),
        owned_by_same_user("day_type_id", "day_type"),
        owned_by_same_user("meal_slot_id", "meal_slot"),
        *piece_checks("plan_item"),
        sync_index("plan_item"),
    )

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True)
    day_type_id: Mapped[uuid.UUID] = mapped_column(index=True)
    meal_slot_id: Mapped[uuid.UUID] = mapped_column(index=True)
    food_id: Mapped[uuid.UUID]
    food_name: Mapped[str] = mapped_column(Text)
    food_state: Mapped[str] = mapped_column(Text)
    quantity: Mapped[Decimal] = mapped_column(Numeric)
    unit: Mapped[str] = mapped_column(Text)
    nutrients_snapshot: Mapped[dict[str, Any]] = mapped_column(JSONB)
    created_at: Mapped[datetime] = instant()
    updated_at: Mapped[datetime] = instant()
    deleted_at: Mapped[datetime | None] = instant()


class DiaryEntry(PieceColumns, SyncColumns, Base):
    """Voce del diario (RF-40, RF-43): valori del momento, non riscritti dopo (principio 7)."""

    __tablename__ = "diary_entry"
    __table_args__ = (
        phone_check(f"food_state IN {FOOD_STATES}", "diary_entry_food_state_valid"),
        phone_check("quantity > 0", "diary_entry_quantity_positive"),
        phone_check(f"unit IN {UNITS}", "diary_entry_unit_valid"),
        phone_check("jsonb_typeof(nutrients_snapshot) = 'object'", "diary_entry_snapshot_object"),
        owned_by_same_user("meal_slot_id", "meal_slot"),
        Index(
            "diary_entry_plan_item_once",
            "user_id",
            "date",
            "plan_item_id",
            unique=True,
            postgresql_where=text("plan_item_id IS NOT NULL AND deleted_at IS NULL"),
        ),
        *piece_checks("diary_entry"),
        sync_index("diary_entry"),
    )

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True)
    date: Mapped[dt.date] = mapped_column(Date)
    meal_slot_id: Mapped[uuid.UUID] = mapped_column(index=True)
    food_id: Mapped[uuid.UUID]
    food_name: Mapped[str] = mapped_column(Text)
    food_state: Mapped[str] = mapped_column(Text)
    quantity: Mapped[Decimal] = mapped_column(Numeric)
    unit: Mapped[str] = mapped_column(Text)
    nutrients_snapshot: Mapped[dict[str, Any]] = mapped_column(JSONB)
    created_at: Mapped[datetime] = instant()
    updated_at: Mapped[datetime] = instant()
    deleted_at: Mapped[datetime | None] = instant()
    plan_item_id: Mapped[uuid.UUID | None]


class FavoriteFood(SyncColumns, Base):
    """Alimento preferito (RF-44): un generico o un alimento dell'utente (`food_ref_allowed`)."""

    __tablename__ = "favorite_food"
    __table_args__ = (
        phone_check(f"food_state IN {FOOD_STATES}", "favorite_food_state_valid"),
        Index("favorite_food_once", "user_id", "food_id", unique=True, postgresql_where=LIVE),
        sync_index("favorite_food"),
    )

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True)
    food_id: Mapped[uuid.UUID]
    food_name: Mapped[str] = mapped_column(Text)
    food_state: Mapped[str] = mapped_column(Text)
    created_at: Mapped[datetime] = instant()
    updated_at: Mapped[datetime] = instant()
    deleted_at: Mapped[datetime | None] = instant()


class Recipe(SyncColumns, Base):
    """Resa di una ricetta (RF-20), alimento personale con `source` 'recipe'. Niente
    `deleted_at`: segue il suo `food`. I valori non viaggiano, li ricalcola il telefono."""

    __tablename__ = "recipe"
    __table_args__ = (
        phone_check("yield_mode IN ('portions', 'weight')", "recipe_yield_mode_valid"),
        phone_check(
            "(yield_mode = 'portions' AND portions > 0 AND cooked_weight_g IS NULL) OR "
            "(yield_mode = 'weight' AND cooked_weight_g > 0 AND portions IS NULL)",
            "recipe_yield_complete",
        ),
        owned_by_same_user("food_id", "food"),
        UniqueConstraint("food_id", "user_id"),
        sync_index("recipe"),
    )

    food_id: Mapped[uuid.UUID] = mapped_column(primary_key=True)
    yield_mode: Mapped[str] = mapped_column(Text)
    portions: Mapped[Decimal | None] = mapped_column(Numeric)
    cooked_weight_g: Mapped[Decimal | None] = mapped_column(Numeric)
    created_at: Mapped[datetime] = instant()
    updated_at: Mapped[datetime] = instant()


class RecipeItem(PieceColumns, SyncColumns, Base):
    """Ingrediente di una ricetta (RF-21), in grammi a crudo: generico o dell'utente."""

    __tablename__ = "recipe_item"
    __table_args__ = (
        phone_check("grams_raw > 0", "recipe_item_grams_positive"),
        phone_check("ingredient_food_id <> recipe_id", "recipe_item_not_itself"),
        owned_by_same_user("recipe_id", "recipe", "food_id"),
        *piece_checks("recipe_item"),
        sync_index("recipe_item"),
    )

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True)
    recipe_id: Mapped[uuid.UUID] = mapped_column(index=True)
    ingredient_food_id: Mapped[uuid.UUID]
    grams_raw: Mapped[Decimal] = mapped_column(Numeric)
    position: Mapped[int] = mapped_column(Integer)
    created_at: Mapped[datetime] = instant()
    updated_at: Mapped[datetime] = instant()
    deleted_at: Mapped[datetime | None] = instant()


class SavedMeal(SyncColumns, Base):
    """Pasto salvato (RF-30)."""

    __tablename__ = "saved_meal"
    __table_args__ = (
        phone_check("btrim(name) <> ''", "saved_meal_name_not_blank"),
        UniqueConstraint("id", "user_id"),
        sync_index("saved_meal"),
    )

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(Text)
    created_at: Mapped[datetime] = instant()
    updated_at: Mapped[datetime] = instant()
    deleted_at: Mapped[datetime | None] = instant()


class SavedMealItem(PieceColumns, SyncColumns, Base):
    """Voce di un pasto salvato (RF-31): stesso utente del pasto, alimento generico o suo."""

    __tablename__ = "saved_meal_item"
    __table_args__ = (
        phone_check(f"food_state IN {FOOD_STATES}", "saved_meal_item_state_valid"),
        phone_check("quantity > 0", "saved_meal_item_quantity_positive"),
        phone_check(f"unit IN {UNITS}", "saved_meal_item_unit_valid"),
        owned_by_same_user("saved_meal_id", "saved_meal"),
        *piece_checks("saved_meal_item"),
        sync_index("saved_meal_item"),
    )

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True)
    saved_meal_id: Mapped[uuid.UUID] = mapped_column(index=True)
    food_id: Mapped[uuid.UUID]
    food_name: Mapped[str] = mapped_column(Text)
    food_state: Mapped[str] = mapped_column(Text)
    quantity: Mapped[Decimal] = mapped_column(Numeric)
    unit: Mapped[str] = mapped_column(Text)
    position: Mapped[int] = mapped_column(Integer)
    created_at: Mapped[datetime] = instant()
    updated_at: Mapped[datetime] = instant()
    deleted_at: Mapped[datetime | None] = instant()


class WaterEntry(SyncColumns, Base):
    """Acqua bevuta (RF-60)."""

    __tablename__ = "water_entry"
    __table_args__ = (
        phone_check("ml > 0", "water_entry_ml_positive"),
        sync_index("water_entry"),
    )

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True)
    date: Mapped[dt.date] = mapped_column(Date)
    ml: Mapped[Decimal] = mapped_column(Numeric)
    created_at: Mapped[datetime] = instant()
    updated_at: Mapped[datetime] = instant()
    deleted_at: Mapped[datetime | None] = instant()


class WeightEntry(SyncColumns, Base):
    """Pesata (RF-70): una al giorno per utente."""

    __tablename__ = "weight_entry"
    __table_args__ = (
        phone_check("kg BETWEEN 20 AND 400", "weight_entry_kg_range"),
        phone_check("source IN ('manual', 'health')", "weight_entry_source_valid"),
        Index("weight_entry_one_per_day", "user_id", "date", unique=True, postgresql_where=LIVE),
        sync_index("weight_entry"),
    )

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True)
    date: Mapped[dt.date] = mapped_column(Date)
    kg: Mapped[Decimal] = mapped_column(Numeric)
    source: Mapped[str] = mapped_column(Text)
    created_at: Mapped[datetime] = instant()
    updated_at: Mapped[datetime] = instant()
    deleted_at: Mapped[datetime | None] = instant()


class Supplement(SyncColumns, Base):
    """Integratore in uso (RF-80, RF-81). `schedule` porta tutta la sua storia: versioni con
    dal/al, dose, unità, momenti e giorni. In una riga sola, così vince l'ultima scrittura per
    intero e due telefoni senza rete non creano due programmi dello stesso integratore."""

    __tablename__ = "supplement"
    __table_args__ = (
        phone_check("length(btrim(name)) > 0", "supplement_name_not_blank"),
        phone_check("jsonb_typeof(schedule) = 'object'", "supplement_schedule_object"),
        phone_check("jsonb_typeof(label_values) = 'object'", "supplement_label_values_object"),
        sync_index("supplement"),
    )

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(Text)
    brand: Mapped[str | None] = mapped_column(Text)
    kind: Mapped[str | None] = mapped_column(Text)
    note: Mapped[str | None] = mapped_column(Text)
    schedule: Mapped[dict[str, Any]] = mapped_column(JSONB)
    label_values: Mapped[dict[str, Any] | None] = mapped_column(JSONB(none_as_null=True))
    """Valori copiati dall'etichetta, per `per` unità di dose; NULL se non inseriti."""
    created_at: Mapped[datetime] = instant()
    updated_at: Mapped[datetime] = instant()
    deleted_at: Mapped[datetime | None] = instant()


class SupplementIntake(SyncColumns, Base):
    """Dose segnata in un giorno, presa o non presa (RF-82); senza riga non è segnata. Nome,
    posto e dose sono una copia del momento (principio 7), quindi niente chiave esterna."""

    __tablename__ = "supplement_intake"
    __table_args__ = (
        phone_check("status IN ('taken', 'skipped')", "supplement_intake_status_valid"),
        phone_check("dose > 0", "supplement_intake_dose_positive"),
        Index(
            "supplement_intake_once",
            "user_id",
            "date",
            "dose_id",
            unique=True,
            postgresql_where=LIVE,
        ),
        sync_index("supplement_intake"),
    )

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True)
    date: Mapped[dt.date] = mapped_column(Date)
    supplement_id: Mapped[uuid.UUID]
    dose_id: Mapped[uuid.UUID]
    """Il momento dentro `supplement.schedule` ("a colazione"), uguale su tutti i telefoni."""
    status: Mapped[str] = mapped_column(Text)
    supplement_name: Mapped[str] = mapped_column(Text)
    place: Mapped[str] = mapped_column(Text)
    dose: Mapped[Decimal] = mapped_column(Numeric)
    unit: Mapped[str] = mapped_column(Text)
    created_at: Mapped[datetime] = instant()
    updated_at: Mapped[datetime] = instant()
    deleted_at: Mapped[datetime | None] = instant()


class UserSetting(SyncColumns, Base):
    """Impostazione dell'utente per chiave; vince l'ultima scrittura, niente `deleted_at`."""

    __tablename__ = "user_setting"
    __table_args__ = (sync_index("user_setting"),)

    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("app_user.id", ondelete="CASCADE"), primary_key=True
    )
    key: Mapped[str] = mapped_column(Text, primary_key=True)
    value: Mapped[str] = mapped_column(Text)
    updated_at: Mapped[datetime] = instant()


class ConsentRecord(SyncColumns, Base):
    """Consenso ai dati di salute (RNF-09a): solo aggiunte, più la revoca."""

    __tablename__ = "consent_record"
    __table_args__ = (
        phone_check("purpose IN ('health_data')", "consent_purpose_valid"),
        phone_check("purpose <> 'health_data' OR age_confirmed", "consent_health_needs_age"),
        sync_index("consent_record"),
    )

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True)
    purpose: Mapped[str] = mapped_column(Text)
    policy_version: Mapped[str] = mapped_column(Text)
    age_confirmed: Mapped[bool] = mapped_column(Boolean)
    granted_at: Mapped[datetime] = instant()
    revoked_at: Mapped[datetime | None] = instant()
    created_at: Mapped[datetime] = instant()
    updated_at: Mapped[datetime] = instant()
    deleted_at: Mapped[datetime | None] = instant()
    app_version: Mapped[str | None] = mapped_column(Text)


class SyncMeta(Base):
    """Una sola riga: l'`epoch` del database. Cambia dopo un ripristino da backup, e ogni
    telefono riparte da zero (spec 6.11)."""

    __tablename__ = "sync_meta"
    __table_args__ = (CheckConstraint("id = 1", name="single_row"),)

    id: Mapped[int] = mapped_column(SmallInteger, primary_key=True)
    epoch: Mapped[uuid.UUID]
