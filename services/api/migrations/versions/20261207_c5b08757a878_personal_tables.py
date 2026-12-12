"""personal tables

The personal tables the phone syncs (spec 6.1, 6.5): one per synced table, with the phone's
columns and constraint names and real types, plus the server-only columns `server_seq`,
`origin_device` and `received_at`. `food` gains `deleted_at`, `serving_name` and the same
three columns, empty for the shared generics; `app_user` gains the sync cursor and
`sync_meta` holds the database epoch.

Rules beyond the phone's:
- a child and its parent belong to the same user: composite keys on `UNIQUE (id, user_id)`
  of the parent, checked at commit so a batch can arrive in any order;
- `recipe_item.ingredient_food_id`, `saved_meal_item.food_id` and `favorite_food.food_id`
  reference a shared food or one of the same user: constraint trigger `food_ref_allowed`.
  The API repeats the check to reject single rows (spec 6.5).
No "last day type" trigger: two phones deleting two types would converge to none, and the
phone recreates the defaults (spec 6.5).

The previous image keeps working: it never writes the new tables, and the new `food`
columns are empty for the generics it loads. Personal foods were never written on the
server before the sync; should one exist, it gets sequence numbers here, from a nil device,
so that `personal_food_synced` holds.

Row level security on every new table, with an owner policy for `tara_api`.

Revision ID: c5b08757a878
Revises: 5d1c8e2f7a90
Create Date: 2026-12-07 15:50:39.567978+00:00
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "c5b08757a878"
down_revision: str | None = "5d1c8e2f7a90"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

ROLE = "tara_api"
CURRENT_USER = "(SELECT NULLIF(current_setting('app.user_id', true), '')::uuid)"
NIL_DEVICE = "00000000-0000-0000-0000-000000000000"

# In contract order, which keeps parents first.
SYNCED_TABLES = (
    "meal_slot",
    "day_type",
    "day_type_target",
    "day_plan",
    "day_type_water",
    "plan_item",
    "diary_entry",
    "favorite_food",
    "recipe",
    "recipe_item",
    "saved_meal",
    "saved_meal_item",
    "water_entry",
    "weight_entry",
    "user_setting",
    "consent_record",
)

# (table, column) holding a food that must be shared or of the row's user.
FOOD_REFS = (
    ("recipe_item", "ingredient_food_id"),
    ("saved_meal_item", "food_id"),
    ("favorite_food", "food_id"),
)

FOOD_REF_ALLOWED = """
CREATE FUNCTION public.food_ref_allowed() RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  ref uuid := (to_jsonb(NEW) ->> TG_ARGV[0])::uuid;
BEGIN
  -- Runs as the caller: for tara_api the food policies already hide other users' foods.
  IF NOT EXISTS (
    SELECT FROM public.food f
    WHERE f.id = ref AND (f.user_id IS NULL OR f.user_id = NEW.user_id)
  ) THEN
    RAISE EXCEPTION 'food_ref_allowed: %.% must be a shared food or a food of the same user',
      TG_TABLE_NAME, TG_ARGV[0]
      USING ERRCODE = 'check_violation', CONSTRAINT = 'food_ref_allowed',
        TABLE = TG_TABLE_NAME, COLUMN = TG_ARGV[0];
  END IF;
  RETURN NULL;
