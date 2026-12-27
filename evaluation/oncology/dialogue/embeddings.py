"""Offline candidate ceiling for two preexisting optional comparators. No persistent vector index."""
import argparse
import json
from pathlib import Path
from resource import RUSAGE_SELF, getrusage
import sys
from time import perf_counter

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from embedding_control import MODELS, Tokenizer, load_e5, load_static, np, unit, verify  # noqa: E402


def compare(encoder, dims, data):
    articles, passages = data["papers"], data["passages"]
    conditions = {
        "catalog": [item["title"] + " " + item["abstract"] for item in articles],
        "memo": [item["memo"] for item in articles],
        "discussion": [item["next"] for item in articles],
        "body": [item["text"] for item in passages],
    }
    questions = [(item, form) for form in ("zh", "en", "personal") for item in data["cases"]]
    vectors, times = {}, {}
    for key, inputs in conditions.items():
        before = perf_counter()
        vectors[key] = encoder(inputs, "passage")
        times[key] = round(1000 * (perf_counter() - before))
        print(key, len(inputs), times[key], flush=True)
    before = perf_counter()
    query = encoder([q[form] for q, form in questions], "query")
    times["questions"] = round(1000 * (perf_counter() - before))
    observations = []
    for dim in dims:
        scores = {k: unit(query, dim) @ unit(value, dim).T for k, value in vectors.items()}
        scores["withMemo"] = np.maximum(scores["catalog"], scores["memo"])
        scores["withDiscussion"] = np.maximum(scores["withMemo"], scores["discussion"])
        for key in ("body", "catalog", "withMemo", "withDiscussion"):
            ids = [s["paper"] for s in passages] if key == "body" else [a["id"] for a in articles]
            for (q, form), row in zip(questions, scores[key], strict=True):
                if key == "body" and form == "personal":
                    continue
                target = q["target"] if key == "body" else q["target"].split(":")[0]
                top = [ids[idx] for idx in np.argsort(-row, kind="stable")[:10]]
                observations.append(dict(dimension=dim, id=q["id"], form=form, scope=key,
                                         rank=top.index(target) + 1 if target in top else None))
    if len(observations) != 132 * len(dims):
        raise ValueError("Incomplete results")
    return times, observations


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("engine", choices=MODELS)
    parser.add_argument("folder", type=Path)
    parser.add_argument("private", type=Path)
    parser.add_argument("out", type=Path)
    args = parser.parse_args()
    metadata = MODELS[args.engine]
    weights = args.folder / metadata["weights"]
    tokenizer = args.folder / "tokenizer.json"
    verify(weights, metadata["weights_sha256"])
    verify(tokenizer, metadata["tokenizer_sha256"])
    data = json.loads(args.private.read_text())
    start = perf_counter()
    factory = load_static if args.engine == "static" else load_e5
    encoder, dims = factory(weights, Tokenizer.from_file(str(tokenizer)))
    load_ms = round(1000 * (perf_counter() - start))
    times, observations = compare(encoder, dims, data)
    result = dict(model=metadata["model"], revision=metadata["revision"], load_ms=load_ms, encode_ms=times,
                  bytes=weights.stat().st_size + tokenizer.stat().st_size,
                  peak_rss_kib=getrusage(RUSAGE_SELF).ru_maxrss, observations=observations)
    args.out.write_text(json.dumps(result, indent=2) + "\n")


if __name__ == "__main__":
    main()
