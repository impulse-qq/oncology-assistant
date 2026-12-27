"""One short transaction per request. No global connection or implicit DB."""

import os
from contextlib import contextmanager
from dataclasses import dataclass
from hashlib import sha256
from uuid import UUID

import psycopg
from fastapi import HTTPException
from psycopg.rows import dict_row


@dataclass(frozen=True)
class Member:
    library: UUID
    actor: UUID
    access: str
    head: int
    projected: int | None
    graph_key: int


def connect():
    url = os.environ.get("OA_DATABASE_URL")
    if not url:
        raise RuntimeError("Set OA_DATABASE_URL to a dedicated knowledge database")
    return psycopg.connect(url, row_factory=dict_row, connect_timeout=5)


def fingerprint(text: str) -> str:
    return sha256(text.encode()).hexdigest()


@contextmanager
def access(library: UUID, authorization: str | None, *, write=False, expert=False):
    scheme, _, token = (authorization or "").partition(" ")
    if scheme.lower() != "bearer" or not 32 <= len(token) <= 128:
        raise HTTPException(401, "invalid_credential")
    digest = fingerprint(token)
    with connect() as db:
        db.execute("SET LOCAL statement_timeout='8s'")
        db.execute("SET LOCAL lock_timeout='3s'")
        # The same library scope is checked by SQL predicates and by RLS.
        db.execute(
            "SELECT set_config('oa.library',%s,true),set_config('oa.token_hash',%s,true)",
            (str(library), digest),
        )
        row = db.execute(
            "SELECT actor, access FROM oa.members WHERE library=%s AND token_hash=%s AND revoked IS NULL FOR SHARE",
            (library, digest),
        ).fetchone()
        if not row:
            raise HTTPException(401, "invalid_credential")
        if (expert and row["access"] != "expert") or (
            write and row["access"] == "reader"
        ):
            raise HTTPException(403, "insufficient_role")
        state = db.execute(
            "SELECT head,projected,graph_key FROM oa.libraries WHERE id=%s "
            + ("FOR UPDATE" if write else "FOR SHARE"),
            (library,),
        ).fetchone()
        if not state:
            raise HTTPException(401, "invalid_credential")
        yield db, Member(library=library, **row, **state)
