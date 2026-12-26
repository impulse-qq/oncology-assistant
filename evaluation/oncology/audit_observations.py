"""Recompute the public counts without private full texts, downloads or model access."""

import argparse
import csv
from collections import Counter, defaultdict
from datetime import date, timedelta
from pathlib import Path
from statistics import median

from controls import CASES, ROOT
from score import check, read, summarize
from sufficiency_review import summarize as boundary_totals
from variant_summary import collect as recount_variants
from window_control import verify as verify_windows


def startup(data):
    runs, summary = data["runs"], data["summary"]
    order = ["original", "0.1.2", "0.1.3"]
    check(set(summary) == set(order), "Unexpected package")
    check([(r["product"], r["round"]) for r in runs] ==
          [(v, i + 1) for i in range(3) for v in order[i:] + order[:i]], "Startup order")
    for r in runs:
        check(0 <= r["previous_ms"] < r["ms"] < r["confirmed_ms"], "Startup timing")
        check(r["ink"] > 2300 and r["background"] > 100000, "Welcome screen")
        check(r["anon_shmem_mib"] == round((r["anon_delta"] + r["shmem_delta"]) / 2**20, 1),
              "Anonymous and shared memory")
        check(data["pss_complete"] and r["pss_kib"] > 0 and not r["unreadable"],
              "Incomplete process sample")
    for version in order:
        subset = [r for r in runs if r["product"] == version]
        for metric in ("ms", "pss_kib", "anon_shmem_mib"):
            check(summary[version][metric] == median(r[metric] for r in subset),
                  "Startup median " + metric)
    print(len(runs), "onboarding times and memory samples checked")


def reader(previous, current):
    check(current["upgrade_from"] == previous["version"] and
          current["workspace_matched_before_recall"], "Unexpected upgrade")
    check(previous["review_date"] == current["review_date"], "Review dates")
    expected = {r["article"]: r for r in previous["articles"]}
    check(len(expected) == len(previous["articles"]) == len(current["articles"]) == 3,
          "Expected three review articles")

    def timing(event):
        check(0 <= event["last_miss_ms"] < event["first_hit_ms"] < event["confirmed_ms"],
              "Invalid timing window")

    for entry in current["articles"]:
        old = expected.pop(entry["article"])
        for key in ("sha256", "page", "quote_characters", "pmid", "saved", "review_due"):
            check(old[key] == entry[key], "Changed source " + key)
        for row in (old, entry):
            check(row["review_due"] == current["review_date"] and
                  date.fromisoformat(row["review_due"]) - date.fromisoformat(row["saved"]) ==
                  timedelta(days=7), "Review interval")
            check(row["note_present"] and row["pulse_in_expected_passage"] and
                  row["clipboard_copies"] == 0 and row["clicks_after_opening_card"] == 1,
                  "Review steps")
            timing(row)
        mark = entry["visual_mark"]
        check(mark["comment_present"] and mark["page"] > 0 and
              mark["unchanged_after_restart"], "Visual annotation record")
        timing(mark)
    check(not expected, "Omitted review article")
    print("6 scheduled excerpt checks and 3 separate region checks verified")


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
              "recognized_keys unknown_keys bibliography "
              "findings gaps exact gold_quoted answer_ms ans_in ans_out index".split())


