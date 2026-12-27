"""Move only the twelve assigned notes. Preserve the 60 generic distractors and both score scales."""
import argparse
import json
from pathlib import Path
from embeddings import MODELS, Tokenizer, load_e5, load_static, np, unit, verify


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
    return output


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
    values = {"engine": args.engine, "dimension": dims[0], "firstFive": study(data, encoder, dims[0])}
    args.destination.write_text(json.dumps(values, indent=2) + "\n")
    print(values)
