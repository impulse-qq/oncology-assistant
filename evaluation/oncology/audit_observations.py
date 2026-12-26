"""Recompute the public counts without private full texts, downloads or model access."""

import argparse
import csv
from collections import Counter, defaultdict
from pathlib import Path

from controls import CASES, ROOT
from score import check, read, summarize
from window_control import verify as verify_windows


def discovery(data):
    trials = data["runs"]
    ref = trials["reference"]["ids"]
    shortlist = set(data["provisional_ai_screen"])
    check(len(set(ref)) == len(ref) and shortlist <= set(ref), "Invalid reference screen")
    for name, trial in trials.items():
        ids = trial["ids"]
        found = set(ids)
        check(trial["duplicates"] == len(ids) - len(found), name)
        check(set(trial["outside_reference"]) == found.difference(ref), name)
        check(trial["shortlist_hits"] == len(shortlist & found), name)
        check(trial["overlap_with_equal_cutoff"] == len(found.intersection(ref[:len(ids)])), name)
        if name.endswith(".top10"):
            check(ids == trials[name.removesuffix(".top10")]["ids"][:10], name)
    first, second = (trials[k]["ids"] for k in ("product", "product-repeat"))
    check(len(set(first[:10]) & set(second[:10])) == data["repeat"]["top10_overlap"], "Overlap")
    for group, ids in (("original", first), ("repeat", second)):
        ranks = {key: ids.index(key) + 1 for key in shortlist}
        check(data["repeat"][group + "_shortlist_ranks"] == ranks, "Candidate ranks")
    print(len(trials), "discovery lists,", len(ref), "reference identifiers")


def rows(path):
    with path.open(newline="") as f:
        for item in csv.DictReader(f):
            yield {k: int(v) if v.isdigit() and k in NUMERIC else v
                   for k, v in item.items() if v != ""}


NUMERIC = set("matched expected candidates retrieval_ms retr_in retr_out bm25_hit expanded "
              "findings exact gold_quoted answer_ms ans_in ans_out index".split())


def rerank(entries):
    cases = {c["id"]: c for c in CASES + read(ROOT / "holdout/cases.json")}
    manifests = [read(ROOT / src / "corpus.json") for src in ("", "holdout")]
    valid = [{f"{p['id']}:{n}" for p in group for n in range(1, p["paragraphs"] + 1)}
             for group in manifests]
    check(valid[0].isdisjoint(valid[1]), "Overlapping articles")
    seen = set()
    for entry in entries:
        key = (entry["engine"], entry["id"], entry["lang"])
        check(key not in seen and key[-1] in {"zh", "en"}, str(key))
        seen.add(key)
        case = cases[entry["id"]]
        pieces = entry.get("ranked_ids", "").split()
        ids = {p for hit in pieces for p in hit.split("+")}
        expected = case["targets"]
        hits = [p for p in expected if p in ids]
        check(len(pieces) == entry["candidates"] <= 10, str(key))
        check(ids <= valid[entry["id"].startswith("H")], str(key))
        check(entry["kind"] == case["kind"] and len(expected) == entry["expected"], str(key))
        check(hits == entry.get("hit_ids", "").split() and len(hits) == entry["matched"], str(key))
        if "status" in entry:
            flags = entry.get("quote_checks", "").split()
            check(len(flags) == entry["findings"] and flags.count("unlocated") ==
                  entry["findings"] - entry["exact"], str(key))
            check(0 <= entry["gold_quoted"] <= min(len(hits), flags.count("gold")), str(key))


def ratings(base, answers):
    counts = defaultdict(Counter)
    totals = defaultdict(Counter)
    unique = {}
    entries = {(r["engine"], r["id"], r["lang"]): r for r in answers}
    for ref in rows(base / "review.csv"):
        key = (ref["engine"], ref["id"], ref["lang"])
        check(key in entries, "Unknown case in review")
        label, response = ref["label"], ref.get("responsive")
        if "card" in ref:
            rating = (label, response)
            check(unique.setdefault(ref["card"], rating) == rating, "Conflicting card labels")
        if ref["kind"] == "finding":
            counts[key]["raw"] += 1
            counts[key]["located"] += int(label != "unlocated")
            flag = entries[key]["quote_checks"].split()[ref["index"] - 1]
            check((flag == "unlocated") == (label == "unlocated"), "Location status")
        else:
            check(ref["kind"] == "gap" and label in {"gap", "assertion"}, "Unknown gap")
        for group in (ref["engine"], ref["engine"] + "/" + ref["lang"]):
            total = totals[group]
            total[label] += 1
            if ref["kind"] == "finding":
                total["raw"] += 1
                total["located"] += int(label != "unlocated")
                total["responsive"] += int(response == "yes")
                total["direct_responsive"] += int(label == "direct" and response == "yes")
    for key, row in entries.items():
        actual = counts[key]
        check((actual["raw"], actual["located"]) == (row["findings"], row["exact"]), str(key))
    check(read(base / "review.json") == dict(totals), "Review totals disagree")
    print(len(unique), "distinct blinded reviews")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("observations", nargs="?", type=Path, default=ROOT / "observations")
    parser.add_argument("--desktop-only", action="store_true")
    args = parser.parse_args()
    base = args.observations
    snapshot = read(base / "discovery.json")
    discovery(snapshot)
    verify_windows(snapshot, read(base / "windows.json"))
    upstream = read(base / "upstream.json")
    check(upstream["query"] == snapshot["query"], "Agentero reference query")
    check(upstream["exact_title_control"]["pmid"] in snapshot["runs"]["reference"]["ids"],
          "Unknown title control")
    entries = list(rows(base / "retrieval.csv"))
    if not args.desktop_only:
        answers = list(rows(base / "answers.csv"))
        check(len(answers) == 96, "Missing controlled comparisons")
        entries.extend(answers)
        ratings(base, answers)
    rerank(entries)
    summary = summarize(entries)
    stored = read(base / "metrics.json")
    check(all(stored.get(k) == v for k, v in summary.items()), "Metric disagreement")
    check(args.desktop_only or stored.keys() == summary.keys(), "Unexpected metric")
    print(len(entries), "retrieval records and", len(summary), "summaries reproduced")


if __name__ == "__main__":
    main()
