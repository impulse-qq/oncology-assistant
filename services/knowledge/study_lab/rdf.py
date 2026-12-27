"""Lossless projection for the fixed facts vocabulary. No rules supplied by models."""

import json
import re
from collections import defaultdict

from pyoxigraph import BlankNode, Literal, NamedNode, RdfFormat, Triple, parse
from pyshacl import validate
from rdflib import Graph

from knowledge.db import fingerprint

NS = "https://vocab.oa.test/study"
DATA = "https://data.oa.test/records/"
PREFIX = f"""
@prefix m: <{NS}#> .
@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
@prefix owl: <http://www.w3.org/2002/07/owl#> .
@prefix sh: <http://www.w3.org/ns/shacl#> .
@prefix x: <{DATA}> .
"""


def require(condition, reason):
    if not condition:
        raise ValueError(reason)


def literal(label):
    return json.dumps(label, ensure_ascii=False)


def documents(packet, rows):
    """All IRIs are assigned by the packet validator. User labels are literals."""
    seed = [
        PREFIX,
        f'<{NS}> a owl:Ontology ; rdfs:label "Research records"@en ; owl:versionInfo "1.0.0" ; <http://purl.org/dc/terms/description> "Single-unit replay" .',
    ]
    shapes = [PREFIX]
    facts = [PREFIX]
    for kind in sorted({k for p in packet.shapes for k in [p.source, p.to]}):
        seed.append(f'm:{kind} a owl:Class ; rdfs:label "{kind}"@en .')
    for p in packet.shapes:
        seed.append(
            f"m:{p.id} a owl:ObjectProperty ; rdfs:label {literal(p.name)} ; rdfs:domain m:{p.source} ; rdfs:range m:{p.to} ."
        )
        shapes.append(
            f"m:{p.id}Shape a sh:NodeShape ; sh:targetSubjectsOf m:{p.id} ; sh:class m:{p.source} ; sh:property [ sh:path m:{p.id} ; sh:class m:{p.to} ] ."
        )
    used = {i for row in rows for i in [row.subject, row.object]}
    for node in packet.nodes:
        if node.id in used:
            facts.append(
                f"x:{node.id} a m:{node.type} ; rdfs:label {literal(node.name)} ."
            )
    for row in rows:
        facts.append(f"x:{row.subject} m:{row.predicate} x:{row.object} .")
    return tuple("\n".join(lines) for lines in (seed, shapes, facts))


def triples(ttl):
    return {
        Triple(q.subject, q.predicate, q.object)
        for q in parse(ttl, format=RdfFormat.TURTLE)
    }


def catalog(client, seed):
    (entry,) = client.get("/ontologies").raise_for_status().json()["ontologies"]
    (head,) = entry["heads"]
    version = head["version_iri"]
    require(
        entry["iri"] == NS
        and entry["versions"] == 1
        and not entry["diverged"]
        and head["version"] == "1.0.0"
        and not head["removed"]
        and re.fullmatch(re.escape(NS) + r"#[0-9a-f]{64}", version),
        "unverified catalog",
    )
    key = version.split("#")[1]
    ttl = client.get(f"/ontologies/study/versions/{key}").raise_for_status().text

    # Ignore only catalog metadata. Compare the complete set of terms and constraints.
    def content(graph):
        return {
            t
            for t in triples(graph)
            if isinstance(t.subject, NamedNode) and t.subject.value.startswith(NS + "#")
        }

    terms = content(ttl)
    require(terms and terms == content(seed), "catalog changes the release")
    return {
        "version": version,
        "terms": fingerprint("\n".join(sorted(map(str, terms)))),
    }


