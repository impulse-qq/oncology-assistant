"""One operator-assigned library per worker. Never retry an uncertain send."""

import argparse
import os
import time
from contextlib import contextmanager
from datetime import UTC, datetime
from http.client import HTTPException
from pathlib import Path
from typing import TypedDict
from uuid import UUID

from psycopg.types.json import Jsonb

from . import provider
from .db import connect, fingerprint
from .extractions import erase, fetch, transition
from .packet import Packet, validate
from .policy import preview, settings
from .screen import screen


@contextmanager
def scoped(library):
    with connect() as db:
        db.execute("SET LOCAL lock_timeout='4s'")
        db.execute("SET LOCAL statement_timeout='10s'")
        row = db.execute(
            "SELECT set_config('oa.library',%s,true)", (str(library),)
        ).fetchone()
        if not row or not db.execute("SELECT oa.assigned() AS ok").fetchone()["ok"]:
            raise PermissionError("Worker has no library assignment")
        db.execute("SELECT id FROM oa.libraries WHERE id=%s FOR SHARE", (library,))
        yield db


def valid_member(db, row, reviewer=False):
    actor = row["actor"]
    if reviewer:
        vote = db.execute(
            "SELECT actor FROM oa.ai_events WHERE library=%s AND job=%s AND revision=%s AND action='closing'",
            (row["library"], row["id"], row["revision"]),
        ).fetchone()
        if not vote:
            return False
        actor = vote["actor"]
    member = db.execute(
        "SELECT access FROM oa.members WHERE library=%s AND actor=%s AND revoked IS NULL FOR SHARE",
        (row["library"], actor),
    ).fetchone()
    return member and member["access"] in (
        {"expert"} if reviewer else {"contributor", "expert"}
    )


def check(db, row):
    config = settings(db, row["library"])
    if (
        row["expires"] <= datetime.now(UTC)
        or not config
        or row["policy"] != config["revision"]
        or not valid_member(db, row)
        or row["state"] == "closing"
        and not valid_member(db, row, True)
    ):
        erase(db, row, "stale")
        return None
    packet = Packet.model_validate(row["packet"])
    text = preview(config, packet)
    if fingerprint(text) != row["input_hash"]:
        erase(db, row, "stale")
        return None
    return config, packet, text


def take(library):
    with scoped(library) as db:
        row = db.execute(
            """SELECT * FROM oa.extractions WHERE library=%s AND (
            state IN ('queued','closing') OR state='sending' AND sent<now()-interval '5 minutes'
            OR expires<=now() AND state NOT IN ('expired','stale','stopped'))
            ORDER BY created LIMIT 1 FOR UPDATE SKIP LOCKED""",
            (library,),
        ).fetchone()
        if not row:
            return None
        if row["expires"] <= datetime.now(UTC):
            return erase(db, row, "expired")
        if row["state"] == "sending":
            return transition(db, row, "uncertain")
        if not check(db, row):
            return {"state": "stale"}
        if row["state"] == "closing":
            return row
        # This transaction commits before any HTTP exchange. A crashed or
        # timed-out reservation is never returned to the runnable queue.
        if row["calls"] != 0:
            return transition(db, row, "uncertain")
        return transition(db, row, "sending", calls=1, sent=datetime.now(UTC))


def dispatch(row, key):
    library, job = row["library"], row["id"]
    with scoped(library) as db:
        current = fetch(db, library, job, lock=True)
        if (
            not current
            or current["state"] != "sending"
            or current["revision"] != row["revision"]
        ):
            return None
        ctx = check(db, current)
        if not ctx:
            return None
    config, packet, text = ctx
    result = None
    try:
        raw = provider.call(config, text, key)
    except provider.InvalidReply:
        status = "invalid"
    except (OSError, HTTPException):
        status = "uncertain"
    else:
        try:
            reply = validate(packet, raw)
            candidates = screen(job, packet, reply)
            result = {
                "reply": reply.model_dump(
                    mode="json", by_alias=True, exclude_none=True
                ),
                "candidates": candidates,
            }
            status = "waiting" if candidates else "empty"
        except (ValueError, TypeError, KeyError, OverflowError):
            status = "invalid"
    with scoped(library) as db:
        current = fetch(db, library, job, lock=True)
        if (
            not current
            or current["state"] != "sending"
            or current["revision"] != row["revision"]
            or not check(db, current)
        ):
            return None
        return transition(
            db, current, status, result=Jsonb(result) if result is not None else None
        )


