"""Run the existing local E5 control on the same held-back questions."""
import csv
import json
from pathlib import Path
import sys
from embeddings import MODELS, Tokenizer, load_e5, np, unit, verify


def compare(model, data, questions, output):
    cfg = MODELS["e5"]
    weights, tokenizer = model / cfg["weights"], model / "tokenizer.json"
    verify(weights, cfg["weights_sha256"])
    verify(tokenizer, cfg["tokenizer_sha256"])
    encoder, dims = load_e5(weights, Tokenizer.from_file(str(tokenizer)))
    corpus, cases = data["papers"], data["cases"]
    assert len(corpus) == len(cases) == len(questions) == 31
    ids = [p["id"] for p in corpus]
    concat = [p["title"] + " " + p["abstract"] for p in corpus]
    papers = unit(encoder(concat, "passage"), dims[0])
    notes = unit(encoder([r["memo"] for r in corpus], "passage"), dims[0])
    pairs = [(q, lang, cases[i]["target"]) for lang in ("zh", "en") for i, q in enumerate(questions)]
    vectors = unit(encoder([q[lang] for q, lang, _ in pairs], "query"), dims[0])
    scores, extra = vectors @ papers.T, vectors @ notes.T
    with output.open("x", newline="") as fp:
        writer = csv.writer(fp, lineterminator="\n")
        writer.writerow(["id", "lang", "scope", "target", "rank", "field", "first", "firstField", "top5"])
        for i, (q, lang, target) in enumerate(pairs):
            for scope in ("B", "C"):
                preds = scores[i] if scope == "B" else np.maximum(scores[i], extra[i])
                order = [ids[k] for k in np.argsort(-preds, kind="stable")]

                def source(doc):
                    idx = ids.index(doc)
                    return "memo" if scope == "C" and extra[i, idx] > scores[i, idx] else "catalog"

                writer.writerow([q["id"], lang, scope, target, order.index(target) + 1, source(target),
                                 order[0], source(order[0]), "|".join(order[:5])])


if __name__ == "__main__":
    model, data, queries, output = map(Path, sys.argv[1:])
    compare(model, json.loads(data.read_text()), json.loads(queries.read_text()), output)
