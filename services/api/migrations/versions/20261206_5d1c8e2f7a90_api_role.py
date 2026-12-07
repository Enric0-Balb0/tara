"""api role

Grants and row level security policies for `tara_api`, the role the API connects as (spec
6.5). `tara` keeps owning the tables, migrates and loads the catalog; as the owner it
bypasses the policies, so the previous image, still running as `tara`, is unaffected.

The role is cluster-wide and is created outside the migrations: by
`infra/supabase/bootstrap.sql` on Supabase, by `infra/postgres-init` in the local
docker-compose and by the test fixtures. Without it the upgrade stops and says so.

Policies read the user from the transaction setting `app.user_id`, set by the API with
`set_config(..., true)`. A connection that served a user before keeps the setting defined
but empty, hence `NULLIF`; the subselect evaluates it once per statement. No setting, no
personal row: only the shared catalog is visible.

Row level security stays ENABLE, not FORCE: FORCE would bind `tara` too and stop
migrations, catalog loads and pg_dump.

Revision ID: 5d1c8e2f7a90
Revises: a41c7d93e2b5
Create Date: 2026-12-06 09:00:00.000000+00:00
"""

from collections.abc import Sequence

from alembic import op

revision: str = "5d1c8e2f7a90"
down_revision: str | None = "a41c7d93e2b5"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

ROLE = "tara_api"
CURRENT_USER = "(SELECT NULLIF(current_setting('app.user_id', true), '')::uuid)"

GRANTS = {
    "category": "SELECT",
    "nutrient": "SELECT",
    "food_name": "SELECT",
    "food": "SELECT, INSERT, UPDATE, DELETE",
    "nutrient_value": "SELECT, INSERT, UPDATE, DELETE",
    "app_user": "SELECT, INSERT, UPDATE, DELETE",
    "account_deletion": "SELECT, INSERT",
}


def food_of(table: str, condition: str = "true") -> str:
    """The row's food passes `condition`: the subquery is itself under food's policies."""
    return f"EXISTS (SELECT FROM food f WHERE f.id = {table}.food_id AND {condition})"


OWN_FOOD = food_of("nutrient_value", f"f.user_id = {CURRENT_USER}")
SHARED_FOOD = food_of("nutrient_value", "f.user_id IS NULL")

# (name, table, command, USING, WITH CHECK); INSERT policies take no USING.
POLICIES = (
    ("category_read", "category", "SELECT", "true", None),
    ("nutrient_read", "nutrient", "SELECT", "true", None),
    ("food_owner", "food", "ALL", f"user_id = {CURRENT_USER}", f"user_id = {CURRENT_USER}"),
    ("food_shared_read", "food", "SELECT", "user_id IS NULL", None),
    # Names follow the visibility of their food.
    ("food_name_read", "food_name", "SELECT", food_of("food_name"), None),
    ("nutrient_value_owner", "nutrient_value", "ALL", OWN_FOOD, OWN_FOOD),
    ("nutrient_value_shared_read", "nutrient_value", "SELECT", SHARED_FOOD, None),
    ("app_user_owner", "app_user", "ALL", f"id = {CURRENT_USER}", f"id = {CURRENT_USER}"),
    # Only read and insert, whatever the grants: a user can never erase the record.
    (
        "account_deletion_owner",
        "account_deletion",
        "SELECT",
        f"user_id = {CURRENT_USER}",
        None,
    ),
    ("account_deletion_insert", "account_deletion", "INSERT", None, f"user_id = {CURRENT_USER}"),
)


def upgrade() -> None:
    # A DO block, not a Python check: it also guards the offline SQL (`--sql`).
    op.execute(
        f"""
        DO $$
        BEGIN
          IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = '{ROLE}') THEN
            RAISE EXCEPTION 'Role {ROLE} is missing: run infra/supabase/bootstrap.sql as '
              'postgres (locally infra/postgres-init/01-tara-api.sql), then migrate again';
          END IF;
        END
        $$
        """
    )
    for table, privileges in GRANTS.items():
        op.execute(f"GRANT {privileges} ON {table} TO {ROLE}")
    for name, table, command, using, check in POLICIES:
        statement = f"CREATE POLICY {name} ON {table} FOR {command} TO {ROLE}"
        if using is not None:
            statement += f" USING ({using})"
        if check is not None:
            statement += f" WITH CHECK ({check})"
        op.execute(statement)


def downgrade() -> None:
    for name, table, *_ in reversed(POLICIES):
        op.execute(f"DROP POLICY {name} ON {table}")
    for table in reversed(GRANTS):
        op.execute(f"REVOKE ALL ON {table} FROM {ROLE}")
