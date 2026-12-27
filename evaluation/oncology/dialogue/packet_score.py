"""Check the preregistered directions and aggregate separately reviewed short readings.

No full text in the output. Judgements are accepted only for the exact
question, source, excerpt and response recorded by the reviewer.
"""
import argparse
from collections import Counter, defaultdict
import csv
from hashlib import sha256
import json
from pathlib import Path
from statistics import median

from stance import CASES, CURRENT, LATER

ROOT = Path(__file__).parent
PAPERS = json.loads((ROOT.parent / "holdout/pdf.json").read_text())["plan"]
LATER_CASES = {c["id"]: LATER.get(c["id"], c["relation"]) for c in CASES}


def signature(row, item):
    value = [row['id'], row['sha256'], item]
    return sha256(json.dumps(value, sort_keys=True, ensure_ascii=False).encode()).hexdigest()[:24]


def save(dest, rows):
    with dest.open("w", newline="") as f:
        writer = csv.DictWriter(f, fieldnames=list(rows[0].keys()), lineterminator="\n")
        writer.writeheader()
        writer.writerows(rows)


def score(files, ratings, out):
    catalog = {}
    if ratings:
        with ratings.open() as f:
            for r in csv.DictReader(f):
                if catalog.setdefault(r["key"], r) != r:
                    raise ValueError("Conflicting ratings")
    slots, calls = [], []
    for run, filename in files:
        for row in json.loads(Path(filename).read_text()):
            key = row["id"]
            parts = key.split("-")
            task = parts[0]
            k = task.startswith("K")
            if k and run != "main":
                continue  # K requests are identical and reused
            group = parts[1] if k else run
            lang = parts[2] if k else parts[1]
            calls.append(dict(group=group, id=key, status=row["status"], valid=int(row["valid"]),
                              elapsedMs=row["ms"], tokensIn=row["prompt"], tokensOut=row["output"],
                              rejected=row.get("rejected", ""), request=row["sha256"]))
            for i, item in enumerate(row["items"], 1):
                answer = item.get("suggestion")
                direction = answer["relation"] if answer else ""
                expected = ""
                if k:
                    expected = dict(P1=CURRENT.get(task, "insufficient"),
                                    P2=LATER_CASES[task], P3="insufficient")[item["paper"]]
                token = signature(row, item)
                label = catalog.get(token, {})
                content = "invalid" if not answer else "empty" if not answer["reason"] else "text"
                if run == "first" and direction == "insufficient":
                    content = "gap"
                if ratings and content == "text" and not label:
                    raise ValueError("Unrated text or reply changed " + key)
                slots.append(dict(group=group, task=task, language=lang,
                                  position=int(parts[2]) if group == "solo" else i,
                                  paper=item["paper"], page=item["page"], simulated=int(row.get("simulated", False)),
                                  state=content, direction=direction, expected=expected,
                                  correct=int(direction == expected) if k else "",
                                  support=label.get("support", ""), relevant=label.get("relevant", ""),
                                  covers=label.get("covers", ""), key=token))
    out.mkdir(parents=True, exist_ok=True)
    save(out / "calls.csv", calls)
    save(out / "answers.csv", slots)
    if catalog and set(catalog) != {r["key"] for r in slots if r["state"] == "text"}:
        raise ValueError("Missing, additional or inconsistent assessments")
    for group in dict.fromkeys(r["group"] for r in slots):
        rows = [r for r in slots if r["group"] == group]
        times = [r["elapsedMs"] for r in calls if r["group"] == group]
        complete = defaultdict(set)
        clean = set()
        all_teams = set()
        for r in rows:
            team = (r["task"], r["language"])
            all_teams.add(team)
            if r["covers"] == "1":
                if r["support"] != "direct" or r["relevant"] != "1":
                    raise ValueError("Bad coverage")
                complete[team].add(r["paper"])
            if r["state"] != "empty" and (r["support"] != "direct" or r["relevant"] != "1"):
                clean.add(team)
        print(group, len(times), "requests", median(times), "ms median", sum(times), "ms total",
              dict(Counter(r["state"] for r in rows)), dict(Counter(r["support"] for r in rows)))
        if group in ("single", "mixed"):
            success = [r for r in rows if r["correct"]]
            print("  direction", len(success), len(rows), "direct + right",
                  sum(r["support"] == "direct" for r in success),
                  "all right", len(all_teams - {(r["task"], r["language"]) for r in rows if not r["correct"]}))
        else:
            teams = {t for t, material in complete.items() if material == set(PAPERS[t[0]]["papers"])}
            print("  direct + relevant", sum(r["support"] == "direct" and r["relevant"] == "1" for r in rows),
                  "coverage", len(teams), "of", len(all_teams), "cross",
                  len([t for t in teams if len(PAPERS[t[0]]["papers"]) > 1]),
                  "all clean", len(teams - clean))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ("first", "open", "main", "solo"):
        parser.add_argument(name, type=Path)
    parser.add_argument("destination", type=Path)
    parser.add_argument("--ratings", type=Path)
    args = parser.parse_args()
    score([(key, getattr(args, key)) for key in ("first", "open", "main", "solo")],
          args.ratings, args.destination)
