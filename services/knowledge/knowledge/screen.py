"""Defense in depth. These gates concern a selected excerpt, never an entire paper."""

import re
from uuid import uuid5

from .packet import Concept, Fact, Packet, Response

DENY = r"未(?:被)?(?:纳入|研究|入组|采用|评估|评价|使用|包含)|没有(?:评估|纳入)|不(?:包含|包括|纳入)|排除在|\b(?:excluded|not (?:included|studied|evaluated|tested|given)|did not (?:include|evaluate|test))\b"
DIRECT = r"评估了?|比较了|接受了|使用了|评价了?|测试了|\b(?:compared|received|evaluated|tested|administered|assigned to)\b"
LIMIT = r"计划|方案|拟(?:将|用|对)|将(?:在|于|对)|预计|背景|文献|可能|假设|否认|未确认|尚未|未终止|\b(?:background|reference[s]?|planned|protocol|previously|prior studies|will|would|may|might|intends?|possible|uncertain|hypothes\w+|not terminated|has not been|could|never|not yet)\b"
CUES = {
    "EVALUATED": DIRECT,
    "INCLUDES": r"包含|包括|纳入研究|\b(?:included|includes|comprises|comprised)\b",
    "REPORTS": r"结果|报告|二次分析|亚组分析|\b(?:we (?:report|analy[sz]ed|present)|(?:primary|secondary|subgroup|final) (?:analysis|results)|results (?:from|of)|follow.up analysis)\b",
    "PRIMARY_RESULT": r"未(?:能)?(?:达到|达成|满足)(?:预设(?:的)?)?(?:主要|首要|主)终点|\b(?:did not meet|failed to meet|missed) (?:its |the )?primary (?:end ?point|objective)|primary end ?point (?:was )?not met\b",
    "PROJECT_STATUS": r"项目.{0,32}(?:已(?:经)?(?:正式)?终止|宣布终止)|(?:终止了|已终止)项目|\b(?:project|program)\b.{0,30}\b(?:was |has been )terminated\b",
}


def contains(text, name):
    left = r"(?<![a-zA-Z0-9_-])" if name[0].isascii() and name[0].isalnum() else ""
    right = r"(?![a-zA-Z0-9_-])" if name[-1].isascii() and name[-1].isalnum() else ""
    return re.search(left + re.escape(name) + right, text) is not None


def sentences(text):
    return [
        s.strip() for s in re.split(r"(?<=[。！？!?])|(?<=\.)\s+|\n", text) if s.strip()
    ]


def gate(packet: Packet, unit, row):
    span = row.span
    if span not in unit.text:
        return "HOLD", "unlocated"
    if unit.text.find(span) != unit.text.rfind(span):
        return "HOLD", "ambiguous"
    sentence = next((s for s in sentences(unit.text) if span in s), None)
    if sentence is None:
        return "HOLD", "ambiguous"
    if not isinstance(row, Fact):
        if not contains(span, row.name) or (
            isinstance(row, Concept)
            and row.alias
            and (not contains(span, row.alias) or row.alias == row.name)
        ):
            return "HOLD", "missingName"
        return "EXPERT", "definition" if isinstance(row, Concept) else "custom"
    s, t = (
        next(n for n in packet.nodes if n.id == i) for i in (row.subject, row.object)
    )
    for n in [s, t]:
        if n.type in ("Report", "Result", "Status"):
            continue
        if not contains(span, n.name):
            return "HOLD", "missingName"
        if row.predicate != "MENTIONS" and any(
            a.id != n.id
            and (a.name == n.name or a.type == n.type and contains(sentence, a.name))
            for a in packet.nodes
        ):
            return "HOLD", "ambiguous"
    if row.predicate == "MENTIONS":
        return "EXPERT", "identified"
    if row.predicate == "EVALUATED":
        candidates = [
            part
            for u in packet.units
            for part in sentences(u.text)
            if contains(part, s.name) and contains(part, t.name)
        ]
        no = any(re.search(DENY, c, re.IGNORECASE) for c in candidates)
        yes = any(
            re.search(DIRECT, c, re.IGNORECASE)
            and not re.search(DENY + "|" + LIMIT, c, re.IGNORECASE)
            for c in candidates
        )
        if no and yes:
            return "HOLD", "conflict"
        if re.search(DENY, sentence, re.IGNORECASE):
            return "REJECT", "exclusion"
        if no:
            return "HOLD", "conflict"
    if re.search(DENY + "|" + LIMIT, sentence, re.IGNORECASE):
        return "HOLD", "indirect"
    if row.analysis:
        fields = row.analysis.model_dump()
        if bool(row.analysis.denominator) != bool(row.analysis.unit) or any(
            v and not contains(span, str(v)) for v in fields.values()
        ):
            return "HOLD", "qualifiers"
    cue = CUES.get(row.predicate)
    if cue and not re.search(cue, span, re.IGNORECASE):
        return "HOLD", "indirect"
    if not cue and not contains(
        span, next(shape.name for shape in packet.shapes if shape.id == row.predicate)
    ):
        return "HOLD", "missingName"
    return "EXPERT", "human"


def screen(job, packet: Packet, reply: Response):
    units = {u.id: u for u in packet.units}
    out = []
    for answer in reply.units:
        for i, row in enumerate(answer.rows):
            state, reason = gate(packet, units[answer.id], row)
            out.append(
                {
                    "id": str(uuid5(job, f"{answer.id}-{i}")),
                    "unit": answer.id,
                    "position": i,
                    "gate": state,
                    "reason": reason,
                }
            )
    return out
