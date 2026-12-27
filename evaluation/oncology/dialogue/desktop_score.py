"""Check desktop observations against the same questions run without the UI."""
import csv
import json
import sys
from collections import Counter
from math import ceil
from pathlib import Path
from statistics import median


def read_csv(path):
    with path.open(encoding="utf-8", newline="") as f:
        return list(csv.DictReader(f))


def times(values):
    ns = sorted(map(int, values))
    return f"{median(ns)} [{ns[0]}…{ns[-1]}] p95={ns[ceil(.95 * len(ns)) - 1]}"


def desktop(folder):
    scans = read_csv(folder / "desktop-scans.csv")
    jumps = read_csv(folder / "desktop-jumps.csv")
    design = [r for r in read_csv(folder / "batches-stable.csv") if r["sample"] == "pdf"]
    top = {(r["task"], r["language"]): r["leading"] for r in design}
    reference = {
        (r["task"], r["language"], r["target"]): (r["inAll"], r["location"])
        for r in design if r["target"]
    }
    assert len(top) == len(reference) == 24
    assert len(jumps) == len(scans) == 72
    anchor = {}
    for trial in ("1", "2", "3"):
        trials = [r for r in scans if r["run"] == trial]
        chosen = [r for r in jumps if r["run"] == trial]
        measured = {(r["query"], r["lang"]): r["pdfTop5"] for r in trials}
        assert len(trials) == 24 and measured == top
        assert len(chosen) == 24
        assert all(r["pdfScanned"] == "9" and r["modelRequests"] == "0" for r in trials)
        assert {(r["query"], r["lang"], r["document"]) for r in chosen} == set(reference)
        for r in chosen:
            key = r["query"], r["lang"], r["document"]
            pages = r["candidatePages"].split("|")
            assert 1 <= len(pages) <= 6
            assert reference[key] == (r["pdfRank"], r["referencePage"])
            assert measured[key[:2]].split("|")[int(r["pdfRank"]) - 1] == key[2]
            pos = pages.index(r["referencePage"]) + 1 if r["referencePage"] in pages else 0
            assert pos == int(r["positionWithinSix"] or "0")
            assert pages[max(0, pos - 1)] == r["selectedPage"]
            same = r["actualPage"] == r["referencePage"]
            assert same == bool(int(r["referencePageMatch"]))
            assert r["actualPage"] == r["selectedPage"] and r["readerTitlePageMatch"] == "1"
            observed = (pages, r["actualPage"])
            assert observed == anchor.setdefault(key, observed)
        positive = [r for r in trials if r["pdfTop5"]]
        print("run", trial, "scans", len(trials), "with hits", len(positive),
              "visible", Counter(r["firstVisible"] for r in positive),
              "ranks", Counter(r["pdfRank"] for r in chosen),
              "pages", Counter(r["positionWithinSix"] or "-" for r in chosen))
        print("milliseconds", {k: times(r[k] for r in rows) for k, rows in
                              [("lookupMs", trials), ("scanMs", trials), ("clickMs", chosen)]})


def latency(path):
    runs = [json.loads(line) for line in path.read_text().splitlines()]
    for n in sorted({r["n"] for r in runs}):
        trials = [r for r in runs if r["n"] == n]
        samples = [s for r in trials for repeat in r["samples"] for s in repeat]
        assert len(samples) == len(trials) * 18
        print(n, "queries", len(samples),
              "ms", times(s["ms"] for s in samples),
              "max gap", max(s["max"] for s in samples),
              "cancelled", sum(x["cancelled"] for x in trials), "/", len(trials))
        print({k: times(r[k] for r in trials) for k in ("init", "date", "cancelledMs", "rss")})


if __name__ == "__main__":
    records = Path(__file__).with_name("records")
    desktop(records)
    latency(Path(sys.argv[1]) if len(sys.argv) > 1 else records / "latency.jsonl")
