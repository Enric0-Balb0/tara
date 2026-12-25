"""bls source

Foods from the German table (Bundeslebensmittelschlüssel, BLS 4.0) in the shared catalog, for
what CIQUAL lacks (RF-01).

It only widens two checks, so it runs before the deploy: the previous image never writes the new
value. It cannot read it either: loading a catalog that contains it is a separate, manual step,
to take only once the new image is deployed and every phone has schema version 20. An older app
rejects the whole download and keeps its old catalog; an older image answers 500.

The downgrade fails while BLS foods exist, on purpose: diaries and recipes may cite them.

Revision ID: 2f6d0a9b7c14
Revises: 7e4b19c3a6d2
Create Date: 2026-12-25 14:00:00.000000+00:00
"""

from collections.abc import Sequence

from alembic import op

revision: str = "2f6d0a9b7c14"
down_revision: str | None = "7e4b19c3a6d2"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

PERSONAL = ("open_food_facts", "label", "manual", "recipe")


def _replace_checks(reference: tuple[str, ...]) -> None:
    def quoted(values: tuple[str, ...]) -> str:
        return ", ".join(f"'{value}'" for value in values)

    op.drop_constraint(op.f("ck_food_shared_only_reference_sources"), "food", type_="check")
    op.drop_constraint(op.f("ck_food_source"), "food", type_="check")
    op.create_check_constraint(
        op.f("ck_food_source"), "food", f"source IN ({quoted((*reference, *PERSONAL))})"
    )
    op.create_check_constraint(
        op.f("ck_food_shared_only_reference_sources"),
        "food",
        f"user_id IS NOT NULL OR source IN ({quoted(reference)})",
    )


def upgrade() -> None:
    _replace_checks(("ciqual", "bls", "usda"))


def downgrade() -> None:
    _replace_checks(("ciqual", "usda"))
