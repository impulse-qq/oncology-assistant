"""Replay public evaluation prompts inside the local offline inference sandbox."""
import argparse
import json
from pathlib import Path
from ablate import MODEL, SYSTEM, run


def packets(path):
    data = json.loads(path.read_text())
    if len(data) not in (24, 48, 56):
        raise ValueError("Expected the 24 ranked, 48 single-excerpt or 56 joint tasks")
    for row in data:
        key = row["id"]
        if "skip" in row:
            print(key, row["skip"])
            continue
        body = row["body"]
        if not all(c.isalnum() or c == "-" for c in key):
            raise ValueError(key)
        if body != dict(model=MODEL, stream=False, messages=[
            dict(role="system", content=SYSTEM), dict(role="user", content=body["messages"][1]["content"])
        ]):
            raise ValueError(key)
        if key.startswith("K"):
            body.update(temperature=0, seed=7, max_tokens=512)
        yield key, body


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("packets", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--dry", action="store_true")
    args = parser.parse_args()
    run(args.output, args.dry, packets(args.packets))
