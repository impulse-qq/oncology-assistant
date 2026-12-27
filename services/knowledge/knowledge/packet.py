"""Wire contract for explicitly scoped, one-call review jobs."""

import json
from typing import Annotated, Literal
from uuid import UUID

from pydantic import Field, StringConstraints, model_validator

from .db import fingerprint
from .directory import Record, Role

POLICY = "oa-research/3"
UUIDField = Annotated[UUID, Field(strict=False)]
Digest = Annotated[str, StringConstraints(pattern=r"^[a-f0-9]{64}$")]
Label = Annotated[
    str, StringConstraints(min_length=1, max_length=100, pattern=r"^[^\p{Cc}\p{Cf}]+$")
]
Category = Literal["Project", "Study", "Intervention", "Endpoint", "Population", "Term"]
NodeType = Category | Literal["Report", "Status", "Result"]
UnitId = Annotated[str, StringConstraints(pattern=r"^S[1-4]$")]
Doc = Annotated[str, StringConstraints(pattern=r"^D[1-4]$")]
Task = Literal["catalog", "facts"]
Span = Annotated[str, StringConstraints(min_length=2, max_length=850)]


def compact(value):
    return json.dumps(value, ensure_ascii=False, separators=(",", ":"), allow_nan=False)


class Unit(Record):
    id: UnitId
    doc: Doc
    kind: Literal["abstract", "pdf", "ocr"]
    text: str = Field(min_length=4, max_length=850)


class Node(Record):
    id: Label
    type: NodeType
    name: Label


class Shape(Record):
    id: Label
    # 'from' is a Python keyword. Always serialize the original wire key.
    source: NodeType = Field(alias="from")
    to: NodeType
    name: Label


BUILTINS = [
    ("MENTIONS", "Mentions a study identifier", "Report", "Study"),
    ("REPORTS", "Reports an analysis of the study", "Report", "Study"),
    ("INCLUDES", "Project includes this study", "Project", "Study"),
    ("EVALUATED", "Study actually evaluated the intervention", "Study", "Intervention"),
    ("PRIMARY_RESULT", "Primary endpoint result", "Study", "Result"),
    ("PROJECT_STATUS", "Explicit status of this project", "Project", "Status"),
]


def recipe(nodes, shapes):
    return fingerprint(
        compact(
            [
                POLICY,
                "page-utf16/1",
                "extract/1",
                "oncology-terms/1",
                nodes,
                shapes,
            ]
        )
    )


class Packet(Record):
    version: Literal[1]
    task: Task
    release: Digest
    nodes: list[Node] = Field(max_length=64)
    shapes: list[Shape] = Field(max_length=16)
    units: list[Unit] = Field(min_length=1, max_length=4)

    def wire(self):
        return self.model_dump(mode="json", by_alias=True, exclude_none=True)

    @model_validator(mode="after")
    def verify(self):
        wire = self.wire()
        if self.release != recipe(wire["nodes"], wire["shapes"]):
            raise ValueError("Unrecognized vocabulary release")
        for index, unit in enumerate(self.units, 1):
            if unit.id != f"S{index}" or not unit.text.strip() or "\0" in unit.text:
                raise ValueError("Unit manifest is incomplete")
        if self.task == "catalog":
            if self.nodes or self.shapes:
                raise ValueError("Cannot publish definitions during proposal")
            return self
        docs = list(dict.fromkeys(u.doc for u in self.units))
        if docs != [f"D{i + 1}" for i in range(len(docs))]:
            raise ValueError("Invalid document identifiers")
        reserved = {d: ("Report", f"Document {i + 1}") for i, d in enumerate(docs)}
        if any(n.type == "Study" for n in self.nodes):
            reserved["MISSED"] = ("Result", "Primary endpoint not met")
        if any(n.type == "Project" for n in self.nodes):
            reserved["TERMINATED"] = ("Status", "Project terminated")
        n = 0
        for node in self.nodes:
            if node.id in reserved:
                if (node.type, node.name) != reserved.pop(node.id):
                    raise ValueError("Wrong type or label for fixed node")
                continue
            n += 1
            if (
                node.id != f"E{n}"
                or node.type in {"Report", "Result", "Status"}
                or not any(node.name in u.text for u in self.units)
            ):
                raise ValueError("Unsupported entity")
        if reserved:
            raise ValueError("Missing required node")
        if [
            (s.id, s.name, s.source, s.to) for s in self.shapes[: len(BUILTINS)]
        ] != BUILTINS:
            raise ValueError("Missing or modified core shapes")
        for i, s in enumerate(self.shapes[len(BUILTINS) :], 1):
            if (
                s.id != f"R{i}"
                or {s.source, s.to} & {"Report", "Status", "Result"}
                or not any(s.name in u.text for u in self.units)
            ):
                raise ValueError("Unsupported relation")
        return self


class Concept(Record):
    kind: Literal["concept"]
    type: Category
    name: Label
    alias: str | None = Field(None, min_length=2, max_length=160)
    span: Span


class Predicate(Record):
    kind: Literal["predicate"]
    name: Label
    source: Category = Field(alias="from")
    to: Category
    span: Span


class Analysis(Record):
    arm: str = Field(max_length=240)
    comparison: str = Field(max_length=240)
    population: str = Field(max_length=240)
    denominator: int | None = Field(None, gt=0, le=1_000_000_000)
    unit: str = Field(max_length=60)
    timepoint: str = Field(max_length=120)
    endpoint: str = Field(max_length=240)


class Fact(Record):
    kind: Literal["fact"]
    subject: Label
    predicate: Label
    object: Label
    span: Span
    role: Role | None = None
    analysis: Analysis | None = None


Claim = Annotated[Concept | Predicate | Fact, Field(discriminator="kind")]


class Processed(Record):
    id: UnitId
    complete: bool
    rows: list[Claim] = Field(max_length=48)


class Response(Record):
    version: Literal[1]
    task: Task
    release: Digest
    units: list[Processed] = Field(min_length=1, max_length=4)


def validate(packet: Packet, raw):
    """Independent validation with explicit domain/range and nonempty scope."""
    reply = Response.model_validate(raw)
    if (
        reply.release != packet.release
        or reply.task != packet.task
        or len(reply.units) != len(packet.units)
    ):
        raise ValueError("Wrong release, task, or units")
    units = {u.id: u for u in packet.units}
    nodes = {n.id: n for n in packet.nodes}
    shapes = {s.id: s for s in packet.shapes}
    seen = set()
    for part in reply.units:
        unit = units.pop(part.id, None)
        if not unit or not part.complete:
            raise ValueError("Missing or unprocessed unit")
        for row in part.rows:
            key = (part.id, compact(row.model_dump(by_alias=True, exclude_none=True)))
            if (
                key in seen
                or len(seen) >= 48
                or (row.kind == "fact") != (packet.task == "facts")
            ):
                raise ValueError("Duplicate, mixed or excessive output")
            seen.add(key)
            if row.span.strip() != row.span or "\0" in row.span:
                raise ValueError("Invalid quote")
            if not isinstance(row, Fact):
                continue
            s, o, p = (
                nodes.get(row.subject),
                nodes.get(row.object),
                shapes.get(row.predicate),
            )
            if (
                not s
                or not o
                or not p
                or s is o
                or s.type != p.source
                or o.type != p.to
                or (s.type == "Report" and s.id != unit.doc)
                or (not row.role if p.id == "REPORTS" else (row.analysis or row.role))
            ):
                raise ValueError("Untyped or out-of-scope claim")
    if units:
        raise ValueError("Partial response")
    return reply
