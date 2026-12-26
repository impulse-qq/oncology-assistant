"""Compare LDR-generated PubMed searches and source links with the fixed reference.

No LDR installation or network access is needed. Only use the public-topic
experiment. Review the generated search terms before sharing this file.
"""

import argparse
from collections import Counter
import hashlib
import json
import re
from pathlib import Path


SOURCES_START = "<!-- LDR_APPENDED_SOURCES_START -->"
PMID_LINK = re.compile(r"https?://pubmed\.ncbi\.nlm\.nih\.gov/([0-9]+)(?=/?(?:[?#)\s>]|$))")


def validate_ids(ids):
    if not isinstance(ids, list) or any(not re.fullmatch(r"[1-9][0-9]*", i) for i in ids):
        raise ValueError("Expected a list of PubMed identifiers")


def counts(reference, report):
    if reference["query"] != report["query"] or reference["mcp_engines"] != report["mcp_engines"]:
        raise ValueError("Reference or engine list changed")
    standard = set(reference["runs"]["reference"]["ids"])
    shortlist = set(reference["provisional_ai_screen"])
    if not standard or not shortlist <= standard:
        raise ValueError("Check the fixed reference and provisional screen")
    searches = report["trace"]
    all_ids = []
    for step in searches:
        if set(step) != {"terms", "ids", "max", "elapsed", "errors"} or not step["terms"].strip():
            raise ValueError("Unexpected PubMed lookup format")
        validate_ids(step["ids"])
        if not (0 < step["max"] and len(step["ids"]) <= min(100, step["max"]) and step["elapsed"] >= 0):
            raise ValueError("Invalid request size or elapsed time")
        all_ids.extend(step["ids"])
    for key in ("body_pmids", "source_pmids"):
        validate_ids(report[key])
    terms = [step["terms"].lower() for step in searches]
    hits = set(all_ids)
    bibliography = set(report["source_pmids"])
    exact = [s for s in searches if s["terms"] == report["query"]]
    fixed_ids = {pmid for s in exact for pmid in s["ids"]}

    def overlaps(ids):
        return {"unique": len(ids), "in_reference": sorted(ids & standard),
                "in_shortlist": sorted(ids & shortlist), "outside_reference": len(ids - standard)}

    return {
        "lookups": len(terms), "with_errors": sum(bool(s["errors"]) for s in searches),
        "nonempty": sum(bool(s["ids"]) for s in searches),
        "exact_terms": len(exact), "from_exact_terms": overlaps(fixed_ids),
        "edat_marker": sum("[edat]" in q for q in terms),
        "pdat_marker": sum("[pdat]" in q for q in terms),
        "limits": sorted({s["max"] for s in searches}),
        "id_occurrences": len(all_ids), "repeated_ids": len(all_ids) - len(hits),
        "retrieved": overlaps(hits), "sources": overlaps(bibliography),
        "source_ids_not_in_trace": sorted(bibliography - hits),
    }


def model_statuses(path):
    """Extract status counts from a single report run's local client log."""
    text = path.read_text()
    # Console logs may wrap the completions URL in the middle of a word.
    compact = re.sub(r"\s+", "", text)
    requests = re.findall(r'http://127\.0\.0\.1:19651/v1/chat/completions"HTTP/1\.1(\d{3})', compact)
    if not requests or len(requests) != text.count("HTTP Request:"):
        raise ValueError("Could not reconcile all model requests with the loopback service")
    return dict(Counter(requests))


def score(reference, path, log=None):
    private = json.loads(path.read_text())
    data = private["report"]
    content = path.with_suffix(".md").read_text()
    body, separator, sources = content.rpartition(SOURCES_START)
    if (not separator or not sources.lstrip().startswith("## Sources")
            or len(content) != data["characters"] or data["error"] or "pubmed" not in private["engines"]):
        raise ValueError("Report incomplete or missing its LDR bibliography")
    body_ids, source_ids = PMID_LINK.findall(body), PMID_LINK.findall(sources)
    if list(dict.fromkeys(body_ids + source_ids)) != data["ids"]:
        raise ValueError("Check PubMed links against the original extraction")
    observation = {
        "mode": private.get("mode", "report"),
        "query": private["query"], "mcp_engines": len(private["engines"]),
        "elapsed_ms": data["elapsed"], "characters": len(content),
        "sha256": hashlib.sha256(content.encode()).hexdigest(),
        "body_pmids": body_ids, "source_pmids": source_ids, "trace": data["trace"],
    }
    if log is not None:
        observation["model_http"] = model_statuses(log)
    observation["summary"] = counts(reference, observation)
    return observation


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("private", type=Path, help="JSON output of discovery.py report, next to its .md")
    parser.add_argument("dest", type=Path)
    parser.add_argument("--model-log", type=Path, help="Optional console log of this single LDR report")
    parser.add_argument("--reference", type=Path, default=Path(__file__).parent / "observations/discovery.json")
    args = parser.parse_args()
    result = score(json.loads(args.reference.read_text()), args.private, args.model_log)
    args.dest.write_text(json.dumps(result, ensure_ascii=False, indent=2) + "\n")
    print(json.dumps(result["summary"], indent=2))
