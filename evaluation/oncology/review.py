"""Blind the semantic check to engine and ranking. Never publish the review packet.

Run score.py first. This does not infer entailment. A reviewer assigns categorical
labels to the unique cards. The public export includes only labels and provenance.
"""

import argparse
import csv
from collections import Counter, defaultdict
from hashlib import sha256
import json
from pathlib import Path

from answer import ENGINES, norm
from controls import queries
from score import check, output_rows, read


def assemble(directory):
    results = directory / "results"
    desktop = {(r["id"], r["language"]): r for r in read(directory / "development-guarded.json")
               if not r["expand"]}
    cards, references = {}, []

    def add(key, card):
        if card is not None:
            digest = sha256(json.dumps(card, sort_keys=True).encode()).hexdigest()[:16]
            check(cards.setdefault(digest, card) == card, "Card ID collision")
            key["card"] = digest
        else:
            key["card"] = ""  # Unlocatable quote, automatically excluded by score.py.
        references.append(key)

    for case, lang, question in queries():
        for engine in ENGINES:
            path = f"{engine}-{case['id']}-{lang}.json"
            data = desktop[case["id"], lang] if engine == "desktop" else read(results / path)
            answer = read(results / "answers" / path)
            check((answer["engine"], answer["id"], answer["language"]) ==
                  (engine, case["id"], lang), "Answer key mismatch")
            key = dict(engine=engine, id=case["id"], lang=lang)
            passages = {f"E{i}": p for i, p in enumerate(data["passages"], 1)}
            for i, (f, flag) in enumerate(zip(answer["answer"]["findings"], answer["checks"],
                                               strict=True), 1):
                p = passages.get(f["source"])
                quote = norm(f["quote"])
                located = bool(p and 0 < len(f["claim"].strip()) <= 2000 and 8 <= len(quote) <= 400
                               and quote in norm(p["text"]))
                check(located == flag["located"], "Inconsistent quote match")
                card, ids = None, ""
                if located:
                    ids = p.get("paragraph") or "+".join(p["paragraphs"])
                    card = dict(kind="finding", question=question, claim=norm(f["claim"]),
                                quote=quote, excerpt=norm(p["text"]), source=ids)
                add(dict(**key, kind="finding", index=i, source=ids), card)
            for i, gap in enumerate(answer["answer"]["gaps"], 1):
                add(dict(**key, kind="gap", index=i, source=""),
                    dict(kind="gap", question=question, claim=norm(gap)))
    return {k: cards[k] for k in sorted(cards)}, references


def packet(directory, cards):
    # Keep source text and generated answers inside the private experiment directory.
    (directory / "review-packet.json").write_text(json.dumps(cards, indent=2, ensure_ascii=False))
    output_rows(directory / "review-blank.csv", [
        dict(card=digest, label="", responsive="") for digest in cards
    ])
    print(len(cards), "unique cards with no retrieval engine labels")


def publish(dest, cards, references, path):
    with path.open(newline="") as handle:
        labels = list(csv.DictReader(handle))
    table = {r["card"]: r for r in labels}
    check(len(labels) == len(table) and table.keys() == cards.keys(),
          "Missing, extraneous or duplicate review cards")
    totals = defaultdict(Counter)
    for r in references:
        if not r["card"]:
            label, responsive = "unlocated", ""
        else:
            review = table[r["card"]]
            label, responsive = review["label"], review["responsive"]
            if r["kind"] == "gap":
                check(label in {"gap", "assertion"} and responsive == "", "Invalid gap review")
            else:
                check(label in {"direct", "context", "partial", "unsupported"}
                      and responsive in {"yes", "no"}, "Invalid finding review")
        r.update(label=label, responsive=responsive)
        for group in [r["engine"], r["engine"] + "/" + r["lang"]]:
            total = totals[group]
            total[label] += 1
            if r["kind"] == "finding":
                total["raw"] += 1
                total["located"] += int(label != "unlocated")
                total["responsive"] += int(responsive == "yes")
                total["direct_responsive"] += int(label == "direct" and responsive == "yes")
    dest.mkdir(parents=True, exist_ok=True)
    output_rows(dest / "review.csv", references)
    (dest / "review.json").write_text(json.dumps(totals, indent=2, sort_keys=True) + "\n")
    print(len(cards), "unique cards,", len(references), "finding and gap instances")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory", type=Path)
    parser.add_argument("--labels", type=Path)
    parser.add_argument("--public", type=Path)
    args = parser.parse_args()
    dataset, uses = assemble(args.directory)
    if args.labels and args.public:
        publish(args.public, dataset, uses, args.labels)
    elif args.labels or args.public:
        parser.error("--labels and --public must be provided together")
    else:
        packet(args.directory, dataset)
