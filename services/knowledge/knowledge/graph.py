"""Rebuildable AGE projection. Only fixed queries with internal integer values."""

import os
from uuid import UUID

import psycopg
from psycopg import sql

from .db import Member


def graph_name(key: int) -> str:
    return f"oa_trials_{key:d}"


def cypher(graph: str, code: str, columns: str):
    # AGE requires a dollar-quoted constant. Reject delimiters even in
    # internal templates before embedding them in a SQL statement.
    if "$" in code:
        raise ValueError("Invalid traversal template")
    return sql.SQL("SELECT * FROM ag_catalog.cypher({}, $${}$$) AS q({})").format(
        sql.Literal(graph), sql.SQL(code), sql.SQL(columns)
    )


def project(db, library: UUID, runtime: str):
    # Readers take the same row FOR SHARE. Replacing the graph, verifying
    # every edge, granting read access and advancing the cursor are atomic.
    row = db.execute(
        "SELECT graph_key,head FROM oa.libraries WHERE id=%s FOR UPDATE", (library,)
    ).fetchone()
    if not row:
        raise ValueError("No such library")
    db.execute("LOAD 'age'")
    db.execute("SET LOCAL search_path = ag_catalog,pg_catalog,pg_temp")
    db.execute("SET LOCAL client_min_messages=warning")
    graph = graph_name(row["graph_key"])
    if db.execute(
        "SELECT 1 FROM ag_catalog.ag_graph WHERE name=%s", (graph,)
    ).fetchone():
        db.execute("SELECT ag_catalog.drop_graph(%s,true)", (graph,))
    db.execute("SELECT ag_catalog.create_graph(%s)", (graph,))
    rows = db.execute(
        "SELECT edge,pmid,substring(study from 4)::bigint AS n,revision FROM oa.links "
        "WHERE library=%s AND NOT withdrawn ORDER BY edge",
        (library,),
    ).fetchall()
    # Only DB integers can enter this template, never a label, user query,
    # unvalidated identifier, document or model output.
    for offset in range(0, len(rows), 64):
        batch = ",".join(
            f"{{k:{r['edge']:d},p:{r['pmid']:d},n:{r['n']:d},v:{r['revision']:d}}}"
            for r in rows[offset : offset + 64]
        )
        statement = cypher(
            graph,
            "UNWIND [" + batch + "] AS x "
            "MERGE (p:Paper {pid:x.p}) MERGE (t:Trial {nid:x.n}) "
            "CREATE (p)-[:REPORT {k:x.k,v:x.v}]->(t)",
            "result agtype",
        )
        db.execute(statement).fetchall()
    if rows:
        check = cypher(
            graph,
            "MATCH (a:Paper)-[r:REPORT]->(s:Trial) RETURN r.k,a.pid,s.nid,r.v",
            "edge agtype,pmid agtype,n agtype,revision agtype",
        )
        scanned = db.execute(
            sql.SQL(
                "SELECT edge::text::bigint AS edge,pmid::text::bigint AS pmid,n::text::bigint AS n,"
                "revision::text::integer AS revision FROM ({}) x ORDER BY 1"
            ).format(check)
        ).fetchall()
        if scanned != rows:
            raise ValueError("Graph verification failed")
        # A rebuild creates fresh label tables. Populate planner statistics
        # before readers can traverse them, even with autovacuum delayed.
        for label in ("Paper", "Trial", "REPORT"):
            db.execute(
                sql.SQL("ANALYZE {}.{}").format(
                    sql.Identifier(graph), sql.Identifier(label)
                )
            )
    for schema in ("ag_catalog", graph):
        db.execute(
            sql.SQL("GRANT USAGE ON SCHEMA {} TO {}").format(
                sql.Identifier(schema), sql.Identifier(runtime)
            )
        )
        db.execute(
            sql.SQL("GRANT SELECT ON ALL TABLES IN SCHEMA {} TO {}").format(
                sql.Identifier(schema), sql.Identifier(runtime)
            )
        )
    db.execute("UPDATE oa.libraries SET projected=head WHERE id=%s", (library,))
    return {"edges": len(rows), "seq": row["head"]}


def query(use_graph, member, pmid):
    traversal = sql.SQL("")
    if use_graph:
        path = cypher(
            graph_name(member.graph_key),
            f"MATCH (a:Paper {{pid:{pmid:d}}})-[r:REPORT]->(s:Trial)<-[u:REPORT]-(b:Paper) "
            "WHERE a.pid <> b.pid RETURN s.nid,a.pid,b.pid,r.k,r.v,u.k,u.v",
            "n agtype,pa agtype,pb agtype,rk agtype,rv agtype,uk agtype,uv agtype",
        )
        traversal = sql.SQL("""
            JOIN ({}) g ON
              (a.edge,a.revision,a.pmid,substring(a.study from 4)::bigint)=
              (g.rk::text::bigint,g.rv::text::int,g.pa::text::bigint,g.n::text::bigint)
            AND
              (b.edge,b.revision,b.pmid,substring(b.study from 4)::bigint)=
              (g.uk::text::bigint,g.uv::text::int,g.pb::text::bigint,g.n::text::bigint)
        """).format(path)
    # Authorization, current revisions and visibility precede pagination.
    return sql.SQL("""
        WITH paths AS (
          SELECT DISTINCT ON (b.pmid,a.study,a.analysis,b.analysis)
              b.pmid,a.study,a.analysis AS origin,b.analysis AS target,
              a.id AS a_id,b.id AS b_id,a.revision AS a_rev,b.revision AS b_rev
          FROM oa.links a JOIN oa.links b
            ON a.library=b.library AND a.study=b.study AND b.pmid<>a.pmid
          {}
          WHERE a.library=%s AND a.pmid=%s AND NOT a.withdrawn AND NOT b.withdrawn
            AND b.pmid>%s
          ORDER BY b.pmid,a.study,a.analysis,b.analysis,a.edge,b.edge
        )
        SELECT pmid::text AS pmid, jsonb_agg(jsonb_build_object(
            'study',study,'origin',origin,'target',target,'a_id',a_id,'b_id',b_id,
            'a_rev',a_rev,'b_rev',b_rev) ORDER BY study,origin,target) AS paths
        FROM paths GROUP BY paths.pmid ORDER BY paths.pmid LIMIT %s
    """).format(traversal)


def related(db, member: Member, pmid: int, after: int, limit: int):
    args = (member.library, pmid, after, limit + 1)
    mode = os.getenv("OA_GRAPH", "sql")
    backend = "sql"
    rows = None
    if mode == "age":
        backend = "sql_lag"
        if member.projected == member.head and member.head:
            try:
                # One savepoint lets us recover from a missing or unavailable extension.
                with db.transaction():
                    db.execute("SET LOCAL search_path=ag_catalog,pg_catalog,pg_temp")
                    rows = db.execute(query(True, member, pmid), args).fetchall()
                    backend = "age"
            except psycopg.Error:
                backend = "sql_fallback"
    if rows is None:
        rows = db.execute(query(False, member, pmid), args).fetchall()
    return {
        "snapshot": member.head,
        "backend": backend,
        "items": rows[:limit],
        "next": rows[limit - 1]["pmid"] if len(rows) > limit else None,
        "use": "discovery_only",
    }