END
$$
"""


def upgrade() -> None:
    op.add_column(
        "app_user",
        sa.Column("sync_seq", sa.BigInteger(), server_default=sa.text("0"), nullable=False),
    )
    op.add_column(
        "app_user",
        sa.Column("purged_seq", sa.BigInteger(), server_default=sa.text("0"), nullable=False),
    )
    op.add_column("app_user", sa.Column("purged_at", sa.DateTime(timezone=True), nullable=True))
    op.add_column("food", sa.Column("deleted_at", sa.DateTime(timezone=True), nullable=True))
    op.add_column("food", sa.Column("serving_name", sa.Text(), nullable=True))
    op.add_column("food", sa.Column("server_seq", sa.BigInteger(), nullable=True))
    op.add_column("food", sa.Column("origin_device", sa.Uuid(), nullable=True))
    op.add_column("food", sa.Column("received_at", sa.DateTime(timezone=True), nullable=True))
    op.create_index("ix_food_user_id_server_seq", "food", ["user_id", "server_seq"], unique=False)
    op.create_unique_constraint(op.f("uq_food_id_user_id"), "food", ["id", "user_id"])
    # Personal foods written before the sync (none expected): numbered per user, oldest first.
    op.execute(
        f"""
        WITH numbered AS (
          SELECT id, row_number() OVER (PARTITION BY user_id ORDER BY created_at, id) AS seq
          FROM food WHERE user_id IS NOT NULL
        )
        UPDATE food SET server_seq = numbered.seq, origin_device = '{NIL_DEVICE}',
          received_at = now()
        FROM numbered WHERE food.id = numbered.id
        """
    )
    op.execute(
        "UPDATE app_user SET sync_seq = counted.n FROM ("
        "  SELECT user_id, count(*) AS n FROM food WHERE user_id IS NOT NULL GROUP BY user_id"
        ") AS counted WHERE app_user.id = counted.user_id"
    )
    op.create_check_constraint(
        op.f("food_serving_name_needs_grams"),
        "food",
        "serving_name IS NULL OR serving_size IS NOT NULL",
    )
    op.create_check_constraint(
        op.f("personal_food_synced"),
        "food",
        "user_id IS NULL OR (server_seq IS NOT NULL AND origin_device IS NOT NULL "
        "AND received_at IS NOT NULL)",
    )
    op.create_table(
        "sync_meta",
        sa.Column("id", sa.SmallInteger(), nullable=False),
        sa.Column("epoch", sa.Uuid(), nullable=False),
        sa.CheckConstraint("id = 1", name=op.f("ck_sync_meta_single_row")),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_sync_meta")),
    )
    op.create_table(
        "consent_record",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("purpose", sa.Text(), nullable=False),
        sa.Column("policy_version", sa.Text(), nullable=False),
        sa.Column("age_confirmed", sa.Boolean(), nullable=False),
        sa.Column("granted_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("revoked_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("deleted_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("app_version", sa.Text(), nullable=True),
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("server_seq", sa.BigInteger(), nullable=False),
        sa.Column("origin_device", sa.Uuid(), nullable=False),
        sa.Column(
            "received_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint(
            "purpose <> 'health_data' OR age_confirmed", name=op.f("consent_health_needs_age")
        ),
        sa.CheckConstraint("purpose IN ('health_data')", name=op.f("consent_purpose_valid")),
        sa.ForeignKeyConstraint(
            ["user_id"],
            ["app_user.id"],
            name=op.f("fk_consent_record_user_id_app_user"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_consent_record")),
    )
    op.create_index(
        "ix_consent_record_user_id_server_seq",
        "consent_record",
        ["user_id", "server_seq"],
        unique=False,
    )
    op.create_table(
        "day_type",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("name", sa.Text(), nullable=False),
        sa.Column("position", sa.Integer(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("deleted_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("server_seq", sa.BigInteger(), nullable=False),
        sa.Column("origin_device", sa.Uuid(), nullable=False),
        sa.Column(
            "received_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint("length(btrim(name)) > 0", name=op.f("day_type_name_not_blank")),
        sa.ForeignKeyConstraint(
            ["user_id"],
            ["app_user.id"],
            name=op.f("fk_day_type_user_id_app_user"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_day_type")),
        sa.UniqueConstraint("id", "user_id", name=op.f("uq_day_type_id_user_id")),
    )
    op.create_index(
        "ix_day_type_user_id_server_seq", "day_type", ["user_id", "server_seq"], unique=False
    )
    op.create_table(
        "favorite_food",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("food_id", sa.Uuid(), nullable=False),
        sa.Column("food_name", sa.Text(), nullable=False),
        sa.Column("food_state", sa.Text(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("deleted_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("server_seq", sa.BigInteger(), nullable=False),
        sa.Column("origin_device", sa.Uuid(), nullable=False),
        sa.Column(
            "received_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint(
            "food_state IN ('raw', 'cooked', 'not_applicable')",
            name=op.f("favorite_food_state_valid"),
        ),
        sa.ForeignKeyConstraint(
            ["user_id"],
            ["app_user.id"],
            name=op.f("fk_favorite_food_user_id_app_user"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_favorite_food")),
    )
    op.create_index(
        "favorite_food_once",
        "favorite_food",
        ["user_id", "food_id"],
        unique=True,
        postgresql_where=sa.text("deleted_at IS NULL"),
    )
    op.create_index(
        "ix_favorite_food_user_id_server_seq",
        "favorite_food",
        ["user_id", "server_seq"],
        unique=False,
    )
    op.create_table(
        "meal_slot",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("name", sa.Text(), nullable=False),
        sa.Column("position", sa.Integer(), nullable=False),
        sa.Column("expected_time", sa.Text(), nullable=True),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("deleted_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("archived_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("server_seq", sa.BigInteger(), nullable=False),
        sa.Column("origin_device", sa.Uuid(), nullable=False),
        sa.Column(
            "received_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint(
            "expected_time ~ '^[0-2][0-9]:[0-5][0-9]$'", name=op.f("meal_slot_expected_time_valid")
        ),
        sa.CheckConstraint("length(btrim(name)) > 0", name=op.f("meal_slot_name_not_blank")),
        sa.ForeignKeyConstraint(
            ["user_id"],
            ["app_user.id"],
            name=op.f("fk_meal_slot_user_id_app_user"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_meal_slot")),
        sa.UniqueConstraint("id", "user_id", name=op.f("uq_meal_slot_id_user_id")),
    )
    op.create_index(
        "ix_meal_slot_user_id_server_seq", "meal_slot", ["user_id", "server_seq"], unique=False
    )
    op.create_index(
        "meal_slot_name_once",
        "meal_slot",
        ["user_id", sa.literal_column("lower(btrim(name))")],
        unique=True,
        postgresql_where=sa.text("deleted_at IS NULL AND archived_at IS NULL"),
    )
    op.create_table(
        "saved_meal",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("name", sa.Text(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("deleted_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("server_seq", sa.BigInteger(), nullable=False),
        sa.Column("origin_device", sa.Uuid(), nullable=False),
        sa.Column(
            "received_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint("btrim(name) <> ''", name=op.f("saved_meal_name_not_blank")),
        sa.ForeignKeyConstraint(
            ["user_id"],
            ["app_user.id"],
            name=op.f("fk_saved_meal_user_id_app_user"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_saved_meal")),
        sa.UniqueConstraint("id", "user_id", name=op.f("uq_saved_meal_id_user_id")),
    )
    op.create_index(
        "ix_saved_meal_user_id_server_seq", "saved_meal", ["user_id", "server_seq"], unique=False
    )
    op.create_table(
        "user_setting",
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("key", sa.Text(), nullable=False),
        sa.Column("value", sa.Text(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("server_seq", sa.BigInteger(), nullable=False),
        sa.Column("origin_device", sa.Uuid(), nullable=False),
        sa.Column(
            "received_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.ForeignKeyConstraint(
            ["user_id"],
            ["app_user.id"],
            name=op.f("fk_user_setting_user_id_app_user"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("user_id", "key", name=op.f("pk_user_setting")),
    )
    op.create_index(
        "ix_user_setting_user_id_server_seq",
        "user_setting",
        ["user_id", "server_seq"],
        unique=False,
    )
    op.create_table(
        "water_entry",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("date", sa.Date(), nullable=False),
        sa.Column("ml", sa.Numeric(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("deleted_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("server_seq", sa.BigInteger(), nullable=False),
        sa.Column("origin_device", sa.Uuid(), nullable=False),
        sa.Column(
            "received_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint("ml > 0", name=op.f("water_entry_ml_positive")),
        sa.ForeignKeyConstraint(
            ["user_id"],
            ["app_user.id"],
            name=op.f("fk_water_entry_user_id_app_user"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_water_entry")),
    )
    op.create_index(
        "ix_water_entry_user_id_server_seq", "water_entry", ["user_id", "server_seq"], unique=False
    )
    op.create_table(
        "weight_entry",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("date", sa.Date(), nullable=False),
        sa.Column("kg", sa.Numeric(), nullable=False),
        sa.Column("source", sa.Text(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("deleted_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("server_seq", sa.BigInteger(), nullable=False),
        sa.Column("origin_device", sa.Uuid(), nullable=False),
        sa.Column(
            "received_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint(
            "source IN ('manual', 'health')", name=op.f("weight_entry_source_valid")
        ),
        sa.CheckConstraint("kg BETWEEN 20 AND 400", name=op.f("weight_entry_kg_range")),
        sa.ForeignKeyConstraint(
            ["user_id"],
            ["app_user.id"],
            name=op.f("fk_weight_entry_user_id_app_user"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_weight_entry")),
    )
    op.create_index(
        "ix_weight_entry_user_id_server_seq",
        "weight_entry",
        ["user_id", "server_seq"],
        unique=False,
    )
    op.create_index(
        "weight_entry_one_per_day",
        "weight_entry",
        ["user_id", "date"],
        unique=True,
        postgresql_where=sa.text("deleted_at IS NULL"),
    )
    op.create_table(
        "day_plan",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("date", sa.Date(), nullable=False),
        sa.Column("day_type_id", sa.Uuid(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("deleted_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("server_seq", sa.BigInteger(), nullable=False),
        sa.Column("origin_device", sa.Uuid(), nullable=False),
        sa.Column(
            "received_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.ForeignKeyConstraint(
            ["day_type_id", "user_id"],
            ["day_type.id", "day_type.user_id"],
            name=op.f("fk_day_plan_day_type_id_day_type"),
            initially="DEFERRED",
            deferrable=True,
        ),
        sa.ForeignKeyConstraint(
            ["user_id"],
            ["app_user.id"],
            name=op.f("fk_day_plan_user_id_app_user"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_day_plan")),
    )
    op.create_index(
        "day_plan_one_per_day",
        "day_plan",
        ["user_id", "date"],
        unique=True,
        postgresql_where=sa.text("deleted_at IS NULL"),
    )
    op.create_index(op.f("ix_day_plan_day_type_id"), "day_plan", ["day_type_id"], unique=False)
    op.create_index(
        "ix_day_plan_user_id_server_seq", "day_plan", ["user_id", "server_seq"], unique=False
    )
    op.create_table(
        "day_type_target",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("day_type_id", sa.Uuid(), nullable=False),
        sa.Column("valid_from", sa.Date(), nullable=False),
        sa.Column("kcal", sa.Numeric(), nullable=True),
        sa.Column("protein_g", sa.Numeric(), nullable=True),
        sa.Column("carbs_g", sa.Numeric(), nullable=True),
        sa.Column("fat_g", sa.Numeric(), nullable=True),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("deleted_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("server_seq", sa.BigInteger(), nullable=False),
        sa.Column("origin_device", sa.Uuid(), nullable=False),
        sa.Column(
            "received_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint(
            "coalesce(kcal, 0) >= 0 AND coalesce(protein_g, 0) >= 0 "
            "AND coalesce(carbs_g, 0) >= 0 AND coalesce(fat_g, 0) >= 0",
            name=op.f("day_type_target_values_non_negative"),
        ),
        sa.ForeignKeyConstraint(
            ["day_type_id", "user_id"],
            ["day_type.id", "day_type.user_id"],
            name=op.f("fk_day_type_target_day_type_id_day_type"),
            initially="DEFERRED",
            deferrable=True,
        ),
        sa.ForeignKeyConstraint(
            ["user_id"],
            ["app_user.id"],
            name=op.f("fk_day_type_target_user_id_app_user"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_day_type_target")),
    )
    op.create_index(
        "day_type_target_one_per_day",
        "day_type_target",
        ["day_type_id", "valid_from"],
        unique=True,
        postgresql_where=sa.text("deleted_at IS NULL"),
    )
    op.create_index(
        op.f("ix_day_type_target_day_type_id"), "day_type_target", ["day_type_id"], unique=False
    )
    op.create_index(
        "ix_day_type_target_user_id_server_seq",
        "day_type_target",
        ["user_id", "server_seq"],
        unique=False,
    )
    op.create_table(
        "day_type_water",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("day_type_id", sa.Uuid(), nullable=False),
        sa.Column("ml", sa.Numeric(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("deleted_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("server_seq", sa.BigInteger(), nullable=False),
        sa.Column("origin_device", sa.Uuid(), nullable=False),
        sa.Column(
            "received_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint("ml > 0", name=op.f("day_type_water_ml_positive")),
        sa.ForeignKeyConstraint(
            ["day_type_id", "user_id"],
            ["day_type.id", "day_type.user_id"],
            name=op.f("fk_day_type_water_day_type_id_day_type"),
            initially="DEFERRED",
            deferrable=True,
        ),
        sa.ForeignKeyConstraint(
            ["user_id"],
            ["app_user.id"],
            name=op.f("fk_day_type_water_user_id_app_user"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_day_type_water")),
    )
    op.create_index(
        "day_type_water_once",
        "day_type_water",
        ["day_type_id"],
        unique=True,
        postgresql_where=sa.text("deleted_at IS NULL"),
    )
    op.create_index(
        op.f("ix_day_type_water_day_type_id"), "day_type_water", ["day_type_id"], unique=False
    )
    op.create_index(
        "ix_day_type_water_user_id_server_seq",
        "day_type_water",
        ["user_id", "server_seq"],
        unique=False,
    )
    op.create_table(
        "diary_entry",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("date", sa.Date(), nullable=False),
        sa.Column("meal_slot_id", sa.Uuid(), nullable=False),
        sa.Column("food_id", sa.Uuid(), nullable=False),
        sa.Column("food_name", sa.Text(), nullable=False),
        sa.Column("food_state", sa.Text(), nullable=False),
        sa.Column("quantity", sa.Numeric(), nullable=False),
        sa.Column("unit", sa.Text(), nullable=False),
        sa.Column("nutrients_snapshot", postgresql.JSONB(astext_type=sa.Text()), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("deleted_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("plan_item_id", sa.Uuid(), nullable=True),
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("server_seq", sa.BigInteger(), nullable=False),
        sa.Column("origin_device", sa.Uuid(), nullable=False),
        sa.Column(
            "received_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint(
            "food_state IN ('raw', 'cooked', 'not_applicable')",
            name=op.f("diary_entry_food_state_valid"),
        ),
        sa.CheckConstraint(
            "jsonb_typeof(nutrients_snapshot) = 'object'", name=op.f("diary_entry_snapshot_object")
        ),
        sa.CheckConstraint("unit IN ('g', 'ml')", name=op.f("diary_entry_unit_valid")),
        sa.CheckConstraint("quantity > 0", name=op.f("diary_entry_quantity_positive")),
        sa.ForeignKeyConstraint(
            ["meal_slot_id", "user_id"],
            ["meal_slot.id", "meal_slot.user_id"],
            name=op.f("fk_diary_entry_meal_slot_id_meal_slot"),
            initially="DEFERRED",
            deferrable=True,
        ),
        sa.ForeignKeyConstraint(
            ["user_id"],
            ["app_user.id"],
            name=op.f("fk_diary_entry_user_id_app_user"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_diary_entry")),
    )
    op.create_index(
        "diary_entry_plan_item_once",
        "diary_entry",
        ["user_id", "date", "plan_item_id"],
        unique=True,
        postgresql_where=sa.text("plan_item_id IS NOT NULL AND deleted_at IS NULL"),
    )
    op.create_index(
        op.f("ix_diary_entry_meal_slot_id"), "diary_entry", ["meal_slot_id"], unique=False
    )
    op.create_index(
        "ix_diary_entry_user_id_server_seq", "diary_entry", ["user_id", "server_seq"], unique=False
    )
    op.create_table(
        "plan_item",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("day_type_id", sa.Uuid(), nullable=False),
        sa.Column("meal_slot_id", sa.Uuid(), nullable=False),
        sa.Column("food_id", sa.Uuid(), nullable=False),
        sa.Column("food_name", sa.Text(), nullable=False),
        sa.Column("food_state", sa.Text(), nullable=False),
        sa.Column("quantity", sa.Numeric(), nullable=False),
        sa.Column("unit", sa.Text(), nullable=False),
        sa.Column("nutrients_snapshot", postgresql.JSONB(astext_type=sa.Text()), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("deleted_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("server_seq", sa.BigInteger(), nullable=False),
        sa.Column("origin_device", sa.Uuid(), nullable=False),
        sa.Column(
            "received_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint(
            "food_state IN ('raw', 'cooked', 'not_applicable')",
            name=op.f("plan_item_food_state_valid"),
        ),
        sa.CheckConstraint(
            "jsonb_typeof(nutrients_snapshot) = 'object'", name=op.f("plan_item_snapshot_object")
        ),
        sa.CheckConstraint("unit IN ('g', 'ml')", name=op.f("plan_item_unit_valid")),
        sa.CheckConstraint("quantity > 0", name=op.f("plan_item_quantity_positive")),
        sa.ForeignKeyConstraint(
            ["day_type_id", "user_id"],
            ["day_type.id", "day_type.user_id"],
            name=op.f("fk_plan_item_day_type_id_day_type"),
            initially="DEFERRED",
            deferrable=True,
        ),
        sa.ForeignKeyConstraint(
            ["meal_slot_id", "user_id"],
            ["meal_slot.id", "meal_slot.user_id"],
            name=op.f("fk_plan_item_meal_slot_id_meal_slot"),
            initially="DEFERRED",
            deferrable=True,
        ),
        sa.ForeignKeyConstraint(
            ["user_id"],
            ["app_user.id"],
            name=op.f("fk_plan_item_user_id_app_user"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_plan_item")),
    )
    op.create_index(op.f("ix_plan_item_day_type_id"), "plan_item", ["day_type_id"], unique=False)
    op.create_index(op.f("ix_plan_item_meal_slot_id"), "plan_item", ["meal_slot_id"], unique=False)
    op.create_index(
        "ix_plan_item_user_id_server_seq", "plan_item", ["user_id", "server_seq"], unique=False
    )
    op.create_table(
        "recipe",
        sa.Column("food_id", sa.Uuid(), nullable=False),
        sa.Column("yield_mode", sa.Text(), nullable=False),
        sa.Column("portions", sa.Numeric(), nullable=True),
        sa.Column("cooked_weight_g", sa.Numeric(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("server_seq", sa.BigInteger(), nullable=False),
        sa.Column("origin_device", sa.Uuid(), nullable=False),
        sa.Column(
            "received_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint(
            "(yield_mode = 'portions' AND portions > 0 AND cooked_weight_g IS NULL) OR "
            "(yield_mode = 'weight' AND cooked_weight_g > 0 AND portions IS NULL)",
            name=op.f("recipe_yield_complete"),
        ),
        sa.CheckConstraint(
            "yield_mode IN ('portions', 'weight')", name=op.f("recipe_yield_mode_valid")
        ),
        sa.ForeignKeyConstraint(
            ["food_id", "user_id"],
            ["food.id", "food.user_id"],
            name=op.f("fk_recipe_food_id_food"),
            initially="DEFERRED",
            deferrable=True,
        ),
        sa.ForeignKeyConstraint(
            ["user_id"],
            ["app_user.id"],
            name=op.f("fk_recipe_user_id_app_user"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("food_id", name=op.f("pk_recipe")),
        sa.UniqueConstraint("food_id", "user_id", name=op.f("uq_recipe_food_id_user_id")),
    )
    op.create_index(
        "ix_recipe_user_id_server_seq", "recipe", ["user_id", "server_seq"], unique=False
    )
    op.create_table(
        "saved_meal_item",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("saved_meal_id", sa.Uuid(), nullable=False),
        sa.Column("food_id", sa.Uuid(), nullable=False),
        sa.Column("food_name", sa.Text(), nullable=False),
        sa.Column("food_state", sa.Text(), nullable=False),
        sa.Column("quantity", sa.Numeric(), nullable=False),
        sa.Column("unit", sa.Text(), nullable=False),
        sa.Column("position", sa.Integer(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("deleted_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("server_seq", sa.BigInteger(), nullable=False),
        sa.Column("origin_device", sa.Uuid(), nullable=False),
        sa.Column(
            "received_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint(
            "food_state IN ('raw', 'cooked', 'not_applicable')",
            name=op.f("saved_meal_item_state_valid"),
        ),
        sa.CheckConstraint("unit IN ('g', 'ml')", name=op.f("saved_meal_item_unit_valid")),
        sa.CheckConstraint("quantity > 0", name=op.f("saved_meal_item_quantity_positive")),
        sa.ForeignKeyConstraint(
            ["saved_meal_id", "user_id"],
            ["saved_meal.id", "saved_meal.user_id"],
            name=op.f("fk_saved_meal_item_saved_meal_id_saved_meal"),
            initially="DEFERRED",
            deferrable=True,
        ),
        sa.ForeignKeyConstraint(
            ["user_id"],
            ["app_user.id"],
            name=op.f("fk_saved_meal_item_user_id_app_user"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_saved_meal_item")),
    )
    op.create_index(
        op.f("ix_saved_meal_item_saved_meal_id"), "saved_meal_item", ["saved_meal_id"], unique=False
    )
    op.create_index(
        "ix_saved_meal_item_user_id_server_seq",
        "saved_meal_item",
        ["user_id", "server_seq"],
        unique=False,
    )
    op.create_table(
        "recipe_item",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("recipe_id", sa.Uuid(), nullable=False),
        sa.Column("ingredient_food_id", sa.Uuid(), nullable=False),
        sa.Column("grams_raw", sa.Numeric(), nullable=False),
        sa.Column("position", sa.Integer(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("deleted_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("server_seq", sa.BigInteger(), nullable=False),
        sa.Column("origin_device", sa.Uuid(), nullable=False),
        sa.Column(
            "received_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint("grams_raw > 0", name=op.f("recipe_item_grams_positive")),
        sa.CheckConstraint("ingredient_food_id <> recipe_id", name=op.f("recipe_item_not_itself")),
        sa.ForeignKeyConstraint(
            ["recipe_id", "user_id"],
            ["recipe.food_id", "recipe.user_id"],
            name=op.f("fk_recipe_item_recipe_id_recipe"),
            initially="DEFERRED",
            deferrable=True,
        ),
        sa.ForeignKeyConstraint(
            ["user_id"],
            ["app_user.id"],
            name=op.f("fk_recipe_item_user_id_app_user"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_recipe_item")),
    )
    op.create_index(op.f("ix_recipe_item_recipe_id"), "recipe_item", ["recipe_id"], unique=False)
    op.create_index(
        "ix_recipe_item_user_id_server_seq", "recipe_item", ["user_id", "server_seq"], unique=False
    )
    op.execute("INSERT INTO sync_meta (id, epoch) VALUES (1, gen_random_uuid())")

    op.execute(FOOD_REF_ALLOWED)
    # On UPDATE only when the reference or the owner changes: a tombstone or an edit of a
    # row whose personal food is gone must still go through.
    for table, column in FOOD_REFS:
        for event, when in (
            ("INSERT", ""),
            (
                f"UPDATE OF {column}, user_id",
                f"WHEN (OLD.{column} IS DISTINCT FROM NEW.{column} "
                "OR OLD.user_id IS DISTINCT FROM NEW.user_id) ",
            ),
        ):
            op.execute(
                f"CREATE CONSTRAINT TRIGGER food_ref_allowed_{event.split()[0].lower()} "
                f"AFTER {event} ON {table} DEFERRABLE INITIALLY DEFERRED FOR EACH ROW "
                f"{when}EXECUTE FUNCTION public.food_ref_allowed('{column}')"
            )

    for table in (*SYNCED_TABLES, "sync_meta"):
        op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")
    for table in SYNCED_TABLES:
        op.execute(f"GRANT SELECT, INSERT, UPDATE, DELETE ON {table} TO {ROLE}")
        op.execute(
            f"CREATE POLICY {table}_owner ON {table} FOR ALL TO {ROLE} "
            f"USING (user_id = {CURRENT_USER}) WITH CHECK (user_id = {CURRENT_USER})"
        )
    op.execute(f"GRANT SELECT ON sync_meta TO {ROLE}")
    op.execute(f"CREATE POLICY sync_meta_read ON sync_meta FOR SELECT TO {ROLE} USING (true)")


def downgrade() -> None:
    op.execute("DROP POLICY sync_meta_read ON sync_meta")
    for table in reversed(SYNCED_TABLES):
        op.execute(f"DROP POLICY {table}_owner ON {table}")
    for table, _ in FOOD_REFS:
        op.execute(f"DROP TRIGGER food_ref_allowed_update ON {table}")
        op.execute(f"DROP TRIGGER food_ref_allowed_insert ON {table}")
    op.execute("DROP FUNCTION public.food_ref_allowed()")
    op.drop_index("ix_recipe_item_user_id_server_seq", table_name="recipe_item")
    op.drop_index(op.f("ix_recipe_item_recipe_id"), table_name="recipe_item")
    op.drop_table("recipe_item")
    op.drop_index("ix_saved_meal_item_user_id_server_seq", table_name="saved_meal_item")
    op.drop_index(op.f("ix_saved_meal_item_saved_meal_id"), table_name="saved_meal_item")
    op.drop_table("saved_meal_item")
    op.drop_index("ix_recipe_user_id_server_seq", table_name="recipe")
    op.drop_table("recipe")
    op.drop_index("ix_plan_item_user_id_server_seq", table_name="plan_item")
    op.drop_index(op.f("ix_plan_item_meal_slot_id"), table_name="plan_item")
    op.drop_index(op.f("ix_plan_item_day_type_id"), table_name="plan_item")
    op.drop_table("plan_item")
    op.drop_index("ix_diary_entry_user_id_server_seq", table_name="diary_entry")
    op.drop_index(op.f("ix_diary_entry_meal_slot_id"), table_name="diary_entry")
    op.drop_index(
        "diary_entry_plan_item_once",
        table_name="diary_entry",
        postgresql_where=sa.text("plan_item_id IS NOT NULL AND deleted_at IS NULL"),
    )
    op.drop_table("diary_entry")
    op.drop_index("ix_day_type_water_user_id_server_seq", table_name="day_type_water")
    op.drop_index(op.f("ix_day_type_water_day_type_id"), table_name="day_type_water")
    op.drop_index(
        "day_type_water_once",
        table_name="day_type_water",
        postgresql_where=sa.text("deleted_at IS NULL"),
    )
    op.drop_table("day_type_water")
    op.drop_index("ix_day_type_target_user_id_server_seq", table_name="day_type_target")
    op.drop_index(op.f("ix_day_type_target_day_type_id"), table_name="day_type_target")
    op.drop_index(
        "day_type_target_one_per_day",
        table_name="day_type_target",
        postgresql_where=sa.text("deleted_at IS NULL"),
    )
    op.drop_table("day_type_target")
    op.drop_index("ix_day_plan_user_id_server_seq", table_name="day_plan")
    op.drop_index(op.f("ix_day_plan_day_type_id"), table_name="day_plan")
    op.drop_index(
        "day_plan_one_per_day",
        table_name="day_plan",
        postgresql_where=sa.text("deleted_at IS NULL"),
    )
    op.drop_table("day_plan")
    op.drop_index(
        "weight_entry_one_per_day",
        table_name="weight_entry",
        postgresql_where=sa.text("deleted_at IS NULL"),
    )
    op.drop_index("ix_weight_entry_user_id_server_seq", table_name="weight_entry")
    op.drop_table("weight_entry")
    op.drop_index("ix_water_entry_user_id_server_seq", table_name="water_entry")
    op.drop_table("water_entry")
    op.drop_index("ix_user_setting_user_id_server_seq", table_name="user_setting")
    op.drop_table("user_setting")
    op.drop_index("ix_saved_meal_user_id_server_seq", table_name="saved_meal")
    op.drop_table("saved_meal")
    op.drop_index(
        "meal_slot_name_once",
        table_name="meal_slot",
        postgresql_where=sa.text("deleted_at IS NULL AND archived_at IS NULL"),
    )
    op.drop_index("ix_meal_slot_user_id_server_seq", table_name="meal_slot")
    op.drop_table("meal_slot")
    op.drop_index("ix_favorite_food_user_id_server_seq", table_name="favorite_food")
    op.drop_index(
        "favorite_food_once",
        table_name="favorite_food",
        postgresql_where=sa.text("deleted_at IS NULL"),
    )
    op.drop_table("favorite_food")
    op.drop_index("ix_day_type_user_id_server_seq", table_name="day_type")
    op.drop_table("day_type")
    op.drop_index("ix_consent_record_user_id_server_seq", table_name="consent_record")
    op.drop_table("consent_record")
    op.drop_table("sync_meta")
    op.drop_constraint(op.f("uq_food_id_user_id"), "food", type_="unique")
    op.drop_constraint(op.f("personal_food_synced"), "food", type_="check")
    op.drop_constraint(op.f("food_serving_name_needs_grams"), "food", type_="check")
    op.drop_index("ix_food_user_id_server_seq", table_name="food")
    op.drop_column("food", "received_at")
    op.drop_column("food", "origin_device")
    op.drop_column("food", "server_seq")
    op.drop_column("food", "serving_name")
    op.drop_column("food", "deleted_at")
    op.drop_column("app_user", "purged_at")
    op.drop_column("app_user", "purged_seq")
    op.drop_column("app_user", "sync_seq")
