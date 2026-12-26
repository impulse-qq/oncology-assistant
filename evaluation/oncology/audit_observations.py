"""Recompute the public counts without private full texts, downloads or model access."""

import argparse
import csv
import io
import re
from collections import Counter, defaultdict
from datetime import date, timedelta
from pathlib import Path
from statistics import median

from controls import CASES, ROOT
from pdf_score import counts as pdf_counts
from report_score import counts as report_counts
from score import check, read, summarize
from sufficiency_review import summarize as boundary_totals
from variant_summary import collect as recount_variants
from window_control import verify as verify_windows


def startup(data, order, packages):
    runs, summary = data["runs"], data["summary"]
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
        item = summary[version]
        expected = ("Agentero_0.21.0_amd64.deb" if version == "original" else
                    f"Oncology Assistant_{version}_amd64.deb")
        package = (item["name"], item["bytes"], item["sha256"])
        check(item["name"] == expected and item["bytes"] > 0 and
              re.fullmatch("[0-9a-f]{64}", item["sha256"]), "Invalid startup package")
        check(packages.setdefault(version, package) == package,
              "Different packages across startup series for " + version)
        subset = [r for r in runs if r["product"] == version]
        for metric in ("ms", "pss_kib", "anon_shmem_mib"):
            check(summary[version][metric] == median(r[metric] for r in subset),
                  "Startup median " + metric)
    print(len(runs), "onboarding times and memory samples checked")


def reader(previous, current):
    check(current["upgrade_from"] == previous["version"] and
          current["workspace_matched_before_recall"], "Unexpected upgrade")
    if current["version"] == "0.1.4":
        check(current["workspace_matched_after_recall"], "Workspace changed after recall")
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
        if current["version"] == "0.1.4":
            check(mark["unchanged_after_upgrade"] and
                  all(mark[k] == old["visual_mark"][k] for k in ("area", "page")),
                  "Changed region after upgrade")
        timing(mark)
    check(not expected, "Omitted review article")
    print(previous["version"], "to", current["version"],
          "checked 3 excerpts and 3 separate regions after upgrade")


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
              "recognized_keys unknown_keys bibliography starts_cannot_answer "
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
    quoted = defaultdict(set)
    direct = defaultdict(set)
    questions = {c["id"]: c for c in CASES}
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
            counts[key][label] += 1
            counts[key]["located"] += int(label != "unlocated")
            counts[key]["direct_response"] += int(label == "direct" and response == "yes")
            check(ref["index"] <= entries[key]["findings"], str(instance))
            flag = entries[key]["quote_checks"].split()[ref["index"] - 1]
            check((flag == "unlocated") == (label == "unlocated"), "Location status")
            if flag != "unlocated":
                check(ref["source"] in entries[key]["ranked_ids"].split(), "Unlisted source")
            if flag == "gold":
                # Each comparison has one target per paper, even for multi-paragraph chunks.
                hit = set(questions[key[1]]["targets"]).intersection(ref["source"].split("+"))
                check(len(hit) == 1, "Ambiguous target attribution " + str(instance))
                quoted[key].update(hit)
                if label == "direct" and response == "yes":
                    direct[key].update(hit)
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
        check(len(quoted[key]) == row["gold_quoted"], "Wrong distinct target count " + str(key))
        summary = coverage[row["engine"] + "/" + row["lang"]]
        if row["kind"] == "insufficient":
            summary["missing"] += 1
            summary["no_visible_assertion"] += int(row["status"] != "truncated"
                                                   and not (actual["located"] or actual["assertion"]))
        else:
            summary["answerable"] += 1
            summary["all_targets_supported"] += int(len(direct[key]) == row["expected"])
            summary["any_direct_response"] += int(actual["direct_response"] > 0)
            summary["all_direct_responses"] += int(actual["raw"] > 0 and
                                                   actual["raw"] == actual["direct_response"]
                                                   and not actual["assertion"])
    check(read(base / "review.json") == dict(totals), "Review totals disagree")
    print(len(unique), "distinct blinded reviews")
    for group, stats in sorted(coverage.items()):
        check(stats["answerable"] == 9 and stats["missing"] == 3, group)
        print(group, dict(stats))
    return question_table(entries, questions, counts, direct)


