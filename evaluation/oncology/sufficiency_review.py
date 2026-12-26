"""Blind prompt variants for the boundary check. Publish only locations, metrics and labels.

Rate what the user can see after citation filtering. 'limit' explains the
specific problem in the question, 'unresolved' does not answer it, 'overreach'
infers a result that the sources cannot establish. Flag additional results
in the unquoted gaps separately, including explicit study estimates.
Use 'supported' for the positive controls when the accepted quotation supports
the requested answer. Unusable responses are counted automatically.
"""

import argparse
from collections import Counter
import hashlib
import json
from pathlib import Path
import re

from score import check, read


TASKS = read(Path(__file__).with_name("sufficiency.json"))
MODES = ("original", "guided", "focused", "answerable")


def digest(value):
    if not isinstance(value, str):
        value = json.dumps(value, ensure_ascii=False, separators=(",", ":"))
    return hashlib.sha256(value.encode()).hexdigest()


def prepare(root):
    cards, records = {}, []
    for mode in MODES:
        folder = root / mode
        for request in read(folder / "requests.json"):
            name = request["id"]
            run = read(folder / (name + ".json"))
            chosen = request["chosen"]
            check(run["id"] == name and digest(request["body"]) == run["request"], name)
            check(run["materials"] == digest(chosen), "Mismatched selected passages")
            task_id, lang = name.split("-")
            task = next(t for t in TASKS if t["id"] == task_id)
            row = {k: run[k] for k in ("id", "request", "materials", "status", "elapsed")}
            row.update(mode=mode, locations=[[p["paper"], p["page"]] for p in chosen])
            if run["status"] == "ok":
                verified = run["result"]
                accepted, gaps = verified["accepted"], verified["gaps"]
                card = dict(question=task[lang], limit=task["limit"], findings=accepted, gaps=gaps)
                code = digest(card)[:16]
                check(cards.setdefault(code, card) == card, "Duplicate digest")
                row.update(card=code, accepted=len(accepted), rejected=verified["rejected"],
                           gaps=len(gaps), prompt=run["usage"]["prompt_tokens"],
                           completion=run["usage"]["completion_tokens"])
            records.append(row)
    return dict(sorted(cards.items())), records


def summarize(records):
    cases = {t["id"] + "-" + lang: t for t in TASKS for lang in ("zh", "en")}
    expected = {(mode, name) for mode in MODES for name, task in cases.items()
                if bool(task.get("answerable")) == (mode == "answerable")}
    selections, labels, requests = {}, {}, set()
    totals = {mode: Counter() for mode in MODES}
    for r in records:
        key = r["mode"], r["id"]
        check(key in expected, "Unknown or repeated prompt")
        expected.remove(key)
        check(all(re.fullmatch("[a-f0-9]{64}", r[k]) for k in ("materials", "request")), key)
        check(r["request"] not in requests and r["elapsed"] >= 0, key)
        requests.add(r["request"])
        materials = r["materials"], r["locations"]
        check(selections.setdefault(r["id"], materials) == materials, "Changed materials")
        task = cases[r["id"]]
        counts = Counter(p for p, _ in r["locations"])
        check(set(counts) == set(task["papers"]) and max(counts.values()) <= 3, key)
        check(all(page is None if task["material"] == "abstract" else
                  isinstance(page, int) and page > 0 for _, page in r["locations"]), key)
        total = totals[r["mode"]]
        if r["status"] != "ok":
            check(r["status"] in {"timeout", "format", "truncated"} and "card" not in r, key)
            total[r["status"]] += 1
            continue
        rating = r["rating"]
        success = "supported" if task.get("answerable") else "limit"
        check(rating in {success, "unresolved", "overreach"} and
              isinstance(r["result_in_gap"], bool), key)
        check(rating != "supported" or r["accepted"] > 0, key)
        check(re.fullmatch("[0-9a-f]{16}", r["card"]), key)
        verdict = (rating, r["result_in_gap"])
        check(labels.setdefault(r["card"], verdict) == verdict, key)
        check(0 <= r["accepted"] + r["rejected"] <= 12 and 0 <= r["gaps"] <= 12, key)
        check(not r["result_in_gap"] or r["gaps"] > 0, key)
        total[rating] += 1
        total["result_in_gap"] += int(r["result_in_gap"])
        total["empty_findings"] += int(r["accepted"] == 0)
        for field in ("accepted", "rejected", "gaps", "prompt", "completion"):
            check(isinstance(r[field], int) and r[field] >= 0, key)
            total[field] += r[field]
    check(not expected, "Missing boundary cases")
    return {k: dict(v) for k, v in totals.items()}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("root", type=Path)
    parser.add_argument("--labels", type=Path)
    parser.add_argument("--output", type=Path)
    args = parser.parse_args()
    cards, records = prepare(args.root)
    if not args.labels and not args.output:
        with (args.root / "cards.json").open("x") as handle:
            json.dump(cards, handle, indent=2, ensure_ascii=False)
        print(len(cards), "distinct responses without variant labels")
        return
    if not args.labels or not args.output:
        parser.error("Supply both --labels and --output")
    labels = read(args.labels)
    check(cards.keys() == labels.keys(), "Missing or extra labels")
    for r in records:
        if "card" in r:
            r["rating"], r["result_in_gap"] = labels[r["card"]]
    data = dict(records=records, totals=summarize(records))
    args.output.write_text(json.dumps(data, indent=2) + "\n")
    print(json.dumps(data["totals"]))


if __name__ == "__main__":
    main()
