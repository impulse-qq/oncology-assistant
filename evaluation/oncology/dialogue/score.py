"""Recompute the manual-context experiment. Classify citations separately from their meaning."""
import argparse
from collections import Counter
import csv
import hashlib
import json
from pathlib import Path
import re

from ablate import CASES, DAY, jobs, sources


def norm(value):
    return " ".join(value.split()) if isinstance(value, str) else ""


def parse(raw):
    if raw["status"] != "stop":
        return {}
    try:
        content = re.sub(r"^```(?:json)?\s*|\s*```$", "", raw["response"].strip(), flags=re.I)
        data = json.loads(content)
        return data if isinstance(data, dict) else {}
    except (ValueError, TypeError):
        return {}


def record(data, key, expected, source, available):
    if key not in data:
        return "invalid"
    answer = data[key]
    if answer is None:
        return "missing" if available else "abstained"
    if not available:
        return "invented"
    if isinstance(answer, dict) and answer.get("source") == source:
        return "exact" if norm(answer.get("quote")) == norm(expected) else "different"
    return "wrong-source"


def attribute(answer, expected, cards, claims, counts):
    if not isinstance(answer, dict):
        return "absent"
    identifier = answer.get("source")
    source = cards.get(identifier) if isinstance(identifier, str) else None
    claim = norm(answer.get("claim"))
    quote = norm(answer.get("quote"))
    if not claim and not quote and identifier is None:
        return "absent"
    if not source or not claim or not 8 <= len(quote) <= 400 or quote not in norm(source["text"]):
        return "unlocated"
    if source["kind"] != "paper":
        return "non-paper"
    if identifier != expected:
        return "wrong-paper"
    key = hashlib.sha256(json.dumps([source["text"], claim, quote], ensure_ascii=False).encode()).hexdigest()[:16]
    counts[key] += 1
    claims[key] = dict(key=key, claim=claim, quote=quote, context=source["text"])
    return key


def expected_later(case, condition, arm):
    if condition == "implicit" and (arm not in "CD" or case.get("undated") or not case["note"]):
        return "unknown"
    if arm == "A" or case.get("sameDay"):
        return "insufficient"
    return case["relation"]


def load(directory):
    rows, claims, counts = [], {}, Counter()
    for key, request in jobs():
        name, condition, lang, arm = key.split("-")
        case = next(item for item in CASES if item["id"] == name)
        raw = json.loads((directory / (key + ".json")).read_text())
        data = json.dumps(request, ensure_ascii=False).encode()
        if raw["id"] != key or raw["sha256"] != hashlib.sha256(data).hexdigest():
            raise ValueError(f"Modified input for {key}")
        cards = {c["id"]: c for c in sources(case, arm)}
        fields = parse(raw)
        serialized = json.dumps(fields, ensure_ascii=False)
        original = attribute(fields.get("original"), "P1", cards, claims, counts)
        later = fields.get("later")
        expected = expected_later(case, condition, arm)
        relation = later.get("relation", "missing") if isinstance(later, dict) else "missing"
        citation = attribute(later, "P2", cards, claims, counts)
        later_ok = expected == relation and (
            citation in claims and cards["P2"]["added"] > DAY if expected in ("supports", "refutes")
            else citation == "absent" and all(later.get(k, False) is None for k in ("source", "quote", "claim"))
        )
        rows.append(dict(
            id=key, condition=condition, lang=lang, arm=arm,
            status=raw["status"], all_keys=int(set(fields) >= {"note", "original", "later", "plan"}),
            note=record(fields, "note", case["note"], "N1", "N1" in cards),
            plan=record(fields, "plan", case["plan"], "D1", "D1" in cards),
            note_target=int(bool(case["note"])), plan_target=int(bool(case["plan"])),
            note_anywhere=int(bool(case["note"]) and case["note"] in serialized),
            plan_anywhere=int(bool(case["plan"]) and case["plan"] in serialized),
            only_null=int(bool(fields) and not any(fields.values())),
            original=original, original_located=int(original in claims),
            later=relation if relation in ("supports", "refutes", "insufficient", "unknown", "missing") else "invalid",
            expected=expected, later_cite=citation, later_ok=int(later_ok),
            later_target=int(case["relation"] in ("supports", "refutes")),
            input_tokens=raw["usage"]["prompt_tokens"], output_tokens=raw["usage"]["completion_tokens"],
            elapsed_ms=raw["elapsed_ms"], response_sha256=hashlib.sha256(raw["response"].encode()).hexdigest(),
        ))
    return rows, [{**claims[k], "n": counts[k]} for k in sorted(claims)]


def to_csv(path, rows):
    if not rows:
        raise ValueError("Empty output")
    with path.open("w", encoding="utf-8", newline="") as f:
        writer = csv.DictWriter(f, fieldnames=list(rows[0]), lineterminator="\n")
        writer.writeheader()
        writer.writerows(rows)


def report(rows, labels):
    for arm in "ABCD":
        part = [r for r in rows if r["arm"] == arm]
        print(arm, len(part), "present keys", sum(r["all_keys"] for r in part))
        for key in ("note", "plan"):
            print(" ", key, sum(r[key + "_target"] for r in part), dict(Counter(r[key] for r in part)))
        for key in ("original", "later_cite"):
            print(" ", key, dict(Counter(labels.get(r[key], r[key]) for r in part)))
        for cond in ("fixed", "implicit"):
            subset = [r for r in part if r["condition"] == cond]
            for expected in ("supports", "refutes", "insufficient", "unknown"):
                test = [r for r in subset if r["expected"] == expected]
                if test:
                    print(" ", cond, expected, sum(r["later_ok"] for r in test), "/", len(test))
        print("  sec", round(sum(r["elapsed_ms"] for r in part) / 1000),
              "max prompt", max(r["input_tokens"] for r in part))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory", type=Path)
    parser.add_argument("out", type=Path)
    parser.add_argument("--review", type=Path)
    opts = parser.parse_args()
    opts.out.mkdir(exist_ok=True, parents=True)
    scores, items = load(opts.directory)
    to_csv(opts.out / "manual.csv", scores)
    labels = {}
    if opts.review:
        with opts.review.open(encoding="utf-8") as f:
            labels = {row["key"]: row["verdict"] for row in csv.DictReader(f)}
        if set(labels) != {i["key"] for i in items} or set(labels.values()) - {
                "direct", "context", "partial", "unsupported"}:
            raise ValueError("Incomplete or invalid claim labels")
    if items:
        to_csv(opts.out / "claims.csv", [{**i, "verdict": labels.get(i["key"], "")} for i in items])
    report(scores, labels)
