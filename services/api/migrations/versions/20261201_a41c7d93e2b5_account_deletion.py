"""account deletion

Records the accounts that were deleted (RNF-09b), so the deletion can be applied again
after a backup restore. Only the id and the date: the personal rows are gone. Row level
security is enabled, as on every table in `public`.

Revision ID: a41c7d93e2b5
Revises: 3cf402a41280
Create Date: 2026-12-01 09:00:00.000000+00:00
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "a41c7d93e2b5"
down_revision: str | None = "3cf402a41280"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "account_deletion",
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("deleted_at", sa.DateTime(timezone=True), nullable=False),
        sa.PrimaryKeyConstraint("user_id", name=op.f("pk_account_deletion")),
    )
    op.execute("ALTER TABLE account_deletion ENABLE ROW LEVEL SECURITY")


def downgrade() -> None:
    op.drop_table("account_deletion")
