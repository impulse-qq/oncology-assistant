"""Compare identical candidate rows without publishing, connecting to a DB or calling a model."""

import argparse
import json
import os
import subprocess
import sys
from pathlib import Path
from tempfile import TemporaryDirectory

from knowledge.db import fingerprint
from knowledge.packet import Packet, compact, validate
from knowledge.screen import gate


def compare(raw):
    packet = Packet.model_validate(raw["packet"])
    answer = validate(packet, raw["reply"])
    if packet.task != "facts" or len(packet.units) != 1:
        raise ValueError("One facts unit is required")
    unit = packet.units[0]
    rows = answer.units[0].rows
    if not rows:
        return {"result": "empty", "replayedCalls": 0}
    # The graph has no sentence offsets. Retain each original row as a separate
    # sidecar, even if several spans have the same subject, predicate and object.
    ledger = []
    for row in rows:
        state, reason = gate(packet, unit, row)
        offset = unit.text.find(row.span)
        unique = offset >= 0 and offset == unit.text.rfind(row.span)
        start = len(unit.text[:offset].encode("utf-16-le")) // 2 if unique else None
        ledger.append(
            {
                "triple": [row.subject, row.predicate, row.object],
                "unit": unit.id,
                "startUTF16": start,
                "endUTF16": start + len(row.span.encode("utf-16-le")) // 2
                if unique
                else None,
                "directGate": state,
                "reason": reason,
            }
        )
    bundle = compact(
        {
            "packet": packet.wire(),
            "reply": answer.model_dump(by_alias=True, exclude_none=True),
        }
    )
    with TemporaryDirectory() as tmp:
        env = {
            "PATH": os.defpath,
            "HOME": tmp,
            "TMPDIR": tmp,
            "PYTHONPATH": str(Path(__file__).resolve().parents[1]),
            "OPENBLAS_NUM_THREADS": "1",
            "OMP_NUM_THREADS": "1",
            "LANG": "C.UTF-8",
        }
        subprocess.run(
            [sys.executable, "-B", "-P", "-m", "study_lab.runner"],
            check=True,
            cwd=tmp,
            env=env,
            input=bundle.encode(),
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            timeout=90,
        )
        review = json.loads(Path(tmp, "summary.json").read_text(encoding="utf-8"))
    received = {
        (r["subject"], r["predicate"], r["object"]): r for r in review.pop("relations")
    }
    restored = answer.model_dump(by_alias=True, exclude_none=True)
    for row, sidecar in zip(ledger, restored["units"][0]["rows"], strict=True):
        item = received[tuple(row["triple"])]
        row["annotations"] = item["annotations"]
        for part in ("subject", "predicate", "object"):
            sidecar[part] = item[part]
    checked = validate(packet, restored)
    for row, record in zip(ledger, checked.units[0].rows, strict=True):
        row["afterRDFGate"], row["afterRDFReason"] = gate(packet, unit, record)
    return {
        "result": "replay_only",
        "release": packet.release,
        "inputHash": fingerprint(bundle),
        "sourceHash": fingerprint(unit.text),
        "adapter": review,
        "candidates": ledger,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("input", type=Path)
    args = parser.parse_args()
    try:
        with args.input.open("rb") as f:
            data = f.read(262145)
        if len(data) > 262144:
            raise ValueError("Oversized input")
        print(json.dumps(compare(json.loads(data)), indent=2))
    except (
        OSError,
        ValueError,
        KeyError,
        IndexError,
        TypeError,
        subprocess.SubprocessError,
    ):
        parser.error(
            "No result. Check the lab environment, single-unit manifest, evidence, shape and provenance checks."
        )


if __name__ == "__main__":
    main()