def question_table(entries, questions, counts, direct):
    """Localize the public measures for spreadsheet review. Exclude all generated prose."""
    out = io.StringIO()
    writer = csv.writer(out, lineterminator="\n")
    writer.writerow(["题号", "语言", "题型", "问题", "检索", "回答状态", "目标段数", "前十找回目标段",
                     "引用目标段", "有直接支持且回应问题的目标段", "返回陈述", "定位引文", "原句支持",
                     "需上下文支持", "部分支持", "不支持", "未定位", "原句支持且回应", "缺口条目",
                     "缺口内实质断言", "检索毫秒", "回答毫秒", "总毫秒", "总词元"])
    kinds = {"single": "单篇", "comparison": "跨篇", "counter": "反例", "insufficient": "证据不足"}
    engines = {"desktop": "工作台", "sag0": "SAG2 零轮", "sag1": "SAG2 一轮", "paperqa": "PaperQA"}
    labels = {"no-candidates": "无候选", "abstained": "未返回陈述", "truncated": "截断",
              "answered": "有可定位引文"}
    for key, record in entries.items():
        engine, code, lang = key
        tally = counts[key]
        status = labels[record["status"]]
        if record["status"] == "answered" and not record["exact"]:
            status = "引文均未定位"
        question = questions[code][lang]
        check(question.lstrip()[:1] not in "=+-@", "Unsafe spreadsheet prefix")
        writer.writerow([code, {"zh": "中文", "en": "英文"}[lang], kinds[record["kind"]], question,
                         engines[engine], status, record["expected"], record["matched"],
                         record["gold_quoted"], len(direct[key]), record["findings"], record["exact"],
                         tally["direct"], tally["context"], tally["partial"], tally["unsupported"],
                         tally["unlocated"], tally["direct_response"], tally["gaps"], tally["assertion"],
                         record["retrieval_ms"], record["answer_ms"], record["retrieval_ms"] + record["answer_ms"],
                         sum(record[k] for k in ("retr_in", "retr_out", "ans_in", "ans_out"))])
    return out.getvalue()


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
        check(item["starts_cannot_answer"] in (0, 1), "Invalid native answer prefix")
        check(item["status"] != "truncated" or not item["starts_cannot_answer"], str(key))
        check(0 <= item["bibliography"] <= item["recognized_keys"], "Invalid reference count")
        check(item["retrieval_ms"] == expected[key]["retrieval_ms"], "Changed native retrieval timing")
        check(item["status"] != "truncated" or not displayed, "Truncated references")
        check(bool(item["bibliography"]) == bool(displayed), "No bibliography entries")
    check(len(expected) == 24 and not remaining, "Missing native comparison")
    print(len(expected), "native PaperQA reference lists checked")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("observations", nargs="?", type=Path, default=ROOT / "observations")
    parser.add_argument("--desktop-only", action="store_true")
    parser.add_argument("--write-questions", action="store_true", help="Rebuild questions.csv after validation")
    args = parser.parse_args()
    if args.write_questions and args.desktop_only:
        parser.error("--write-questions requires complete results")
    base = args.observations
    packages = {}
    for path, versions in (("startup.json", ["original", "0.1.2", "0.1.3"]),
                           ("startup-013-repeat.json", ["original", "0.1.2", "0.1.3"]),
                           ("startup-014.json", ["original", "0.1.3", "0.1.4"])):
        if not args.desktop_only or (base / path).exists():
            startup(read(base / path), versions, packages)
    for src, dest, version in (("reader.json", "reader-013.json", "0.1.3"),
                               ("reader-013.json", "reader-014.json", "0.1.4")):
        if not args.desktop_only or (base / dest).exists():
            current = read(base / dest)
            check(current["version"] == version, "Unexpected review series")
            reader(read(base / src), current)
    snapshot = read(base / "discovery.json")
    discovery(snapshot)
    for mode in ("report", "report-sources"):
        path = base / (mode + ".json")
        if not args.desktop_only or path.exists():
            report = read(path)
            check(report["mode"] == mode and report_counts(snapshot, report) == report["summary"],
                  "LDR report disagrees with lookup trail")
            print("LDR", mode, "search and source overlaps reproduced")
    if not args.desktop_only or (base / "desktop-pdf.json").exists():
        pdf = read(base / "desktop-pdf.json")
        check(pdf["app"] == "0.1.3" and set(pdf) == {"app", "rows", "summary"}
              and pdf_counts(pdf["rows"]) == pdf["summary"], "Desktop PDF counts differ")
        print(len(pdf["rows"]), "desktop PDF attempts checked")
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
        table = ratings(base, answers)
        native(base, answers)
    rerank(entries)
    summary = summarize(entries)
    stored = read(base / "metrics.json")
    check(all(stored.get(k) == v for k, v in summary.items()), "Metric disagreement")
    check(args.desktop_only or stored.keys() == summary.keys(), "Unexpected metric")
    if not args.desktop_only:
        path = base / "questions.csv"
        if args.write_questions:
            path.write_text(table, encoding="utf-8-sig")
        else:
            check(path.read_text(encoding="utf-8-sig") == table, "Question table differs from reviewed results")
    print(len(entries), "retrieval records and", len(summary), "summaries reproduced")


if __name__ == "__main__":
    main()
