"""Offline administration. The service does not expose role or key management."""

import argparse
import json
import secrets
from pathlib import Path
from uuid import UUID, uuid4

from psycopg import sql

from .db import connect, fingerprint
from .directory import sign_release
from .graph import project


def migrate(db):
    db.execute("SELECT pg_advisory_xact_lock(2084117)")
    db.execute("CREATE SCHEMA IF NOT EXISTS oa")
    db.execute(
        "CREATE TABLE IF NOT EXISTS oa.migrations(name text PRIMARY KEY, digest text NOT NULL, applied timestamptz DEFAULT now())"
    )
    for path in sorted((Path(__file__).parent / "migrations").glob("*.sql")):
        body = path.read_text(encoding="utf-8")
        digest = fingerprint(body)
        old = db.execute(
            "SELECT digest FROM oa.migrations WHERE name=%s", (path.name,)
        ).fetchone()
        if old:
            if old["digest"] != digest:
                raise ValueError(f"Migration was edited after application: {path.name}")
            continue
        db.execute(body)
        db.execute(
            "INSERT INTO oa.migrations(name,digest) VALUES(%s,%s)", (path.name, digest)
        )


def grants(db, role):
    info = db.execute(
        "SELECT rolsuper,rolbypassrls,rolname=current_user AS owner FROM pg_roles WHERE rolname=%s",
        (role,),
    ).fetchone()
    if (
        not info
        or any(info.values())
        or db.execute("SELECT 1 FROM oa.workers WHERE login=%s", (role,)).fetchone()
    ):
        raise ValueError("Create a separate, non-superuser runtime role first")
    for permissions in [
        "USAGE ON SCHEMA oa",
        "SELECT, UPDATE(head) ON oa.libraries",
        "SELECT, UPDATE(seen_at) ON oa.members",
        "SELECT, INSERT, UPDATE(revision,withdrawn) ON oa.links",
        "SELECT, INSERT ON oa.changes",
        "SELECT, INSERT ON oa.cancellations",
        "SELECT ON oa.releases",
        "SELECT ON oa.workers",
        "SELECT,INSERT,UPDATE ON oa.extractions",
        "SELECT,INSERT ON oa.ai_events",
    ]:
        db.execute(
            sql.SQL("GRANT {} TO {}").format(sql.SQL(permissions), sql.Identifier(role))
        )


def assign(db, library: UUID, login: str):
    role = db.execute(
        "SELECT rolsuper,rolbypassrls,rolname=current_user AS owner FROM pg_roles WHERE rolname=%s",
        (login,),
    ).fetchone()
    if (
        not role
        or any(role.values())
        or db.execute(
            "SELECT has_column_privilege(%s,'oa.members','token_hash','SELECT') AS api",
            (login,),
        ).fetchone()["api"]
    ):
        raise ValueError(
            "Use a separate non-admin worker role without access to tokens"
        )
    for permission in [
        "USAGE ON SCHEMA oa",
        "SELECT ON oa.workers",
        "SELECT(actor,library,access,revoked),UPDATE(seen_at) ON oa.members",
        "SELECT,UPDATE(head) ON oa.libraries",
        "SELECT,UPDATE ON oa.extractions",
        "SELECT,INSERT ON oa.ai_events",
    ]:
        db.execute(
            sql.SQL("GRANT {} TO {}").format(sql.SQL(permission), sql.Identifier(login))
        )
    db.execute(
        "INSERT INTO oa.workers(login,library) VALUES (%s,%s) ON CONFLICT DO NOTHING",
        (login, library),
    )


def grant(db, library: UUID, access: str):
    token = secrets.token_urlsafe(32)
    actor = uuid4()
    db.execute(
        "INSERT INTO oa.members(library,actor,access,token_hash) VALUES(%s,%s,%s,%s)",
        (library, actor, access, fingerprint(token)),
    )
    return {"actor": str(actor), "token": token, "library": str(library)}


