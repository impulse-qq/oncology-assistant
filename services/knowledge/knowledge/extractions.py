"""Bounded queue, expert inbox and erasure. Only ID lookups in one library."""

from datetime import UTC, datetime
from uuid import UUID

from fastapi import APIRouter, HTTPException
from psycopg import sql
from psycopg.types.json import Jsonb
from pydantic import Field, model_validator

from .db import access, fingerprint
from .directory import Record
from .links import Authorization
from .packet import Digest, Packet, UUIDField, compact, validate
from .policy import preview, settings
from .screen import screen

router = APIRouter(prefix="/v1/libraries/{library}/extractions")


class Submission(Record):
    id: UUIDField
    policy: Digest
    input: Digest
    share_for_review: bool
    allow_model: bool
    calls: int = Field(ge=1, le=1)
    packet: Packet


class Vote(Record):
    candidate: UUIDField
    approve: bool
    reason: str = Field(min_length=1, max_length=1000)


class Decision(Record):
    event: UUIDField
    revision: int = Field(ge=1)
    input: Digest
    policy: Digest
    votes: list[Vote] = Field(min_length=1, max_length=48)

    @model_validator(mode="after")
    def distinct(self):
        if len({v.candidate for v in self.votes}) != len(self.votes) or any(
            not v.reason.strip() or "\0" in v.reason for v in self.votes
        ):
            raise ValueError("One reason per candidate required")
        return self


class Stop(Record):
    pass


def event(db, row, action, actor=None, key=None):
    db.execute(
        "INSERT INTO oa.ai_events(library,job,revision,action,actor,event) VALUES(%s,%s,%s,%s,%s,%s)",
        (row["library"], row["id"], row["revision"], action, actor, key),
    )


def transition(db, row, state, *, actor=None, key=None, **values):
    if not values.keys() <= {"packet", "result", "votes", "calls", "sent"}:
        raise ValueError("Unknown transition")
    fields = sql.SQL("").join(
        sql.SQL(",{}=%s").format(sql.Identifier(k)) for k in values
    )
    updated = db.execute(
        sql.SQL("""UPDATE oa.extractions SET state=%s,revision=revision+1 {}
        WHERE library=%s AND id=%s AND revision=%s RETURNING *""").format(fields),
        (state, *values.values(), row["library"], row["id"], row["revision"]),
    ).fetchone()
    if not updated:
        raise HTTPException(409, "outdated_job")
    event(db, updated, state, actor, key)
    return updated


def erase(db, row, state, actor=None):
    return transition(
        db, row, state, packet=None, result=None, votes=Jsonb([]), actor=actor
    )


def fetch(db, library, job, *, lock=False):
    stmt = "SELECT * FROM oa.extractions WHERE library=%s AND id=%s"
    return db.execute(stmt + (" FOR UPDATE" if lock else ""), (library, job)).fetchone()


def status(row, member):
    expired = row["expires"] <= datetime.now(UTC)
    return {
        "id": row["id"],
        "input": row["input_hash"],
        "policy": row["policy"],
        "state": "expired" if expired else row["state"],
        "revision": row["revision"],
        "mine": row["actor"] == member.actor,
        "expires": row["expires"],
        "calls": row["calls"],
    }


def require_settings(db, library):
    config = settings(db, library)
    if not config:
        raise HTTPException(403, "processing_disabled")
    return config


@router.get("/policy")
def capability(library: UUID, authorization: Authorization = None):
    with access(library, authorization) as (db, m):
        if m.access == "reader":
            raise HTTPException(403, "insufficient_role")
        return {**require_settings(db, library), "role": m.access}


@router.post("")
def submit(library: UUID, item: Submission, authorization: Authorization = None):
    with access(library, authorization, write=True) as (db, m):
        config = require_settings(db, library)
        if not item.share_for_review or not item.allow_model:
            raise HTTPException(403, "missing_consent")
        if (
            item.policy != config["revision"]
            or fingerprint(preview(config, item.packet)) != item.input
        ):
            raise HTTPException(409, "preview_changed")
        digest = fingerprint(
            compact([str(library), str(m.actor), item.policy, item.input])
        )
        old = fetch(db, library, item.id)
        if old:
            if old["request_hash"] != digest or old["actor"] != m.actor:
                raise HTTPException(409, "conflicting_job")
            return status(old, m)
        count = db.execute(
            """SELECT count(*) AS n FROM oa.extractions
            WHERE library=%s AND actor=%s AND created>now()-interval '24 hours'""",
            (library, m.actor),
        ).fetchone()["n"]
        if count >= config["daily"]:
            raise HTTPException(429, "budget_exhausted")
        row = db.execute(
            """INSERT INTO oa.extractions(library,id,actor,policy,request_hash,input_hash,state,packet,expires)
            VALUES(%s,%s,%s,%s,%s,%s,'queued',%s,now()+interval '1 day')
            ON CONFLICT DO NOTHING RETURNING *""",
            (
                library,
                item.id,
                m.actor,
                item.policy,
                digest,
                item.input,
                Jsonb(item.packet.wire()),
            ),
        ).fetchone()
        if not row:
            raise HTTPException(409, "duplicate_job")
        event(db, row, "queued", m.actor)
        return status(row, m)


