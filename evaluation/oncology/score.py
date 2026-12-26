"""Audit stored retrieval/answer runs, without a model or any network access.

Only identifiers, counts, costs and validation flags go in public output.
Neither passages nor generated interpretations are redistributed.
"""
import argparse
import csv
import json
from collections import defaultdict
from pathlib import Path
from statistics import median

from answer import ENGINES, norm
from controls import CASES, ROOT, queries
from prepare import validate


def read(path):
    return json.loads(path.read_text())


def check(condition, message):
    if not condition:
        raise ValueError(message)


def corpus_index(directory, split):
    holdout = split == "holdout"
    manifest = read((ROOT / "holdout" if holdout else ROOT) / "corpus.json")
    docs = validate(read(directory / ("test.json" if holdout else "dev.json")), manifest)
    return {doc["id"] + ":" + str(i): p["text"] for doc in docs
            for i, p in enumerate(doc["sections"], 1)}


def match_chunk(passage, paragraphs):
    """Keep multiparagraph chunks as one hit. Credit only meaningful overlap."""
    if "paragraph" in passage:
        key = passage["paragraph"]
        check(norm(passage["text"]) in norm(paragraphs[key]), "Unmapped excerpt in " + key)
        return [key]
    prefix = passage["article"] + ":"
    sections = [(key, text) for key, text in paragraphs.items() if key.startswith(prefix)]
    full = "\n".join(text for _, text in sections)
    part = passage["text"]
    start = full.find(part)
    check(start >= 0 and start == full.rfind(part), "Ambiguous PaperQA excerpt in " + prefix)
    keys, left = [], 0
    for key, text in sections:
        right = left + len(text)
        if min(start + len(part), right) - max(start, left) >= 80:
            keys.append(key)
        left = right + 1
    check(keys and keys == passage["paragraphs"], "PaperQA mapping changed in " + prefix)
    return keys


def retrieval_row(engine, case, lang, data, paragraphs):
    check((case["id"], lang) == (data["id"], data["language"]), "Case mismatch")
    check(len(data["passages"]) <= 10, "Unexpected top-k")
    sources = [match_chunk(p, paragraphs) for p in data["passages"]]
    targets = case["targets"]
    check(set(targets).issubset(paragraphs), "Gold paragraph absent from snapshot")
    found = [p for p in targets if any(p in hit for hit in sources)]
    usage = data.get("usage", {})
    return dict(engine=engine, id=case["id"], lang=lang, kind=case["kind"],
                matched=len(found), expected=len(targets), candidates=len(sources),
                hit_ids=" ".join(found), ranked_ids=" ".join("+".join(ids) for ids in sources),
                retrieval_ms=data["elapsed"], retr_in=usage.get("input_tokens", 0),
                retr_out=usage.get("output_tokens", 0))


def desktop_rows(path, engine, cases, paragraphs):
    rows = read(path)
    by_key = {(r["id"], r["language"], r["expand"]): r for r in rows}
    check(len(rows) == len(by_key) == len(cases) * 4, "Missing or duplicated retrieval run")
    for case in cases:
        for lang in ("zh", "en"):
            for expand in (False, True):
                data = by_key[case["id"], lang, expand]
                label = engine + ("+expand" if expand else "")
                row = retrieval_row(label, case, lang, data, paragraphs)
                check(row["hit_ids"].split() == data["found"], "Inconsistent recall in " + label)
                yield row


