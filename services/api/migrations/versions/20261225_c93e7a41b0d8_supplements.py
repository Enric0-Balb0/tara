"""supplements

The two tables behind the supplements page and the daily check (RF-80, RF-81, RF-82), synced
like the other personal tables: the phone's columns and constraint names, plus `server_seq`,
`origin_device` and `received_at`.

- `supplement` holds its whole history in `schedule` (versions with from/to, dose, moments and
  days): one row, so the last write wins as a whole;
- `supplement_intake` is one live row per user, day and dose. It copies name, place and dose,
  and has no key towards `supplement`, like `diary_entry.food_id`.

Two new tables, so it runs before the deploy: the previous image never names them. Row level
security on both, with an owner policy for `tara_api`.

Revision ID: c93e7a41b0d8
Revises: 8b3f5e21d9a6
Create Date: 2026-12-25 21:30:00.000000+00:00
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "c93e7a41b0d8"
down_revision: str | None = "8b3f5e21d9a6"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

ROLE = "tara_api"
CURRENT_USER = "(SELECT NULLIF(current_setting('app.user_id', true), '')::uuid)"
TABLES = ("supplement", "supplement_intake")


def upgrade() -> None:
    op.create_table(
        "supplement",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("name", sa.Text(), nullable=False),
        sa.Column("brand", sa.Text(), nullable=True),
        sa.Column("kind", sa.Text(), nullable=True),
        sa.Column("note", sa.Text(), nullable=True),
        sa.Column("schedule", postgresql.JSONB(astext_type=sa.Text()), nullable=False),
        sa.Column("label_values", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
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
        sa.CheckConstraint("length(btrim(name)) > 0", name=op.f("supplement_name_not_blank")),
        sa.CheckConstraint(
            "jsonb_typeof(schedule) = 'object'", name=op.f("supplement_schedule_object")
        ),
        sa.CheckConstraint(
            "jsonb_typeof(label_values) = 'object'", name=op.f("supplement_label_values_object")
        ),
        sa.ForeignKeyConstraint(
            ["user_id"],
            ["app_user.id"],
            name=op.f("fk_supplement_user_id_app_user"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_supplement")),
    )
    op.create_index(
        "ix_supplement_user_id_server_seq", "supplement", ["user_id", "server_seq"], unique=False
    )
    op.create_table(
        "supplement_intake",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("date", sa.Date(), nullable=False),
        sa.Column("supplement_id", sa.Uuid(), nullable=False),
        sa.Column("dose_id", sa.Uuid(), nullable=False),
        sa.Column("status", sa.Text(), nullable=False),
        sa.Column("supplement_name", sa.Text(), nullable=False),
        sa.Column("place", sa.Text(), nullable=False),
        sa.Column("dose", sa.Numeric(), nullable=False),
        sa.Column("unit", sa.Text(), nullable=False),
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
            "status IN ('taken', 'skipped')", name=op.f("supplement_intake_status_valid")
        ),
        sa.CheckConstraint("dose > 0", name=op.f("supplement_intake_dose_positive")),
        sa.ForeignKeyConstraint(
            ["user_id"],
            ["app_user.id"],
            name=op.f("fk_supplement_intake_user_id_app_user"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_supplement_intake")),
    )
    op.create_index(
        "ix_supplement_intake_user_id_server_seq",
        "supplement_intake",
        ["user_id", "server_seq"],
        unique=False,
    )
    op.create_index(
        "supplement_intake_once",
        "supplement_intake",
        ["user_id", "date", "dose_id"],
        unique=True,
        postgresql_where=sa.text("deleted_at IS NULL"),
    )
    for table in TABLES:
        op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")
        op.execute(f"GRANT SELECT, INSERT, UPDATE, DELETE ON {table} TO {ROLE}")
        op.execute(
            f"CREATE POLICY {table}_owner ON {table} FOR ALL TO {ROLE} "
            f"USING (user_id = {CURRENT_USER}) WITH CHECK (user_id = {CURRENT_USER})"
        )


def downgrade() -> None:
    for table in reversed(TABLES):
        op.drop_table(table)
