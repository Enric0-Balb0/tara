"""quantity in pieces

How a quantity was entered when it was counted in pieces (RF-41): "2 uova", next to the grams
that every calculation keeps using. Two nullable columns on the four tables that hold a
quantity, with the phone's constraint names (its migration 19).

Additive, so it runs before the deploy: the previous image never names these columns, its
inserts leave them NULL. No grants: `tara_api` holds table privileges, which cover columns
added later, and the owner policies filter rows, not columns.

Revision ID: 7e4b19c3a6d2
Revises: c5b08757a878
Create Date: 2026-12-20 15:00:00.000000+00:00
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "7e4b19c3a6d2"
down_revision: str | None = "c5b08757a878"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

TABLES = ("plan_item", "diary_entry", "recipe_item", "saved_meal_item")


def upgrade() -> None:
    for table in TABLES:
        op.add_column(table, sa.Column("pieces", sa.Numeric(), nullable=True))
        op.add_column(table, sa.Column("piece_name", sa.Text(), nullable=True))
        op.create_check_constraint(op.f(f"{table}_pieces_positive"), table, "pieces > 0")
        op.create_check_constraint(
            op.f(f"{table}_piece_name_needs_pieces"),
            table,
            "piece_name IS NULL OR pieces IS NOT NULL",
        )


def downgrade() -> None:
    for table in reversed(TABLES):
        op.drop_constraint(op.f(f"{table}_piece_name_needs_pieces"), table, type_="check")
        op.drop_constraint(op.f(f"{table}_pieces_positive"), table, type_="check")
        op.drop_column(table, "piece_name")
        op.drop_column(table, "pieces")