def rerank(entries):
    cases = {c["id"]: c for c in CASES + read(ROOT / "holdout/cases.json")}
    manifests = [read(ROOT / src / "corpus.json") for src in ("", "holdout")]
    valid = [{f"{p['id']}:{n}" for p in group for n in range(1, p["paragraphs"] + 1)}
             for group in manifests]
    check(valid[0].isdisjoint(valid[1]), "Overlapping articles")
    seen = set()
    seeds = {}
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
        if entry["engine"] in {"sag0", "sag1"}:
            baseline = entry.get("bm25_ids", "").split()
            extra = entry.get("expanded_ids", "").split()
            check(len(baseline) <= 10 and set(baseline) <= valid[0], str(key))
            check(seeds.setdefault(key[1:], baseline) == baseline, "Different first-hop lists")
            check(entry["bm25_hit"] == len(set(expected).intersection(baseline)), str(key))
            check(set(extra) <= ids and entry["expanded"] == len(extra), str(key))
            check(entry["engine"] != "sag0" or not extra, "Unplanned expansion")
        if "status" in entry:
            flags = entry.get("quote_checks", "").split()
            state = entry["status"]
            check(state in {"answered", "abstained", "no-candidates", "truncated"}, str(key))
            check((state == "answered") == bool(entry["findings"]), str(key))
            check((state == "no-candidates") == (entry["candidates"] == 0), str(key))
            check(0 <= entry["gaps"] <= 2 and 0 <= entry["findings"] <= 3, str(key))
            if state in {"truncated", "no-candidates"}:
                check(not entry["gaps"], str(key))
            check(set(flags) <= {"gold", "other", "unlocated"}, str(key))
            check(len(flags) == entry["findings"] and flags.count("unlocated") ==
                  entry["findings"] - entry["exact"], str(key))
            check(0 <= entry["gold_quoted"] <= min(len(hits), flags.count("gold")), str(key))


def ratings(base, answers):
    counts = defaultdict(Counter)
    totals = defaultdict(Counter)
    unique = {}
    reviewed = set()
    entries = {(r["engine"], r["id"], r["lang"]): r for r in answers}
    for ref in rows(base / "review.csv"):
        key = (ref["engine"], ref["id"], ref["lang"])
        check(key in entries, "Unknown case in review")
        instance = (*key, ref["kind"], ref["index"])
        check(instance not in reviewed and ref["index"] >= 1, str(instance))
        reviewed.add(instance)
        label, response = ref["label"], ref.get("responsive")
        check(("card" in ref) == (label != "unlocated"), "Missing or spurious review card")
        if "card" in ref:
            rating = (label, response)
            check(unique.setdefault(ref["card"], rating) == rating, "Conflicting card labels")
        if ref["kind"] == "finding":
            check(label in {"direct", "context", "partial", "unsupported", "unlocated"},
                  "Unknown rating")
            check((response is None) if label == "unlocated" else response in {"yes", "no"},
                  "Missing response label")
            counts[key]["raw"] += 1
            counts[key]["located"] += int(label != "unlocated")
            counts[key]["direct_response"] += int(label == "direct" and response == "yes")
            check(ref["index"] <= entries[key]["findings"], str(instance))
            flag = entries[key]["quote_checks"].split()[ref["index"] - 1]
            check((flag == "unlocated") == (label == "unlocated"), "Location status")
            if flag != "unlocated":
                check(ref["source"] in entries[key]["ranked_ids"].split(), "Unlisted source")
        else:
            check(ref["kind"] == "gap" and label in {"gap", "assertion"}, "Unknown gap")
            check(response is None, "Unexpected response label")
            check(ref["index"] <= entries[key]["gaps"], str(instance))
            counts[key]["gaps"] += 1
            counts[key]["assertion"] += int(label == "assertion")
        for group in (ref["engine"], ref["engine"] + "/" + ref["lang"]):
            total = totals[group]
            total[label] += 1
            if ref["kind"] == "finding":
                total["raw"] += 1
                total["located"] += int(label != "unlocated")
                total["responsive"] += int(response == "yes")
                total["direct_responsive"] += int(label == "direct" and response == "yes")
    coverage = defaultdict(Counter)
    for key, row in entries.items():
        actual = counts[key]
        check((actual["raw"], actual["located"]) == (row["findings"], row["exact"]), str(key))
        check(actual["gaps"] == row["gaps"], "Unreviewed gap " + str(key))
        summary = coverage[row["engine"] + "/" + row["lang"]]
        if row["kind"] == "insufficient":
            summary["missing"] += 1
            summary["no_visible_assertion"] += int(row["status"] != "truncated"
                                                   and not (actual["located"] or actual["assertion"]))
        else:
            summary["answerable"] += 1
            summary["any_direct_response"] += int(actual["direct_response"] > 0)
            summary["all_direct_responses"] += int(actual["raw"] > 0 and
                                                   actual["raw"] == actual["direct_response"]
                                                   and not actual["assertion"])
    check(read(base / "review.json") == dict(totals), "Review totals disagree")
    print(len(unique), "distinct blinded reviews")
    for group, counts in sorted(coverage.items()):
        check(counts["answerable"] == 9 and counts["missing"] == 3, group)
        print(group, dict(counts))