def evaluate_answer(row, case, retrieval, answer, paragraphs):
    check((answer["engine"], answer["id"], answer["language"]) ==
          (row["engine"], row["id"], row["lang"]), "Answer key mismatch")
    findings = answer["answer"]["findings"]
    check(answer["status"] in {"answered", "abstained", "no-candidates", "truncated"},
          "Unknown answer status")
    check((answer["status"] == "answered") == bool(findings), "Inconsistent answer status")
    check((answer["status"] == "no-candidates") == (not retrieval["passages"]),
          "Inconsistent empty candidate status")
    checks = answer["checks"]
    check(len(checks) == len(findings), "Missing checks")
    excerpts = {f"E{i}": p for i, p in enumerate(retrieval["passages"], 1)}
    valid, targets, flags = 0, set(), []
    for i, f in enumerate(findings):
        q = norm(f["quote"])
        p = excerpts.get(f["source"])
        ok = bool(p and 0 < len(f["claim"].strip()) <= 2000 and 8 <= len(q) <= 400
                  and q in norm(p["text"]))
        check(ok == checks[i]["located"], "Quote verification mismatch")
        if not ok:
            flags.append("unlocated")
            continue
        valid += 1
        gold = {k for k in match_chunk(p, paragraphs) if k in case["targets"] and q in norm(paragraphs[k])}
        targets.update(gold)
        flags.append("gold" if gold else "other")
    usage = answer["usage"]
    row.update(status=answer["status"], findings=len(findings), gaps=len(answer["answer"]["gaps"]),
               exact=valid,
               gold_quoted=len(targets), quote_checks=" ".join(flags), answer_ms=answer["elapsed"],
               ans_in=usage["prompt_tokens"], ans_out=usage["completion_tokens"],
               request_hash=answer["request_sha256"])


def controlled_rows(directory, paragraphs):
    root = directory / "results"
    desktop = {(r["id"], r["language"]): r for r in read(directory / "development-guarded.json")
               if not r["expand"]}
    for case, lang, _ in queries():
        baseline = None
        for engine in ENGINES:
            name = f"{engine}-{case['id']}-{lang}.json"
            data = desktop[case["id"], lang] if engine == "desktop" else read(root / name)
            if engine == "sag0":
                baseline = data["bm25"]
            if engine == "sag1":
                check(baseline == data["bm25"], "First-hop BM25 candidates changed between arms")
            row = retrieval_row(engine, case, lang, data, paragraphs)
            if engine.startswith("sag"):
                via_hop = [p["paragraph"] for p in data["passages"] if p["hop"]]
                row.update(bm25_hit=len(set(baseline).intersection(case["targets"])),
                           bm25_ids=" ".join(baseline), expanded=len(via_hop),
                           expanded_ids=" ".join(via_hop))
            evaluate_answer(row, case, data, read(root / "answers" / name), paragraphs)
            yield row


def count_pair(items, key, denominator):
    return [sum(r[key] for r in items), sum(r[denominator] for r in items)]


def native_rows(directory, paragraphs):
    """Evaluate reference rendering, never equate a bibliography with support."""
    root = directory / "results"
    for case, lang, _ in queries():
        name = f"paperqa-{case['id']}-{lang}.json"
        retrieval = read(root / name)
        result = read(root / "native" / name)
        check((result["id"], result["language"], result["engine"]) == (case["id"], lang, "native"),
              "Native result mismatch")
        passages = {p["name"]: p for p in retrieval["passages"]}
        check(len(passages) == len(retrieval["passages"]), "Repeated PaperQA chunk name")
        keys, bib, unknown, ids = [], [], 0, set()
        if result["status"] != "truncated":
            report = read(root / "native-formatted" / name)
            check((report["id"], report["language"]) == (case["id"], lang),
                  "Native replay mismatch")
            keys, bib, unknown = report["recognized"], report["bibliography"], report["unknown_keys"]
            check(set(bib) <= set(keys) <= set(passages), "Reference not in PaperQA contexts")
            for k in bib:
                ids.update(match_chunk(passages[k], paragraphs))
        matched = [k for k in case["targets"] if k in ids]
        yield dict(id=case["id"], lang=lang, kind=case["kind"], status=result["status"],
                   starts_cannot_answer=int((result["answer"] or "").lstrip().startswith("I cannot answer.")),
                   recognized_keys=len(keys), unknown_keys=unknown, bibliography=len(bib),
                   rendered_ids=" ".join(sorted(ids)), matched=len(matched),
                   expected=len(case["targets"]), target_ids=" ".join(matched),
                   retrieval_ms=retrieval["elapsed"], answer_ms=result["elapsed"],
                   ans_in=result["usage"]["prompt_tokens"], ans_out=result["usage"]["completion_tokens"])


