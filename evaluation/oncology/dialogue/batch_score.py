"""Summarize independent catalog, first batch and full-body retrieval positions."""
import csv
import sys
from collections import defaultdict
from statistics import median


def within(row, key, n=5):
    return bool(row[key]) and int(row[key]) <= n


def score(filename):
    with open(filename) as f:
        rows = list(csv.DictReader(f))
    print(filename, len(rows))
    for name in ["pdf", "xml", "F", "R", "T"]:
        sample = [r for r in rows if r["sample"] == name or r["task"].startswith(name)]
        if not sample:
            continue
        for lang in ["zh", "en", "all"]:
            chosen = [r for r in sample if lang == "all" or r["language"] == lang]
            negative = [r for r in chosen if not r["target"]]
            positive = [r for r in chosen if r["target"]]
            teams = defaultdict(list)
            for row in positive:
                teams[row["task"], row["language"]].append(row)
            pairs = [group for group in teams.values() if len(group) > 1]
            print(name, lang, "targets", len(positive), "catalog@5", sum(within(r, "catalog") for r in positive),
                  "read@10", sum(within(r, "readAt", 10) for r in positive),
                  "first@5", sum(within(r, "inFirstBatch") for r in positive),
                  "full@1/2/5/any", [sum(within(r, "inAll", k) for r in positive) for k in (1, 2, 5, 100)],
                  "pairs@5", sum(all(within(r, "inAll") for r in p) for p in pairs), "/", len(pairs),
                  "correct location@5", sum(within(r, "inAll") and r["location"] == r["firstLocation"] for r in positive),
                  "no match", sum(int(r["candidates"]) == 0 for r in negative), "/", len(negative),
                  "median reads", median(int(r["readAt"]) for r in positive))


if __name__ == "__main__":
    for path in sys.argv[1:]:
        score(path)
