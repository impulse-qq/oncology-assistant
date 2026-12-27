"""Score preselected evidence per excerpt and per request. No clinical labels."""
import argparse
from collections import Counter
import csv
import hashlib
import json
from pathlib import Path

from score import norm, parse, to_csv
from stance import CASES, RELATIONS, SHAPES, jobs, materials


def digest(text):
    return hashlib.sha256(text.encode()).hexdigest()


def evaluate(directory):
    results, review, counts = [], {}, Counter()
    for name, request in jobs():
        case_id, size, lang, shape = name.split("-")
        row = json.loads((directory / f"{name}.json").read_text())
        if row["id"] != name or row["sha256"] != digest(json.dumps(request, ensure_ascii=False)):
            raise ValueError("Changed request: " + name)
        case = next(item for item in CASES if item["id"] == case_id)
        cards, expected = materials(case, size)
        items = parse(row).get("items")
        items = items if isinstance(items, list) and len(items) <= 12 else []
        items = [item for item in items if isinstance(item, dict)]
        for card in cards:
            source = card["id"]
            matches = [item for item in items if item.get("source") == source]
            entry = matches[0] if len(matches) == 1 else {}
            relation = entry.get("relation")
            valid = relation in RELATIONS
            quote = norm(entry.get("quote") if shape == "copy" else card["text"])
            located = valid and 8 <= len(quote) <= 400 and quote in norm(card["text"])
            reason = norm(entry.get("reason"))
            ok = located and (shape == "label" or 1 <= len(reason) <= 600)
            key = ""
            if ok and shape != "label":
                key = digest(json.dumps([card["text"], reason, quote], ensure_ascii=False))[:16]
                counts[key] += 1
                review[key] = dict(key=key, reason=reason, quote=quote, context=card["text"])
            label = expected[source]
            results.append(dict(
                id=name, size=size, lang=lang, shape=shape, status=row["status"],
                source=source, role=label["role"], expected=label["label"],
                unique=int(len(matches) == 1), recognized=int(valid), located=int(located),
                relation=relation if valid else "", accepted=int(ok), reason=key,
                correct=int(ok and relation == label["label"]),
                wrong_decision=int(ok and relation != "insufficient" and relation != label["label"]),
                input_tokens=row["usage"]["prompt_tokens"], output_tokens=row["usage"]["completion_tokens"],
                elapsed_ms=row["elapsed_ms"], response_sha256=digest(row["response"]),
            ))
    return results, [{**review[key], "n": counts[key]} for key in sorted(review)]


def report(results, labels):
    for shape in SHAPES:
        rows = [r for r in results if r["shape"] == shape]
        print(shape, "n", len(rows), "unique", sum(r["unique"] for r in rows),
              "located", sum(r["located"] for r in rows), "accepted", sum(r["accepted"] for r in rows))
        for size, role in (("single", "P2"), ("mixed", "P1"), ("mixed", "P2"), ("mixed", "P3")):
            part = [r for r in rows if r["size"] == size and r["role"] == role]
            print(" ", size, role, sum(r["correct"] for r in part), "/", len(part),
                  "false directions", sum(r["wrong_decision"] for r in part),
                  "sentences", dict(Counter(labels.get(r["reason"], "-") for r in part)))
        mixed = {r["id"] for r in rows if r["size"] == "mixed"}
        print("  all three correct", sum(all(r["correct"] for r in rows if r["id"] == name)
                                           for name in mixed), "/", len(mixed))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory", type=Path)
    parser.add_argument("destination", type=Path)
    parser.add_argument("--review", type=Path)
    args = parser.parse_args()
    args.destination.mkdir(exist_ok=True, parents=True)
    scores, cards = evaluate(args.directory)
    to_csv(args.destination / "stance.csv", scores)
    labels = {}
    if args.review:
        with args.review.open() as f:
            labels = {row["key"]: row["verdict"] for row in csv.DictReader(f)}
        if set(labels) != {i["key"] for i in cards} or set(labels.values()) - {
                "direct", "context", "partial", "unsupported"}:
            raise ValueError("Invalid review")
    if cards:
        to_csv(args.destination / "reasons.csv", [{**i, "verdict": labels.get(i["key"], "")} for i in cards])
    report(scores, labels)