def summarize(rows):
    groups = defaultdict(list)
    for row in rows:
        groups[row["engine"] + "/" + row["lang"]].append(row)
    result = {}
    for label, items in groups.items():
        check(len(items) == 12, "Incomplete experiment " + label)
        gaps = [r for r in items if r["kind"] == "insufficient"]
        positives = [r for r in items if r["kind"] != "insufficient"]
        metrics = {kind: count_pair([r for r in items if r["kind"] == kind], "matched", "expected")
                   for kind in ("single", "comparison", "counter")}
        metrics.update(recall=count_pair(items, "matched", "expected"),
                       empty_gap_queries=[sum(r["candidates"] == 0 for r in gaps), len(gaps)],
                       median_retrieval_ms=median(r["retrieval_ms"] for r in items))
        if "bm25_hit" in items[0]:
            metrics["bm25_recall"] = count_pair(items, "bm25_hit", "expected")
            metrics["expanded_hits"] = sum(r["expanded"] for r in items)
        if "status" in items[0]:
            metrics.update(
                exact_quotes=count_pair(items, "exact", "findings"),
                target_paragraphs_quoted=count_pair(items, "gold_quoted", "expected"),
                truncated=sum(r["status"] == "truncated" for r in items),
                raw_abstentions_on_gaps=[sum(r["status"] in {"no-candidates", "abstained"}
                                             for r in gaps), len(gaps)],
                filtered_abstentions_on_gaps=[sum(r["status"] != "truncated" and r["exact"] == 0
                                                  for r in gaps), len(gaps)],
                answerable_with_quote=[sum(r["exact"] > 0 for r in positives), len(positives)],
                median_total_ms=median(r["retrieval_ms"] + r["answer_ms"] for r in items),
                total_tokens=sum(r["retr_in"] + r["retr_out"] + r["ans_in"] + r["ans_out"] for r in items))
        result[label] = metrics
    return result


def output_rows(dest, rows):
    with dest.open("w", newline="") as output:
        writer = csv.DictWriter(output, fieldnames=list(dict.fromkeys(k for row in rows for k in row)),
                                lineterminator="\n")
        writer.writeheader()
        writer.writerows(rows)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--desktop-only", action="store_true")
    parser.add_argument("--native", action="store_true", help="Check the separate PaperQA replay")
    args = parser.parse_args()
    directory, out = args.directory, args.output
    out.mkdir(parents=True, exist_ok=True)
    dev, test = (corpus_index(directory, split) for split in ("development", "holdout"))
    check(not set(dev).intersection(test), "Holdout overlaps development data")
    other = read(ROOT / "holdout/cases.json")
    rows = []
    for filename, engine, cases, data in [
        ("baseline", "early", CASES, dev),
        ("current", "tuned", CASES, dev),
        ("development-guarded", "development", CASES, dev),
        ("holdout", "holdout-initial", other, test),
        ("holdout-guarded", "holdout-after-fix", other, test),
    ]:
        path = directory / (filename + ".json")
        if path.exists() or filename.endswith("-guarded"):
            rows.extend(desktop_rows(path, engine, cases, data))
    output_rows(out / "retrieval.csv", rows)
    if not args.desktop_only:
        controlled = list(controlled_rows(directory, dev))
        check(len(controlled) == 96, "Expected 96 answer runs")
        output_rows(out / "answers.csv", controlled)
        rows.extend(controlled)
    if args.native:
        native = list(native_rows(directory, dev))
        check(len(native) == 24, "Expected 24 native PaperQA runs")
        output_rows(out / "paperqa-native.csv", native)
    stats = summarize(rows)
    (out / "metrics.json").write_text(json.dumps(stats, indent=2) + "\n")
    print(len(rows), "validated runs,", len(stats), "groups")


if __name__ == "__main__":
    main()
