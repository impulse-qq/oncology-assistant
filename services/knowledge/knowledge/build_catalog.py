"""Turn complete public data exports into a small, reviewable offline directory."""

import argparse
import json
import re
import xml.etree.ElementTree as ET
from datetime import UTC, date, datetime
from hashlib import sha256
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

from .directory import Directory

MAX_FILE = 32 * 1024 * 1024
MAX_CATALOG = 4 * 1024 * 1024
PMID = re.compile("[1-9][0-9]{0,11}")
TRIAL = re.compile("NCT[0-9]{8}")


def read(path: Path, limit=MAX_FILE):
    if not path.is_file() or path.stat().st_size > limit:
        raise ValueError("Invalid or oversized input")
    return path.read_text(encoding="utf-8-sig")


def check_source(url):
    # Sources become visible to everyone who receives this file. Never copy
    # local paths or service parameters into a catalog.
    u = urlsplit(url)
    query = parse_qs(u.query, keep_blank_values=True)
    if (u.scheme, u.netloc, u.path, u.fragment) != (
        "https",
        "clinicaltrials.gov",
        "/api/v2/studies",
        "",
    ):
        raise ValueError("Expected a public ClinicalTrials.gov studies query")
    if not all(
        k.startswith(("query.", "filter."))
        or k in {"format", "fields", "sort", "pageSize", "countTotal"}
        for k in query
    ):
        raise ValueError("Unexpected public query parameter")
    if query.get("countTotal") != ["true"] or query.get("format", ["json"]) != ["json"]:
        raise ValueError("Use format=json and countTotal=true")
    if "fields" in query and not {"NCTId", "Acronym", "Reference"}.issubset(
        {k.strip() for v in query["fields"] for k in v.split(",")}
    ):
        raise ValueError("Include fields NCTId,Acronym,Reference")


def study_rows(path: Path):
    page = json.loads(read(path))
    studies = page["studies"]
    if (
        not isinstance(studies, list)
        or page.get("nextPageToken")
        or type(page.get("totalCount")) is not int
        or page["totalCount"] != len(studies)
    ):
        raise ValueError(
            "Incomplete registry query. Split into smaller complete groups."
        )
    seen = set()
    for study in studies:
        protocol = study["protocolSection"]
        ident = protocol["identificationModule"]
        nct = ident["nctId"]
        if not TRIAL.fullmatch(nct) or nct in seen:
            raise ValueError("Invalid or repeated study")
        seen.add(nct)
        alias = ident.get("acronym")
        if alias is not None and (
            not isinstance(alias, str)
            or len(alias.encode("utf-16-le")) > 200
            or re.search(r"[\x00-\x1f\x7f]", alias)
        ):
            raise ValueError("Invalid acronym")
        linked = set()
        absent = 0
        for ref in protocol.get("referencesModule", {}).get("references", []):
            pmid = ref.get("pmid")
            if pmid in (None, ""):
                absent += 1
                continue
            if not PMID.fullmatch(pmid) or ref.get("type") not in (
                "RESULT",
                "DERIVED",
                "BACKGROUND",
            ):
                raise ValueError("Unknown reference format")
            linked.add((nct, pmid, ref["type"]))
        yield (
            nct,
            (alias.strip() or None if alias is not None else None, linked, absent),
        )


def article_rows(path: Path):
    xml = read(path)
    # PubMed XML carries a PUBLIC doctype. No internal declarations, custom
    # entities, external file loading, or traversal into the reference list.
    if "\0" in xml or "<!ENTITY" in xml or re.search(r"<!DOCTYPE[^>]*\[", xml):
        raise ValueError("Unexpected XML declarations")
    root = ET.fromstring(xml)
    if root.tag != "PubmedArticleSet" or not len(root):
        raise ValueError("Expected PubmedArticleSet")
    for record in root:
        if record.tag != "PubmedArticle":
            raise ValueError("Expected PubmedArticle records")
        pmid = record.findtext("MedlineCitation/PMID", "").strip()
        if not PMID.fullmatch(pmid):
            raise ValueError("Invalid PMID")
        article = record.find("MedlineCitation/Article")
        if article is None:
            raise ValueError("Missing PubMed article")
        codes = set()
        for bank in article.findall("DataBankList/DataBank"):
            if (
                bank.findtext("DataBankName", "").strip().lower()
                != "clinicaltrials.gov"
            ):
                continue
            for node in bank.findall("AccessionNumberList/AccessionNumber"):
                code = (node.text or "").strip()
                if TRIAL.fullmatch(code):
                    codes.add(code)
        yield pmid, codes


