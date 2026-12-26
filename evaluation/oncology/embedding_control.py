"""Two optional offline retrieval controls. Do not fetch or execute model code."""

from argparse import ArgumentParser
from hashlib import file_digest
from importlib.metadata import version
import json
from pathlib import Path
from resource import RUSAGE_SELF, getrusage
from time import perf_counter

import numpy as np
from tokenizers import Tokenizer


MODELS = {
    "static": {
        "model": "sentence-transformers/static-similarity-mrl-multilingual-v1",
        "revision": "b68f4122911bcffcd6e1f695f2d99cd6788972d8",
        "weights": "model.safetensors",
        "weights_sha256": "8245ab78ee71dded845a82d2270fcb9e785b29dad0e1619f69d5390c47d9ba00",
        "tokenizer_sha256": "11aaf894a4ccf3d95e8830e27c0f8152791fbbff2b988e29a265580b86edd216",
    },
    "e5": {
        "model": "intfloat/multilingual-e5-small",
        "revision": "614241f622f53c4eeff9890bdc4f31cfecc418b3",
        "weights": "model_qint8_avx512_vnni.onnx",
        "weights_sha256": "dd476dd0c2514e9b9be83aeb3853fac0763e0bdf4a71645407587d77c48a2d88",
        "tokenizer_sha256": "0b44a9d7b51c3c62626640cda0e2c2f70fdacdc25bbbd68038369d14ebdf4c39",
    },
}


def verify(path, checksum):
    with path.open("rb") as stream:
        if file_digest(stream, "sha256").hexdigest() != checksum:
            raise ValueError(f"Unexpected file contents: {path.name}")


def load_static(path, tokenizer):
    with path.open("rb") as stream:
        size = int.from_bytes(stream.read(8), "little")
        spec = json.loads(stream.read(size))["embedding.weight"]
        offset = size + 8 + spec["data_offsets"][0]
    if spec["shape"] != [105879, 1024] or spec["dtype"] != "F32":
        raise ValueError("Unexpected static embedding shape")
    vectors = np.memmap(path, mode="r", dtype="<f4", offset=offset, shape=tuple(spec["shape"]))

    def encode(texts, _role):
        tokens = tokenizer.encode_batch(texts, add_special_tokens=False)
        return np.stack([vectors[t.ids].mean(axis=0) for t in tokens])

    return encode, [1024, 256]


def load_e5(path, tokenizer):
    import onnxruntime as ort
    config = ort.SessionOptions()
    config.intra_op_num_threads = 2
    config.inter_op_num_threads = 1
    config.execution_mode = ort.ExecutionMode.ORT_SEQUENTIAL
    session = ort.InferenceSession(str(path), sess_options=config, providers=["CPUExecutionProvider"])
    tokenizer.enable_truncation(max_length=512)
    tokenizer.enable_padding(pad_id=tokenizer.token_to_id("<pad>"), pad_token="<pad>")
    keys = [field.name for field in session.get_inputs()]

    def encode(texts, role):
        batches = []
        for start in range(0, len(texts), 8):
            batch = tokenizer.encode_batch([role + ": " + t for t in texts[start:start + 8]])
            mask = np.array([t.attention_mask for t in batch], dtype=np.int64)
            fields = {
                "input_ids": np.array([t.ids for t in batch], dtype=np.int64),
                "attention_mask": mask,
                "token_type_ids": np.zeros_like(mask),
            }
            hidden = session.run(None, {key: fields[key] for key in keys})[0]
            if hidden.shape != (*mask.shape, 384):
                raise ValueError(f"Expected unpooled hidden states, got {hidden.shape}")
            keep = mask.astype(np.float32)[..., None]
            batches.append((hidden * keep).sum(axis=1) / keep.sum(axis=1))
        return np.concatenate(batches, axis=0)

    return encode, [384]


def unit(data, dim):
    rows = data[:, :dim]
    lengths = np.linalg.norm(rows, axis=-1, keepdims=True)
    if not np.all(np.isfinite(lengths) & (lengths > 0)):
        raise ValueError("Empty or invalid embeddings")
    return rows / lengths


def run(encoder, dims, item):
    catalog, queries = item["catalog"], item["queries"]
    start = perf_counter()
    docs = encoder([s["text"] for s in catalog], "passage")
    indexed = perf_counter()
    vectors = encoder([q["question"] for q in queries], "query")
    encoded = perf_counter()
    ids = [s["paper"] for s in catalog]
    articles = np.array([k.split(":")[0] for k in ids])
    rows = []
    for dim in dims:
        scores = unit(vectors, dim) @ unit(docs, dim).T
        for q, values in zip(queries, scores, strict=True):
            for scope in ("all", "selected"):
                candidates = np.arange(len(catalog))
                if scope == "selected":
                    candidates = np.flatnonzero(np.isin(articles, q["selected"]))
                best = candidates[np.argsort(-values[candidates], kind="stable")[:10]]
                rows.append({
                    "group": q["group"], "id": q["id"], "language": q["language"],
                    "scope": scope, "dimension": dim, "ids": [ids[i] for i in best],
                })
    cost = {
        "segments": len(catalog), "questions": len(queries),
        "index_ms": round((indexed - start) * 1000),
        "encode_queries_ms": round((encoded - indexed) * 1000),
        "score_ms": round((perf_counter() - encoded) * 1000),
    }
    return rows, cost


def main():
    parser = ArgumentParser(description=__doc__)
    parser.add_argument("engine", choices=MODELS)
    parser.add_argument("model_path", type=Path)
    parser.add_argument("private_input", type=Path)
    parser.add_argument("out", type=Path)
    args = parser.parse_args()
    metadata = MODELS[args.engine]
    weights = args.model_path / metadata["weights"]
    tokenizer_file = args.model_path / "tokenizer.json"
    verify(weights, metadata["weights_sha256"])
    verify(tokenizer_file, metadata["tokenizer_sha256"])
    items = json.loads(args.private_input.read_text())
    before = perf_counter()
    loader = load_static if args.engine == "static" else load_e5
    encoder, dims = loader(weights, Tokenizer.from_file(str(tokenizer_file)))
    output = {
        **metadata, "numpy": version("numpy"), "tokenizers": version("tokenizers"),
        "load_ms": round((perf_counter() - before) * 1000),
        "bytes": weights.stat().st_size + tokenizer_file.stat().st_size,
        "costs": [], "rankings": [],
    }
    if args.engine == "e5":
        output["onnxruntime"] = version("onnxruntime")
    for item in items:
        rankings, cost = run(encoder, dims, item)
        output["rankings"].extend(rankings)
        output["costs"].append(cost)
        print(cost, flush=True)
    if len(output["rankings"]) != 156 * len(dims):
        raise ValueError("Incomplete positive-query rankings")
    output["peak_rss_kib_linux"] = getrusage(RUSAGE_SELF).ru_maxrss
    args.out.write_text(json.dumps(output, indent=2) + "\n")


if __name__ == "__main__":
    main()
