"""Rotate only target notes, keeping distractor notes and both score scales intact."""
import argparse
import json
from pathlib import Path
from embeddings import MODELS, Tokenizer, load_e5, load_static, np, unit, verify


def challenges(papers, memos, discussion, queries, expected):
    rows = []
    sources = [queries @ docs.T for docs in (papers, memos, discussion)]
    for index, (kind, name, target) in enumerate(expected):
        for count, scope in enumerate(("catalog", "withMemo", "withDiscussion"), start=1):
            by_source = np.stack([matrix[index] for matrix in sources[:count]])
            combined = by_source.max(axis=0)
            order = np.argsort(-combined, kind="stable")
            pos = order[:10].tolist()
            rank = pos.index(target) + 1 if target in pos else None
            match = int(by_source[:, order[0]].argmax())
            rows.append(dict(group=kind, id=name, scope=scope, rank=rank,
                             source=["catalog", "memo", "discussion"][match],
                             top=round(float(combined[order[0]]), 5)))
    return rows


def study(data, encoder, dim):
    corpus = data["papers"]
    cases = data["cases"]
    roots = [item["id"] for item in corpus]
    ids = np.array([roots.index(q["target"].split(":")[0]) for q in cases])
    papers = unit(encoder([r["title"] + " " + r["abstract"] for r in corpus], "passage"), dim)
    notes = unit(encoder([r["memo"] for r in corpus], "passage"), dim)
    forms = ("zh", "en", "personal")
    queries = unit(encoder([q[form] for form in forms for q in cases], "query"), dim)
    scores = queries @ papers.T
    extra = queries @ notes.T
    output = {}
    for offset in range(len(ids)):
        shifted = extra.copy()
        shifted[:, ids] = extra[:, np.roll(ids, offset)]
        best = np.argsort(-np.maximum(scores, shifted), axis=1, kind="stable")[:, :5]
        observed = (best == np.tile(ids, len(forms))[:, None]).any(axis=1)
        counts = observed.reshape(len(forms), len(cases)).sum(axis=1)
        for key, n in zip(forms, counts, strict=True):
            output.setdefault(key, []).append(int(n))
    if len(cases) == len(corpus) == 31:
        ranking = np.argsort(-scores, axis=1, kind="stable")[:, :5]
        matches = (ranking == np.tile(ids, len(forms))[:, None]).any(axis=1)
        totals = matches.reshape(len(forms), len(cases)).sum(axis=1)
        return output, {key: int(n) for key, n in zip(forms, totals, strict=True)}
    challenge = json.loads(Path(__file__).with_name("challenges.json").read_text())
    texts, expected = [], []
    for tag, phrases in challenge.items():
        for i, text in enumerate(phrases):
            texts.append(text)
            positive = tag in {"paraphrases", "discussion"}
            expected.append((tag, cases[i]["id"] if positive else str(i+1), int(ids[i]) if positive else -1))
    discussion = unit(encoder([r["next"] for r in corpus], "passage"), dim)
    queries = unit(encoder(texts, "query"), dim)
    return output, challenges(papers, notes, discussion, queries, expected)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("engine", choices=MODELS)
    parser.add_argument("folder", type=Path)
    parser.add_argument("private", type=Path)
    parser.add_argument("destination", type=Path)
    args = parser.parse_args()
    spec = MODELS[args.engine]
    weights = args.folder / spec["weights"]
    tokenizer = args.folder / "tokenizer.json"
    verify(weights, spec["weights_sha256"])
    verify(tokenizer, spec["tokenizer_sha256"])
    factory = load_static if args.engine == "static" else load_e5
    encoder, dims = factory(weights, Tokenizer.from_file(str(tokenizer)))
    data = json.loads(args.private.read_text())
    counts, extra = study(data, encoder, dims[0])
    label = "catalogFirstFive" if isinstance(extra, dict) else "challenges"
    values = {"engine": args.engine, "dimension": dims[0], "firstFive": counts, label: extra}
    args.destination.write_text(json.dumps(values, indent=2) + "\n")
    print(args.engine, counts)