def combine(mapping, rows):
    for key, value in rows:
        if mapping.setdefault(key, value) != value:
            raise ValueError("Conflicting snapshots for the same record")


def changes(before: Directory, after: Directory):
    def diff(key):
        a, b = set(getattr(before, key)), set(getattr(after, key))
        return {"added": len(b - a), "removed": len(a - b)}

    return {key: diff(key) for key in ("studies", "registry", "index")}


def build(args):
    if args.day > datetime.now(UTC).date():
        raise ValueError("Snapshot date is in the future")
    studies, articles = {}, {}
    queries = []
    for file, url in args.registry:
        check_source(url)
        queries.append(url)
        combine(studies, study_rows(Path(file)))
    for path in args.pubmed:
        combine(articles, article_rows(path))
    registry = sorted(link for _, links, _ in studies.values() for link in links)
    pairs = {(pmid, nct) for pmid, ids in articles.items() for nct in ids}
    data = {
        "format": "trial-directory/example-v1"
        if args.example
        else "trial-directory/v1",
        "date_utc": args.day.isoformat(),
        "sources": {
            "registry": list(dict.fromkeys(queries)),
            "index": "https://pubmed.ncbi.nlm.nih.gov/help/#si",
        },
        "columns": {
            "studies": ["nct", "acronym"],
            "registry": ["nct", "pmid", "role"],
            "index": ["pmid", "nct"],
        },
        "studies": sorted((nct, alias) for nct, (alias, _, _) in studies.items()),
        "registry": registry,
        "index": sorted((p, nct) for p, nct in pairs if nct in studies),
    }
    raw = json.dumps(data, ensure_ascii=False, separators=(",", ":")).encode()
    if len(raw) > MAX_CATALOG:
        raise ValueError("Split this directory into smaller topics")
    checked = Directory.model_validate_json(raw)
    missing = sorted({pmid for _, pmid, _ in registry} - articles.keys(), key=int)
    summary = {
        "date": data["date_utc"],
        "sha256": sha256(raw).hexdigest(),
        "studies": len(studies),
        "acronyms": sum(bool(v[0]) for v in studies.values()),
        "registry": len(registry),
        "references_without_pmid": sum(v[2] for v in studies.values()),
        "pubmed_articles": len(articles),
        "index": len(checked.index),
        "out_of_scope_index": len(pairs) - len(checked.index),
        "missing_pubmed_articles": len(missing),
    }
    if args.list_missing:
        summary["missing"] = missing
    if args.previous:
        before = Directory.model_validate_json(read(args.previous, MAX_CATALOG))
        summary["changes"] = changes(before, checked)
    with args.out.open("xb") as f:
        f.write(raw)
    return summary


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument(
        "--day",
        required=True,
        type=date.fromisoformat,
        help="UTC date of the input snapshot",
    )
    p.add_argument(
        "--registry",
        required=True,
        nargs=2,
        metavar=("JSON", "PUBLIC_URL"),
        action="append",
    )
    p.add_argument("--pubmed", nargs="+", type=Path, default=[], metavar="XML")
    p.add_argument(
        "--list-missing",
        action="store_true",
        help="Include PMIDs absent from supplied PubMed XML",
    )
    p.add_argument(
        "--example",
        action="store_true",
        help="Mark as an example, never eligible for registry alerts",
    )
    p.add_argument("--previous", type=Path)
    p.add_argument("--out", required=True, type=Path, help="Write a new file only")
    args = p.parse_args()
    try:
        print(json.dumps(build(args), indent=2))
    except (
        OSError,
        ValueError,
        TypeError,
        KeyError,
        AttributeError,
        ET.ParseError,
    ) as error:
        # Avoid printing response bodies and local paths in automated logs.
        if type(error) is ValueError:
            p.error(str(error))
        p.error(f"Could not build catalog ({type(error).__name__})")


if __name__ == "__main__":
    main()
