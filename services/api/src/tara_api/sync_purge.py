"""Pulizia dei tombstone sul server (RNF-03, spec 6.7, R14).

Un tombstone se ne va quando il server l'ha ricevuto più di 30 giorni fa: conta
`received_at`, non `deleted_at`, perché un telefono rimasto offline può inviare tardi
un'eliminazione vecchia, e purgarla subito farebbe ripartire da zero tutti gli altri.

Figli prima dei genitori, nell'ordine inverso del contratto: le chiavi composte non
cancellano a cascata, e un genitore con figli rimasti (vivi o tombstone recenti) resta.
`recipe` non ha `deleted_at`: se ne va con il tombstone del suo alimento. `user_setting`
non si purga mai. `app_user.purged_seq` ricorda il `server_seq` più alto tolto: un pull con
un cursore più basso risponde `reset`.

Push e pull chiamano `purge_if_due`, al massimo una volta all'ora per utente, con il ruolo
dell'API; il workflow del backup chiama `python -m tara_api.sync_purge` come `tara`, per
tutti gli utenti. Stampa solo il numero di righe tolte: nessun dato personale nei log.
"""

from __future__ import annotations

import argparse
import uuid
from collections.abc import Sequence
from datetime import timedelta

from sqlalchemy import (
    ColumnElement,
    Engine,
    Table,
    and_,
    create_engine,
    delete,
    exists,
    func,
    select,
    true,
    update,
)
from sqlalchemy.orm import Session

from tara_api.config import get_settings
from tara_api.db.models import AppUser
from tara_api.sync_store import FOOD_REFS
from tara_api.sync_wire import ORDER, TABLES

PURGE_AFTER = timedelta(days=30)
PURGE_EVERY = timedelta(hours=1)

RECIPE = "recipe"
NEVER_PURGED = {"user_setting", RECIPE}
"""Tabelle senza `deleted_at`. Una ricetta va via con il suo alimento."""

DESCRIPTION = "Toglie i tombstone ricevuti più di 30 giorni fa, per tutti gli utenti."


def _children(parent: str) -> list[tuple[Table, list[tuple[str, str]]]]:
    """Le tabelle sincronizzate con una chiave esterna verso `parent`, con le coppie
    (colonna del figlio, colonna del genitore) oltre a `user_id`."""
    found = []
    for name in ORDER:
        for fk in TABLES[name].foreign_key_constraints:
            if fk.referred_table is TABLES[parent]:
                pairs = [
                    (e.parent.name, e.column.name)
                    for e in fk.elements
                    if e.parent.name != "user_id"
                ]
                found.append((TABLES[name], pairs))
    return found


CHILDREN = {name: _children(name) for name in ORDER}


def _childless(parent: str, user_id: uuid.UUID) -> ColumnElement[bool]:
    """Nessuna riga dei figli di `parent` punta alla riga: la si può cancellare."""
    table = TABLES[parent]
    conditions: list[ColumnElement[bool]] = [
        ~exists().where(child.c.user_id == user_id, *(child.c[c] == table.c[p] for c, p in pairs))
        for child, pairs in CHILDREN[parent]
    ]
    return and_(true(), *conditions)


def _old_tombstone(table: Table, user_id: uuid.UUID, older_than: timedelta) -> ColumnElement[bool]:
    return and_(
        table.c.user_id == user_id,
        table.c.deleted_at.is_not(None),
        table.c.received_at < func.now() - older_than,
    )


def purge_user(session: Session, user_id: uuid.UUID, older_than: timedelta = PURGE_AFTER) -> int:
    """Toglie i tombstone dell'utente ricevuti più di `older_than` fa e restituisce quante
    righe ha tolto. Blocca la riga dell'utente, come il push, e segna `purged_at`. Non fa
    commit."""
    locked = session.execute(
        update(AppUser)
        .where(AppUser.id == user_id)
        .values(purged_at=func.now())
        .returning(AppUser.id)
    ).first()
    if locked is None:
        return 0
    seqs: list[int] = []
    for name in reversed(ORDER):
        if name in NEVER_PURGED:
            continue
        table = TABLES[name]
        if name == "food":
            seqs += _purge_foods(session, user_id, older_than)
            continue
        doomed = and_(_old_tombstone(table, user_id, older_than), _childless(name, user_id))
        seqs += session.scalars(delete(table).where(doomed).returning(table.c.server_seq)).all()
    if seqs:
        session.execute(
            update(AppUser)
            .where(AppUser.id == user_id)
            .values(purged_seq=func.greatest(AppUser.purged_seq, max(seqs)))
        )
    return len(seqs)


def _purge_foods(session: Session, user_id: uuid.UUID, older_than: timedelta) -> list[int]:
    """Gli alimenti, con la ricetta di quelli che ne hanno una: la ricetta resta finché ha
    ingredienti, e con lei l'alimento. Resta anche un alimento a cui punta ancora una riga
    viva di preferiti, ingredienti o pasti salvati (`FOOD_REFS`, spec 6.7); voci del diario
    e del piano no, perché portano la loro fotografia (spec 6.5)."""
    food, recipe = TABLES["food"], TABLES[RECIPE]
    without_items = select(food.c.id).where(
        _old_tombstone(food, user_id, older_than),
        ~exists().where(recipe.c.food_id == food.c.id, ~_childless(RECIPE, user_id)),
        *(
            ~exists().where(
                TABLES[name].c.user_id == user_id,
                TABLES[name].c[column] == food.c.id,
                TABLES[name].c.deleted_at.is_(None),
            )
            for name, column in FOOD_REFS.items()
        ),
    )
    ids = list(session.scalars(without_items))
    if not ids:
        return []
    seqs = list(
        session.scalars(
            delete(recipe)
            .where(recipe.c.user_id == user_id, recipe.c.food_id.in_(ids))
            .returning(recipe.c.server_seq)
        )
    )
    seqs += session.scalars(
        delete(food)
        .where(food.c.user_id == user_id, food.c.id.in_(ids))
        .returning(food.c.server_seq)
    ).all()
    return seqs


def purge_if_due(session: Session, user_id: uuid.UUID) -> int:
    """`purge_user` se l'ultima pulizia dell'utente ha almeno un'ora. Il controllo non
    blocca: un pull non aspetta il push in corso dello stesso utente, se non deve pulire."""
    due = session.scalar(
        select(AppUser.purged_at.is_(None) | (AppUser.purged_at <= func.now() - PURGE_EVERY)).where(
            AppUser.id == user_id
        )
    )
    return purge_user(session, user_id) if due else 0


def purge_all(engine: Engine, older_than: timedelta = PURGE_AFTER) -> int:
    """`purge_user` per ogni utente, una transazione ciascuno; va usata come `tara`, che
    vede tutte le righe. Restituisce il totale delle righe tolte."""
    with Session(engine) as session:
        users = list(session.scalars(select(AppUser.id)))
    total = 0
    for user_id in users:
        with Session(engine) as session, session.begin():
            total += purge_user(session, user_id, older_than)
    return total


def main(argv: Sequence[str] | None = None) -> None:
    argparse.ArgumentParser(description=DESCRIPTION).parse_args(argv)
    engine = create_engine(get_settings().sqlalchemy_database_url, hide_parameters=True)
    try:
        print(purge_all(engine))
    finally:
        engine.dispose()


if __name__ == "__main__":
    main()
