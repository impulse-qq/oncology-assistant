"""Recount bilingual target hits from public rankings. No dependencies or downloads."""

from argparse import ArgumentParser
from collections import Counter, defaultdict
import csv
from io import StringIO
from pathlib import Path

from controls import CASES, ROOT
from score import check, read


def case_key(row):
    return tuple(row[f] for f in ("group", "id", "language", "scope"))


def selected(case, available):
    required = list(dict.fromkeys(t.split(":")[0] for t in case["targets"]))
    return (required + sorted(available.difference(required)))[:4]


def collect(base, lexical_only=False):
    second = read(ROOT / "holdout/cases.json")
    groups = {
        "development": CASES, "holdout": second,
        "rephrased": [q for q in second if q["targets"]],
        "transfer": read(ROOT / "transfer.json"),
    }
    cases = {
        (name, q["id"], lang, scope): q
        for name, questions in groups.items() for q in questions
        for lang in ("zh", "en") for scope in ("all", "selected")
    }
    check(len(cases) == 180, "Unexpected question count")
    positives = {key for key, case in cases.items() if case["targets"]}
    catalogs = [
        {item["id"]: item["paragraphs"] for item in read(folder / "corpus.json")}
        for folder in (ROOT, ROOT / "holdout")
    ]
    old = {t.split(":")[0] for q in CASES for t in q["targets"]}
    fresh = {t.split(":")[0] for q in groups["transfer"] for t in q["targets"]}
    check(len(fresh) == 12 and old.isdisjoint(fresh), "Repeated transfer targets")
    check(set(catalogs[0]).isdisjoint(catalogs[1]), "Catalogs overlap")
    rankings = defaultdict(dict)

    def record(engine, key, ids):
        check(key in cases and key not in rankings[engine], f"{engine} {key}")
        catalog = catalogs[key[0] in {"holdout", "rephrased"}]
        pool = set(catalog) if key[3] == "all" else set(selected(cases[key], set(catalog)))
        check(isinstance(ids, list) and len(ids) <= 10, f"Invalid top ten {key}")
        for name in ids + cases[key]["targets"]:
            article, paragraph = name.split(":")
            check(article in pool and 0 < int(paragraph) <= catalog[article], f"{key} {name}")
        rankings[engine][key] = ids

    for row in read(base / "variants.json"):
        key = case_key(row)
        catalog = catalogs[key[0] in {"holdout", "rephrased"}]
        if key[3] == "selected":
            check(row["selected"] == selected(cases[key], set(catalog)), str(key))
        check(len(row["hints"]) <= 24, "Too many terms")
        if not row["hints"]:
            check(row["base"] == row["related"], f"Unexplained change {key}")
        if row["missing"]:
            check(not row["base"] and not row["related"], f"Missing name bypassed {key}")
        for engine in ("base", "related"):
            record(engine, key, row[engine])
    for engine in ("base", "related"):
        check(rankings[engine].keys() == cases.keys(), "Incomplete " + engine)

    prior = read(base / "wording.json")
    check(len(prior) == 72, "Incomplete wording baseline")
    for row in prior:
        group = "holdout" if row["phrasing"] == "original" else "rephrased"
        key = (group, row["id"], row["language"], row["scope"])
        check(row["ids"] == rankings["base"][key], "Wording baseline changed " + str(key))
        check(row["found"] == [t for t in cases[key]["targets"] if t in row["ids"]], str(key))

    if not lexical_only:
        for name, dimensions in (("static", [1024, 256]), ("e5", [384])):
            data = read(base / (name + ".json"))
            for row in data["rankings"]:
                dim = row["dimension"]
                check(dim in dimensions and len(row["ids"]) == 10, str(dim))
                record(f"{name}-{dim}", case_key(row), row["ids"])
            for dim in dimensions:
                check(rankings[f"{name}-{dim}"].keys() == positives, name + " coverage")

    totals = defaultdict(Counter)
    for engine, records in rankings.items():
        for key, ids in records.items():
            group, _, lang, scope = key
            counts = totals[group, scope, lang, engine]
            targets = set(cases[key]["targets"])
            if not targets:
                counts["gap_questions"] += 1
                counts["empty"] += int(not ids)
                continue
            original = targets.intersection(rankings["base"][key])
            hits = targets.intersection(ids)
            counts["targets"] += len(targets)
            counts["top3"] += len(targets.intersection(ids[:3]))
            counts["top10"] += len(hits)
            counts["gained"] += len(hits - original)
            counts["lost"] += len(original - hits)
            if cases[key]["kind"] == "counter":
                counts["counter"] += len(hits)
                counts["counter_targets"] += len(targets)
    header = "targets top3 top10 counter_targets counter gained lost gap_questions empty".split()
    result = StringIO()
    writer = csv.writer(result, lineterminator="\n")
    writer.writerow(["group", "scope", "language", "engine", *header])
    for key, counts in sorted(totals.items()):
        check(counts["targets"] == 12, str(key))
        writer.writerow([*key, *(counts[f] for f in header)])
    print(sum(map(len, rankings.values())), "rankings verified,", len(totals), "summaries")
    return result.getvalue()


def main():
    parser = ArgumentParser(description=__doc__)
    parser.add_argument("observations", type=Path, nargs="?", default=ROOT / "observations")
    parser.add_argument("--lexical-only", action="store_true")
    parser.add_argument("--write", action="store_true")
    args = parser.parse_args()
    summary = collect(args.observations, args.lexical_only)
    output = args.observations / ("lexical.csv" if args.lexical_only else "variants.csv")
    if args.write:
        output.write_text(summary)
    else:
        check(output.read_text() == summary, "Saved totals differ from reviewed rankings")


if __name__ == "__main__":
    main()
