"""food search visibility

How visible a shared generic is in the search (RF-07): niche foods go last or are hidden, but
stay in the catalog, since diaries and recipes may cite them. The values come with the catalog.

The column has a default, so it runs before the deploy: the previous image neither reads nor
writes it.

Revision ID: 8b3f5e21d9a6
Revises: 2f6d0a9b7c14
Create Date: 2026-12-25 16:00:00.000000+00:00
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "8b3f5e21d9a6"
down_revision: str | None = "2f6d0a9b7c14"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "food",
        sa.Column(
            "search_visibility", sa.String(length=6), server_default="normal", nullable=False
        ),
    )
    op.create_check_constraint(
        op.f("ck_food_search_visibility"),
        "food",
        "search_visibility IN ('normal', 'low', 'hidden')",
    )


def downgrade() -> None:
    op.drop_constraint(op.f("ck_food_search_visibility"), "food", type_="check")
    op.drop_column("food", "search_visibility")
