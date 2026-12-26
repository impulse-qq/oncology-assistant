"""Summarize captured PubMed responses without publishing the abstracts."""
import argparse
import json
from pathlib import Path

# Provisional, retrospective screening by an AI assistant. No independent reviewer.
SHORTLIST = {"43190804", "43153227", "43152387", "43113798", "43097960"}


def read(path):
    return json.loads(path.read_text())


def main(directory, dest):
    control = read(directory / "discovery.json")
    mcp = read(directory / "mcp.json")
    if "pubmed" not in mcp["engines"] or control["query"] != mcp["query"]:
        raise ValueError("PubMed engine or query mismatch")
    standard = control["standard"]
    if len(set(standard)) != control["total"] or not SHORTLIST.issubset(standard):
        raise ValueError("Re-screen the changed PubMed retrieval window")
    data = {"query": control["query"], "translation": control["translation"],
            "provisional_ai_screen": sorted(SHORTLIST), "mcp_engines": len(mcp["engines"]), "runs": {}}

    def add(name, ids, **kwargs):
        if not ids or any(not x.isdigit() for x in ids):
            raise ValueError("Missing or invalid records for " + name)
        data["runs"][name] = {"ids": ids, "duplicates": len(ids) - len(set(ids)),
                              "outside_reference": sorted(set(ids) - set(standard)),
                              "shortlist_hits": len(SHORTLIST.intersection(ids)),
                              "overlap_with_equal_cutoff": len(set(ids).intersection(standard[:len(ids)])),
                              **kwargs}

    add("reference", standard)
    add("reference.top10", standard[:10])
    for key in ("10", "100"):
        item = mcp[key]
        if (item["status"] != "success" or item["error"] or control["errors_" + key]
                or item["total"] != len(item["ids"]) or any(t["errors"] for t in item["trace"])):
            raise ValueError("LDR lookup incomplete")
        add("ldr.engine." + key, control["ldr_" + key])
        add("ldr.mcp." + key, item["ids"], trace=item["trace"])
    for name, sort in [("product-raw", "default"), ("product", "relevance"),
                       ("product-repeat", "relevance")]:
        path = directory / (name + ".json")
        if name != "product" and not path.exists():
            continue
        d = read(path)
        ids = [p["pmid"] for p in d["articles"]]
        add(name, ids, total=d["total"], warnings=d["warnings"], sort=sort,
            abstracts=sum(bool(p["summary"]) for p in d["articles"]))
        add(name + ".top10", ids[:10])
        if name == "product-repeat":
            first = data["runs"]["product"]["ids"]
            data["repeat"] = {
                "top10_overlap": len(set(first[:10]).intersection(ids[:10])),
                "changed_ids": sorted(set(first).symmetric_difference(ids)),
                "original_shortlist_ranks": {p: first.index(p) + 1 for p in sorted(SHORTLIST) if p in first},
                "repeat_shortlist_ranks": {p: ids.index(p) + 1 for p in sorted(SHORTLIST) if p in ids},
            }
    dest.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory", type=Path)
    parser.add_argument("dest", type=Path)
    args = parser.parse_args()
    main(args.directory, args.dest)
