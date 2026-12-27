"""Paired top-one and top-five accounting for each language."""
import csv
import sys
from pathlib import Path


def compare(path, expand, excluded):
    with path.open(encoding="utf-8") as f:
        records = list(csv.DictReader(f))
    for lang in ("zh", "en"):
        data = {}
        for r in records:
            if r["lang"] != lang or r.get("expand") != expand or r["id"] in excluded:
                continue
            assert (r["scope"], r["id"]) not in data
            data[r["scope"], r["id"]] = r
            assert (r["first"] == r["target"]) == (r["rank"] == "1")
            assert (r["target"] in r["top5"].split("|")) == (0 < int(r["rank"] or 0) <= 5)
        assert len(data) == 2 * (31 - len(excluded))
        both = {}
        for layer in ("B", "C"):
            rows = [r for (s, _), r in data.items() if s == layer]
            assert len(rows) == 31 - len(excluded)
            present = {r["id"] for r in rows if r["rank"]}
            top = {r["id"] for r in rows if r["rank"] == "1"}
            first = sum(bool(r["first"]) for r in rows)
            both[layer] = {r["id"] for r in rows if r["target"] in r["top5"].split("|")}
            print(path.stem, expand, lang, layer, len(rows), "@1", len(top), "@5", len(both[layer]),
                  "any", len(present), "wrong top", first - len(top), "blank", len(rows)-first,
                  "target source memo", sum(r["field"] == "memo" for r in rows),
                  "overlap", sum(r.get("matchedNote") == "1" for r in rows) if expand else "-")
        print("gained", len(both["C"] - both["B"]), "lost", sorted(both["B"] - both["C"]),
              "missed", sorted({r["id"] for r in rows} - both["C"]))


if __name__ == "__main__":
    root = Path(sys.argv[1])
    excluded = set(sys.argv[2:])
    for mode in ("0", "1"):
        compare(root / "phrasing.csv", mode, excluded)
    compare(root / "phrasing-e5.csv", None, excluded)
