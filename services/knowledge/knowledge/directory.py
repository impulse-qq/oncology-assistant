"""Validate the same compact format as the desktop and sign exact UTF-8 bytes."""

import base64
import json
from datetime import UTC, date, datetime
from pathlib import Path
from typing import Annotated, Literal

from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.asymmetric.utils import decode_dss_signature
from pydantic import BaseModel, ConfigDict, Field, StringConstraints, model_validator

from .db import fingerprint

PMID = Annotated[str, StringConstraints(pattern=r"^[1-9][0-9]{0,11}$")]
Study = Annotated[str, StringConstraints(pattern=r"^NCT[0-9]{8}$")]
Source = Annotated[str, StringConstraints(pattern=r"^https://[^\s]+$", max_length=4096)]
Acronym = Annotated[str, StringConstraints(min_length=1, max_length=100)]
Role = Literal["primary", "subgroup", "followup", "secondary", "other"]


class Record(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)


class Sources(Record):
    registry: list[Source] = Field(min_length=1, max_length=60)
    index: Source


class Directory(Record):
    format: Literal["trial-directory/example-v1", "trial-directory/v1"]
    date_utc: date
    sources: Sources
    columns: dict[str, list[str]]
    studies: list[tuple[Study, Acronym | None]] = Field(min_length=1, max_length=20000)
    registry: list[tuple[Study, PMID, Literal["RESULT", "DERIVED", "BACKGROUND"]]] = (
        Field(max_length=80000)
    )
    index: list[tuple[PMID, Study]] = Field(max_length=80000)

    @model_validator(mode="after")
    def integrity(self):
        if self.columns != {
            "studies": ["nct", "acronym"],
            "registry": ["nct", "pmid", "role"],
            "index": ["pmid", "nct"],
        }:
            raise ValueError("Unexpected directory columns")
        ids = {k for k, _ in self.studies}
        if len(ids) != len(self.studies) or any(
            len(set(rows)) != len(rows) for rows in [self.registry, self.index]
        ):
            raise ValueError("Duplicate rows in directory")
        if any(k not in ids for k, _, _ in self.registry) or any(
            k not in ids for _, k in self.index
        ):
            raise ValueError("Unknown trial reference")
        return self


def sign_release(
    db,
    *,
    file: Path,
    key: Path,
    release: int,
    scope: str,
    license_note: str,
    revoked: list[str],
):
    import re

    if file.stat().st_size > 4 * 1024 * 1024:
        raise ValueError("Directory exceeds 4 MiB")
    content = file.read_bytes().decode("utf-8")
    directory = Directory.model_validate_json(content)
    today = datetime.now(UTC).date()
    digest = fingerprint(content)
    if (
        directory.date_utc > today
        or not 1 <= len(scope) <= 500
        or not 1 <= len(license_note) <= 500
        or not 1 <= release < 2**53
        or not all(re.fullmatch("[0-9a-f]{64}", s) for s in revoked)
    ):
        raise ValueError("Invalid release metadata")
    private = serialization.load_pem_private_key(key.read_bytes(), password=None)
    if not isinstance(private, ec.EllipticCurvePrivateKey) or not isinstance(
        private.curve, ec.SECP256R1
    ):
        raise TypeError("Use a P-256 signing key")
    db.execute("LOCK TABLE oa.releases IN EXCLUSIVE MODE")
    last = db.execute(
        "SELECT release,manifest FROM oa.releases ORDER BY release DESC LIMIT 1"
    ).fetchone()
    tombstones = set(revoked)
    if last:
        if release <= last["release"]:
            raise ValueError("Release must increase")
        tombstones.update(json.loads(last["manifest"])["revoked"])
    if digest in tombstones or len(tombstones) > 1000:
        raise ValueError("Invalid revocation list")
    manifest = json.dumps(
        {
            "version": 1,
            "release": release,
            "issued": today.isoformat(),
            "sha256": digest,
            "scope": scope,
            "license": license_note,
            "studies": len(directory.studies),
            "registry": len(directory.registry),
            "index": len(directory.index),
            "revoked": sorted(tombstones),
        },
        sort_keys=True,
        separators=(",", ":"),
        ensure_ascii=False,
    )
    r, s = decode_dss_signature(
        private.sign(manifest.encode(), ec.ECDSA(hashes.SHA256()))
    )
    signature = base64.b64encode(r.to_bytes(32, "big") + s.to_bytes(32, "big")).decode()
    db.execute(
        "INSERT INTO oa.releases(release,digest,manifest,signature,content) VALUES(%s,%s,%s,%s,%s)",
        (release, digest, manifest, signature, content),
    )
    pub = private.public_key().public_bytes(
        serialization.Encoding.DER, serialization.PublicFormat.SubjectPublicKeyInfo
    )
    return {
        "release": release,
        "digest": digest,
        "public_key": base64.b64encode(pub).decode(),
    }
