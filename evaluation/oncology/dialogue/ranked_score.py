"""Score ranked selection and count cases where the chosen paper is off target."""
from collections import Counter
import csv
from pathlib import Path
import sys

from packet_score import PAPERS, score


def read(path):
    with path.open(newline="", encoding="utf-8") as f:
        return list(csv.DictReader(f))


if __name__ == "__main__":
    source, ratings, directory = map(Path, sys.argv[1:])
    score([("ranked", source)], ratings, directory)
    answers = read(directory / "answers.csv")
    calls = read(directory / "calls.csv")
    assert len(calls) == 18
    missed = [r for r in answers if r["paper"] not in PAPERS[r["task"]]["papers"]]
    print("non-target", len(missed), Counter((r["state"], r["support"], r["relevant"]) for r in missed))
    print("input", sum(int(r["tokensIn"]) for r in calls), "output", sum(int(r["tokensOut"]) for r in calls))
