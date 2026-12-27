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
    if not info or any(info.values()):
        raise ValueError("Create a separate, non-superuser runtime role first")
    for permissions in [
        "USAGE ON SCHEMA oa",
        "SELECT, UPDATE(head) ON oa.libraries",
        "SELECT, UPDATE(seen_at) ON oa.members",
        "SELECT, INSERT, UPDATE(revision,withdrawn) ON oa.links",
        "SELECT, INSERT ON oa.changes",
        "SELECT, INSERT ON oa.cancellations",
        "SELECT ON oa.releases",
    ]:
        db.execute(
            sql.SQL("GRANT {} TO {}").format(sql.SQL(permissions), sql.Identifier(role))
        )


def grant(db, library: UUID, access: str):
    token = secrets.token_urlsafe(32)
    actor = uuid4()
    db.execute(
        "INSERT INTO oa.members(library,actor,access,token_hash) VALUES(%s,%s,%s,%s)",
        (library, actor, access, fingerprint(token)),
    )
    return {"actor": str(actor), "token": token, "library": str(library)}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest="command", required=True)
    init = sub.add_parser("init")
    init.add_argument("--runtime", required=True)
    sub.add_parser("create-library")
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
            case "grant":
                result = grant(db, args.library, args.role)
            case "revoke":
                n = db.execute(
                    "UPDATE oa.members SET revoked=now() WHERE library=%s AND actor=%s AND revoked IS NULL",
                    (args.library, args.actor),
                ).rowcount
                result = {"revoked": n}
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