@router.get("")
def jobs(
    library: UUID,
    authorization: Authorization = None,
    after: UUID | None = None,
    waiting: bool = False,
):
    with access(library, authorization) as (db, m):
        if m.access == "reader":
            raise HTTPException(403, "insufficient_role")
        config = require_settings(db, library)
        rows = db.execute(
            """SELECT id,policy,input_hash,revision,actor,calls,expires,state FROM oa.extractions
            WHERE library=%s AND expires>now() AND policy=%s AND id>%s
            AND state NOT IN ('expired','stopped','stale') AND (NOT %s OR state='waiting')
            AND (actor=%s OR %s)
            ORDER BY id LIMIT 51""",
            (
                library,
                config["revision"],
                after or UUID(int=0),
                waiting,
                m.actor,
                m.access == "expert",
            ),
        ).fetchall()
        return {
            "items": [status(r, m) for r in rows[:50]],
            "next": rows[49]["id"] if len(rows) > 50 else None,
        }


def authorized(db, m, job, lock=False):
    row = fetch(db, m.library, job, lock=lock)
    if (
        not row
        or m.access == "reader"
        or (row["actor"] != m.actor and m.access != "expert")
    ):
        raise HTTPException(404, "unknown_job")
    return row


@router.get("/{job}")
def detail(library: UUID, job: UUID, authorization: Authorization = None):
    with access(library, authorization) as (db, m):
        row = authorized(db, m, job)
        info = status(row, m)
        if info["state"] in ("expired", "stopped", "stale"):
            return info
        config = require_settings(db, library)
        if config["revision"] != row["policy"]:
            return {**info, "state": "stale"}
        return {
            **info,
            "packet": row["packet"],
            "result": row["result"],
            "votes": row["votes"],
        }


@router.post("/{job}/stop")
def stop(library: UUID, job: UUID, item: Stop, authorization: Authorization = None):
    with access(library, authorization, write=True) as (db, m):
        row = fetch(db, library, job, lock=True)
        if not row:
            # A late creation must not resurrect a job the user already stopped.
            row = db.execute(
                """INSERT INTO oa.extractions(library,id,actor,policy,request_hash,input_hash,state,expires)
                VALUES(%s,%s,%s,'',%s,'','stopped',now()+interval '1 day')
                ON CONFLICT DO NOTHING RETURNING *""",
                (library, job, m.actor, fingerprint(str(job))),
            ).fetchone()
            if not row:
                raise HTTPException(404, "unknown_job")
            event(db, row, "stopped", m.actor)
            return status(row, m)
        if row["actor"] != m.actor and m.access != "expert":
            raise HTTPException(404, "unknown_job")
        if row["state"] not in ("stopped", "expired", "stale"):
            row = erase(db, row, "stopped", m.actor)
        return status(row, m)


@router.post("/{job}/reviews")
def review(
    library: UUID, job: UUID, decision: Decision, authorization: Authorization = None
):
    with access(library, authorization, write=True, expert=True) as (db, m):
        row = authorized(db, m, job, True)
        config = require_settings(db, library)
        if (
            row["policy"] != config["revision"]
            or decision.policy != row["policy"]
            or row["input_hash"] != decision.input
            or row["expires"] <= datetime.now(UTC)
        ):
            raise HTTPException(409, "stale_review")
        votes = decision.model_dump(mode="json")["votes"]
        old = db.execute(
            "SELECT job,actor,revision FROM oa.ai_events WHERE library=%s AND event=%s",
            (library, decision.event),
        ).fetchone()
        if old:
            if (
                old["job"] == job
                and old["actor"] == m.actor
                and old["revision"] == decision.revision + 1
                and votes == row["votes"]
            ):
                return status(row, m)
            raise HTTPException(409, "event_conflict")
        if row["state"] != "waiting" or row["revision"] != decision.revision:
            raise HTTPException(409, "not_waiting")
        packet = Packet.model_validate(row["packet"])
        result = validate(packet, row["result"]["reply"])
        candidates = screen(job, packet, result)
        if (
            candidates != row["result"]["candidates"]
            or fingerprint(preview(config, packet)) != row["input_hash"]
        ):
            raise HTTPException(409, "review_inputs_changed")
        allowed = {c["id"]: c["gate"] for c in candidates}
        if allowed.keys() != {v["candidate"] for v in votes} or any(
            v["approve"] and allowed[v["candidate"]] != "EXPERT" for v in votes
        ):
            raise HTTPException(422, "invalid_decisions")
        return status(
            transition(
                db,
                row,
                "closing",
                votes=Jsonb(votes),
                actor=m.actor,
                key=decision.event,
            ),
            m,
        )