class Pointer(TypedDict):
    library: str
    job: str
    revision: int


def finalize(ref: Pointer):
    library, job = UUID(ref["library"]), UUID(ref["job"])
    with scoped(library) as db:
        row = fetch(db, library, job, lock=True)
        if (
            not row
            or row["state"] != "closing"
            or row["revision"] != ref["revision"] + 1
        ):
            return
        ctx = check(db, row)
        if not ctx:
            return
        _, packet, _ = ctx
        reply = validate(packet, row["result"]["reply"])
        current = screen(job, packet, reply)
        allowed = {c["id"]: c["gate"] for c in current}
        votes = row["votes"]
        if (
            not current
            or current != row["result"]["candidates"]
            or len(votes) != len(current)
            or {v["candidate"] for v in votes} != allowed.keys()
            or any(v["approve"] and allowed[v["candidate"]] != "EXPERT" for v in votes)
        ):
            erase(db, row, "stale")
            return
        transition(db, row, "reviewed")


def checkpoint(path, row):
    # Only these IDs and the waiting revision enter LangGraph. In particular
    # the interrupt has no network operation, credentials, votes or text.
    from langgraph.checkpoint.sqlite import SqliteSaver
    from langgraph.graph import END, START, StateGraph
    from langgraph.types import Command, interrupt

    closing = row["state"] == "closing"
    ref: Pointer = {
        "library": str(row["library"]),
        "job": str(row["id"]),
        "revision": row["revision"] - int(closing),
    }
    config = {
        "configurable": {
            "thread_id": f"{ref['library']}:{ref['job']}:{ref['revision']}"
        }
    }

    def wait_for_votes(st: Pointer):
        if interrupt(dict(st)) != dict(st):
            raise ValueError("Checkpoint mismatch")
        return st

    def commit(st: Pointer):
        if st != ref:
            raise ValueError("Unexpected job")
        finalize(st)
        return st

    builder = StateGraph(Pointer)
    builder.add_node("review", wait_for_votes)
    builder.add_node("finalize", commit)
    builder.add_edge(START, "review")
    builder.add_edge("review", "finalize")
    builder.add_edge("finalize", END)
    with SqliteSaver.from_conn_string(str(path)) as saver:
        workflow = builder.compile(checkpointer=saver)
        state = workflow.get_state(config)
        if not state.values:
            workflow.invoke(ref, config)
            state = workflow.get_state(config)
        if not closing:
            return
        if state.values != ref:
            raise ValueError("Mismatched checkpoint")
        if state.next == ("review",):
            workflow.invoke(Command(resume=ref), config)
        elif state.next == ("finalize",):
            workflow.invoke(None, config)
        elif not state.next:
            # Finalization is idempotent if a backup of the ledger lags.
            finalize(ref)


def once(library, path):
    key = provider.secret()
    row = take(library)
    if not row:
        return False
    if row["state"] == "sending":
        row = dispatch(row, key)
    if row and row["state"] in ("waiting", "closing"):
        checkpoint(path, row)
    return True


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("library", type=UUID)
    parser.add_argument("--checkpoints", required=True, type=Path)
    parser.add_argument("--once", action="store_true")
    args = parser.parse_args()
    os.umask(0o077)
    os.environ.update(
        LANGSMITH_TRACING="false",
        LANGCHAIN_TRACING_V2="false",
        LANGCHAIN_TRACING="false",
    )
    while True:
        did_work = once(args.library, args.checkpoints)
        if args.once:
            break
        if not did_work:
            time.sleep(2)


if __name__ == "__main__":
    main()
