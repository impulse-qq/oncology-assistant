"""Validate fixed-hash ratings of exact-span trials. Exclude all raw text."""
import argparse
from collections import Counter, defaultdict
import csv
import json
from pathlib import Path
from statistics import median
from anchors import PAPERS, TRIALS


def score(checked, table):
    with table.open() as f:
        rows = list(csv.DictReader(f))
    fields = ("trial", "task", "lang", "i", "paper", "page", "ms", "key", "request", "state")
    expected = [{k: str(r[k]) for k in fields} for r in json.loads(checked.read_text())]
    if len(rows) != 96 or expected != [{k: r[k] for k in fields} for r in rows]:
        raise ValueError("Changed inputs, answers or ratings. Check this run independently.")
    for trial in TRIALS:
        current = [r for r in rows if r["trial"] == trial]
        full = defaultdict(set)
        bad = set()
        tasks = set()
        answers = [r for r in current if r["state"] == "text"]
        for r in current:
            key = (r["task"], r["lang"])
            tasks.add(key)
            if r["state"] != "empty" and r["relevant"] != "1":
                bad.add(key)
            if r["state"] != "text":
                if any(r[k] for k in ("support", "relevant", "covers", "issue")):
                    raise ValueError(r)
                continue
            if trial == "span":
                if r["support"] not in {"direct", "context", "partial", "unsupported"}:
                    raise ValueError(r)
                if r["support"] != "direct":
                    bad.add(key)
            elif r["support"]:
                raise ValueError("Literal selections have no interpretation score")
            if r["relevant"] not in "01" or r["covers"] not in "01" or not r["relevant"] or not r["covers"]:
                raise ValueError(r)
            if r["covers"] == "1":
                if r["relevant"] != "1" or (trial == "span" and r["support"] != "direct"):
                    raise ValueError(r)
                full[key].add(r["paper"])
        success = {k for k in tasks if full[k] == set(PAPERS[k[0]]["papers"])}
        times = {r["request"]: int(r["ms"]) for r in current}
        print(trial, dict(Counter(r["state"] for r in current)),
              "median ms", median(times.values()), "total ms", sum(times.values()))
        print("  relevant", sum(r["relevant"] == "1" for r in answers), "of", len(answers))
        if trial == "span":
            print("  support", dict(Counter(r["support"] for r in answers)),
                  "direct + relevant", sum(r["support"] == "direct" and r["relevant"] == "1" for r in answers))
        print("  covered", len(success), "of", len(tasks), "cross",
              sum(len(PAPERS[k[0]]["papers"]) == 2 for k in success), "all clean", len(success - bad))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("checked", type=Path)
    parser.add_argument("ratings", type=Path)
    args = parser.parse_args()
    score(args.checked, args.ratings)
