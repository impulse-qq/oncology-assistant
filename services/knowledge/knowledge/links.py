from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, Header, HTTPException, Query
from pydantic import Field, model_validator

from . import graph
from .db import access, fingerprint
from .directory import PMID, Record, Role, Study

router = APIRouter(prefix="/v1/libraries/{library}")
Authorization = Annotated[str | None, Header()]


# JSON UUIDs are strings. Pydantic's strict mode does not convert them when
# the framework has already decoded a body into Python primitives.
class Change(Record):
    event: UUID = Field(strict=False)
    id: UUID = Field(strict=False)
    action: Literal["publish", "withdraw"]
    expected: int = Field(ge=0, le=2147483646)
    pmid: PMID | None = None
    study: Study | None = None
    role: Role | None = None

    @model_validator(mode="after")
    def validate_action(self):
        if self.action == "publish":
            if self.expected != 0 or not all([self.pmid, self.study, self.role]):
                raise ValueError(
                    "New public link requires both identifiers and analysis"
                )
        elif self.expected == 0 or any([self.pmid, self.study, self.role]):
            raise ValueError("Withdrawals require only the current link revision")
        return self


def change(db, member, item: Change):
    library = member.library
    digest = fingerprint(item.model_dump_json())
    old = db.execute(
        "SELECT actor,request_hash,seq,revision FROM oa.changes WHERE library=%s AND event=%s",
        (library, item.event),
    ).fetchone()
    if old:
        if old["actor"] != member.actor or digest != old["request_hash"]:
            raise HTTPException(409, "event_conflict")
        live = db.execute(
            "SELECT withdrawn FROM oa.links WHERE library=%s AND id=%s",
            (library, item.id),
        ).fetchone()
        return {
            "seq": old["seq"],
            "revision": old["revision"],
            "replay": True,
            "withdrawn": bool(live and live["withdrawn"]),
        }
    cancelled = db.execute(
        "SELECT id,actor,event FROM oa.cancellations WHERE library=%s AND (id=%s OR event=%s)",
        (library, item.id, item.event),
    ).fetchone()
    if cancelled:
        if (
            cancelled["id"] == item.id
            and cancelled["actor"] == member.actor
            and cancelled["event"] == item.event
            and item.action == "withdraw"
            and item.expected == 1
        ):
            return {
                "seq": member.head,
                "revision": 2,
                "replay": True,
                "withdrawn": True,
            }
        raise HTTPException(409, "cancelled_link")
    revision = item.expected + 1
    if item.action == "publish":
        row = db.execute(
            "INSERT INTO oa.links(library,id,actor,pmid,study,analysis) VALUES(%s,%s,%s,%s,%s,%s) "
            "ON CONFLICT(library,id) DO NOTHING RETURNING id",
            (library, item.id, member.actor, int(item.pmid), item.study, item.role),
        ).fetchone()
    else:
        row = db.execute(
            "UPDATE oa.links SET withdrawn=true,revision=revision+1 WHERE library=%s AND id=%s "
            "AND revision=%s AND NOT withdrawn AND (actor=%s OR %s) RETURNING id",
            (library, item.id, item.expected, member.actor, member.access == "expert"),
        ).fetchone()
    if not row:
        if (
            item.action == "withdraw"
            and item.expected == 1
            and not db.execute(
                "SELECT 1 FROM oa.links WHERE library=%s AND id=%s", (library, item.id)
            ).fetchone()
        ):
            db.execute(
                "INSERT INTO oa.cancellations(library,id,event,actor) VALUES(%s,%s,%s,%s)",
                (library, item.id, item.event, member.actor),
            )
            return {
                "seq": member.head,
                "revision": 2,
                "replay": False,
                "withdrawn": True,
            }
        raise HTTPException(409, "link_conflict")
    seq = db.execute(
        "UPDATE oa.libraries SET head=head+1 WHERE id=%s RETURNING head", (library,)
    ).fetchone()["head"]
    db.execute(
        "INSERT INTO oa.changes(library,seq,event,actor,request_hash,link,revision,action) VALUES (%s,%s,%s,%s,%s,%s,%s,%s)",
        (
            library,
            seq,
            item.event,
            member.actor,
            digest,
            item.id,
            revision,
            item.action,
        ),
    )
    return {
        "seq": seq,
        "revision": revision,
        "replay": False,
        "withdrawn": item.action == "withdraw",
    }


@router.post("/changes")
def update(library: UUID, item: Change, authorization: Authorization = None):
    with access(library, authorization, write=True) as (db, member):
        return change(db, member, item)


@router.get("/changes")
def changes(
    library: UUID,
    authorization: Authorization = None,
    after: int = Query(0, ge=0),
    limit: int = Query(100, ge=1, le=500),
):
    with access(library, authorization) as (db, member):
        if after > member.head:
            raise HTTPException(409, "cursor_conflict")
        rows = db.execute(
            """SELECT c.seq,c.link AS id,c.event,c.action,c.revision,(c.actor=%s) AS mine,
                CASE WHEN NOT l.withdrawn THEN l.pmid::text END AS pmid,
                CASE WHEN NOT l.withdrawn THEN l.study END AS study,
                CASE WHEN NOT l.withdrawn THEN l.analysis END AS role
            FROM oa.changes c JOIN oa.links l ON (l.library,l.id)=(c.library,c.link)
            WHERE c.library=%s AND c.seq>%s ORDER BY c.seq LIMIT %s""",
            (member.actor, library, after, limit),
        ).fetchall()
        return {
            "snapshot": member.head,
            "cursor": rows[-1]["seq"] if rows else after,
            "items": rows,
        }


class Lookup(Record):
    pmid: PMID
    limit: int = Field(50, ge=1, le=100)
    after: PMID | None = None
    snapshot: int | None = Field(None, ge=0)


@router.post("/related")
def lookup(library: UUID, query: Lookup, authorization: Authorization = None):
    with access(library, authorization) as (db, member):
        if query.after and query.snapshot is None:
            raise HTTPException(422, "snapshot_required")
        if query.snapshot is not None and member.head != query.snapshot:
            raise HTTPException(409, "snapshot_changed")
        return graph.related(
            db, member, int(query.pmid), int(query.after or "0"), query.limit
        )