def result(reply, focus):
    (item,) = reply["results"]
    out = item["outcome"]
    meta = out["metadata"]
    data = out["data"]
    require(
        item["status_code"] == 200
        and out["status"] == meta["status"] == "success"
        and meta["chunks_processed"] == 1
        and meta["chunks_remaining"] == 0
        and meta["failed_units"] == [],
        "incomplete unit",
    )
    budget = meta["budget"]
    require(
        budget["calls_count"] == 1
        and budget["cache_hits"] == 0
        and budget["facts_operations_count"] == 1
        and budget["ontology_operations_count"] == 0,
        "unexpected calls",
    )
    metrics = meta["retrieval_metrics"]
    require(
        metrics["ontology_context_mode"] == "fixed_single_ontology"
        and metrics["ontology_snapshot_triples"] > 0
        and not data["ontology"]
        and not data["ontology_artifacts"]
        and not meta["ontology_versions"],
        "unexpected schema output",
    )
    conf = meta["facts_conformance"]
    require(
        conf["shacl_evaluated"] is True
        and conf["shacl_vacuous"] is False
        and conf["conforms"] is True
        and conf["shacl_focus_nodes"] == focus
        and not conf["shacl_violations"],
        "incomplete SHACL coverage",
    )
    require(
        not any(
            [
                meta["facts_repairs"],
                meta["facts_gate_repairs"],
                meta["facts_validation_findings"],
                conf["repairs_applied"],
                conf["findings"],
            ]
        )
        and not any(v for k, v in metrics.items() if k.startswith("facts_")),
        "repaired or dropped output",
    )
    return data["facts"]


def verify(facts, expected, shapes, text):
    """Join every reified statement to every document position before projection."""
    projected, origins, derived, positions = (
        set(),
        defaultdict(set),
        defaultdict(set),
        defaultdict(set),
    )
    identifiers = set()
    for t in triples(facts):
        p = t.predicate.value
        if p == "http://www.w3.org/1999/02/22-rdf-syntax-ns#reifies":
            require(
                isinstance(t.subject, BlankNode) and isinstance(t.object, Triple),
                "malformed reification",
            )
            origins[t.object].add(t.subject)
        elif p == "http://www.w3.org/ns/prov#wasDerivedFrom":
            derived[t.subject].add(t.object)
        elif p == "https://schema.org/position":
            positions[t.subject].add(t.object)
        elif p == "https://schema.org/identifier":
            identifiers.add((t.subject, t.object))
        elif isinstance(t.subject, NamedNode) and t.subject.value.startswith(
            "https://growgraph.dev/doc/"
        ):
            require(
                p
                in {
                    "http://www.w3.org/1999/02/22-rdf-syntax-ns#type",
                    "http://www.w3.org/ns/prov#generatedAtTime",
                },
                "unexpected source data",
            )
        else:
            projected.add(t)
    require(
        projected == triples(expected) == origins.keys(),
        "changed graph or missing provenance",
    )
    require(
        len(positions) == 1 and list(positions.values()) == [{Literal(0)}],
        "source count or position changed",
    )
    (unit,) = positions.keys()
    hid = fingerprint(text)[:12]
    require(
        isinstance(unit, NamedNode)
        and re.fullmatch(r"https://growgraph\.dev/doc/[0-9a-f]{12}/" + hid, unit.value)
        and identifiers == {(unit, Literal(hid))},
        "source text changed",
    )
    require(
        sum(map(len, origins.values())) == len(derived)
        and {v for values in origins.values() for v in values} == derived.keys()
        and all(v == positions.keys() for v in derived.values()),
        "broken provenance",
    )
    graph = Graph().parse(data="\n".join(f"{t} ." for t in projected), format="nt")
    valid, _, _ = validate(
        graph,
        shacl_graph=Graph().parse(data=shapes, format="turtle"),
        inference="none",
        do_owl_imports=False,
        advanced=False,
    )
    require(valid, "explicit types fail independent SHACL")
    return [
        {
            "subject": t.subject.value.removeprefix(DATA),
            "predicate": t.predicate.value.removeprefix(NS + "#"),
            "object": t.object.value.removeprefix(DATA),
            "annotations": len(annotations),
        }
        for t, annotations in origins.items()
        if t.predicate.value.startswith(NS + "#")
    ]