def invalidate(db, *, library=None, actor=None):
    # The same transaction removes all payloads and appends one audit event
    # per job. A pending review loses authority when its reviewer is revoked.
    if actor is not None:
        where = """j.library=%s AND (j.actor=%s OR (
        j.state='closing' AND EXISTS (SELECT FROM oa.ai_events e
          WHERE e.library=j.library AND e.job=j.id AND e.revision=j.revision
          AND e.action='closing' AND e.actor=%s)))"""
        values = (library, actor, actor)
    elif library is not None:
        where, values = "j.library=%s", (library,)
    else:
        where, values = "j.expires<=now()", ()
    return db.execute(
        sql.SQL("""
      WITH cleared AS (
        UPDATE oa.extractions j SET state=%s, packet=NULL, result=NULL,
          votes='[]', revision=revision+1
        WHERE j.state NOT IN ('expired','stopped','stale') AND {}
        RETURNING library,id,revision,state
      )
      INSERT INTO oa.ai_events(library,job,revision,action)
        SELECT library,id,revision,state FROM cleared
    """).format(sql.SQL(where)),
        ("stale" if library else "expired", *values),
    ).rowcount


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest="command", required=True)
    init = sub.add_parser("init")
    init.add_argument("--runtime", required=True)
    sub.add_parser("create-library")
    ai = sub.add_parser("ai")
    ai.add_argument("library", type=UUID)
    ai.add_argument("choice", choices=["enable", "disable"])
    worker = sub.add_parser("worker")
    worker.add_argument("library", type=UUID)
    worker.add_argument("login")
    worker.add_argument("--remove", action="store_true")
    sub.add_parser("purge-expired")
    member = sub.add_parser("grant")
    member.add_argument("library", type=UUID)
    member.add_argument("role", choices=["reader", "contributor", "expert"])
    revoke = sub.add_parser("revoke")
    revoke.add_argument("library", type=UUID)
    revoke.add_argument("actor", type=UUID)
    graph = sub.add_parser("project")
    graph.add_argument("library", type=UUID)
    graph.add_argument("--runtime", required=True)
    release = sub.add_parser("publish")
    release.add_argument("file", type=Path)
    release.add_argument("--key", required=True, type=Path)
    release.add_argument("--release", required=True, type=int)
    release.add_argument("--scope", required=True)
    release.add_argument("--license-note", required=True)
    release.add_argument("--revoke", action="append", default=[])
    args = parser.parse_args()
    result = {}
    with connect() as db:
        match args.command:
            case "init":
                migrate(db)
                grants(db, args.runtime)
            case "create-library":
                library = uuid4()
                db.execute("INSERT INTO oa.libraries(id) VALUES(%s)", (library,))
                result = {"library": str(library)}
            case "ai":
                result = db.execute(
                    "UPDATE oa.libraries SET allow_ai=%s,ai_revision=ai_revision+1 WHERE id=%s RETURNING allow_ai,ai_revision",
                    (args.choice == "enable", args.library),
                ).fetchone()
                if not result:
                    raise ValueError("Unknown library")
                result["cleared"] = invalidate(db, library=args.library)
            case "worker":
                if args.remove:
                    db.execute(
                        "DELETE FROM oa.workers WHERE login=%s AND library=%s",
                        (args.login, args.library),
                    )
                else:
                    assign(db, args.library, args.login)
            case "purge-expired":
                result = {"expired": invalidate(db)}
            case "grant":
                result = grant(db, args.library, args.role)
            case "revoke":
                n = db.execute(
                    "UPDATE oa.members SET revoked=now() WHERE library=%s AND actor=%s AND revoked IS NULL",
                    (args.library, args.actor),
                ).rowcount
                result = {
                    "revoked": n,
                    "cleared": invalidate(db, library=args.library, actor=args.actor)
                    if n
                    else 0,
                }
            case "project":
                result = project(db, args.library, args.runtime)
            case "publish":
                result = sign_release(
                    db,
                    file=args.file,
                    key=args.key,
                    release=args.release,
                    scope=args.scope,
                    license_note=args.license_note,
                    revoked=args.revoke,
                )
    print(json.dumps(result))


if __name__ == "__main__":
    main()