def native(base, answers):
    expected = {(row["id"], row["lang"]): row for row in answers if row["engine"] == "paperqa"}
    cases = {case["id"]: case for case in CASES}
    remaining = set(expected)
    for item in rows(base / "paperqa-native.csv"):
        key = item["id"], item["lang"]
        check(key in remaining, "Repeated or unknown native run")
        remaining.remove(key)
        candidates = set(expected[key].get("ranked_ids", "").replace("+", " ").split())
        displayed = set(item.get("rendered_ids", "").split())
        check(displayed <= candidates, str(key))
        case = cases[key[0]]
        hits = [p for p in case["targets"] if p in displayed]
        check(hits == item.get("target_ids", "").split() and len(hits) == item["matched"], str(key))
        check(item["kind"] == case["kind"] and item["expected"] == len(case["targets"]), str(key))
        check(item["status"] in {"native", "truncated"}, str(key))
        check(item["status"] != "truncated" or not displayed, "Truncated references")
        check(bool(item["bibliography"]) == bool(displayed), "No bibliography entries")
    check(len(expected) == 24 and not remaining, "Missing native comparison")
    print(len(expected), "native PaperQA reference lists checked")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("observations", nargs="?", type=Path, default=ROOT / "observations")
    parser.add_argument("--desktop-only", action="store_true")
    args = parser.parse_args()
    base = args.observations
    if not args.desktop_only or (base / "startup.json").exists():
        startup(read(base / "startup.json"))
    if not args.desktop_only or (base / "reader-013.json").exists():
        reader(read(base / "reader.json"), read(base / "reader-013.json"))
    snapshot = read(base / "discovery.json")
    discovery(snapshot)
    verify_windows(snapshot, read(base / "windows.json"))
    feed = read(base / "rss.json")
    standard = snapshot["runs"]["reference"]["ids"]
    check(set(feed) == {"rss10", "rss100"}, "Missing RSS replay")
    for limit in (10, 100):
        item = feed[f"rss{limit}"]
        check(item["ids"] == standard[:limit], "Recorded RSS order differs from ESearch")
        check(item["unique_keys"] == item["body_available"] == len(item["ids"]),
              "RSS identifiers or items missing")
    print("Both RSS samples match the reference prefixes")
    upstream = read(base / "upstream.json")
    check(upstream["query"] == snapshot["query"], "Agentero reference query")
    check(upstream["exact_title_control"]["pmid"] in snapshot["runs"]["reference"]["ids"],
          "Unknown title control")
    entries = list(rows(base / "retrieval.csv"))
    if not args.desktop_only or (base / "variants.csv").exists():
        check(recount_variants(base) == (base / "variants.csv").read_text(),
              "Variant rankings and summary disagree")
    if not args.desktop_only:
        boundary = read(base / "sufficiency.json")
        check(boundary_totals(boundary["records"]) == boundary["totals"], "Boundary totals")
        answers = list(rows(base / "answers.csv"))
        check(len(answers) == 96, "Missing controlled comparisons")
        entries.extend(answers)
        ratings(base, answers)
        native(base, answers)
    rerank(entries)
    summary = summarize(entries)
    stored = read(base / "metrics.json")
    check(all(stored.get(k) == v for k, v in summary.items()), "Metric disagreement")
    check(args.desktop_only or stored.keys() == summary.keys(), "Unexpected metric")
    print(len(entries), "retrieval records and", len(summary), "summaries reproduced")


if __name__ == "__main__":
    main()
