"""Defense in depth. These gates concern a selected excerpt, never an entire paper."""

import re
from uuid import uuid5

from .packet import Concept, Fact, Packet, Response

# Keep literal cues synchronized with the desktop decision policy. A worker
# only sees permitted excerpts and cannot verify the surrounding PDF.
DENY = r"未(?:被|实际|正式|直接)?(?:纳入|入组|研究|采用|评价|评估|使用|包含)|(?:未|没有)对[^，。！？；\n]{1,44}(?:进行)?(?:评估|评价|研究|测试)|排除在|没有(?:实际|正式)?(?:评估|纳入|研究|测试|使用)|不(?:包含|包括|纳入)|\b(?:excluded|(?:not|never|(?:did|is|was|were|has|have)n['’]t) (?:(?:actually|formally|directly|been) ){0,2}(?:include[ds]?|studied|evaluate[ds]?|assess(?:ed)?|administer(?:ed)?|given|receive[ds]?|test(?:ed)?|compare[ds]?))\b"
DIRECT = r"(?:实际)?(?:比较了|评估了?|评价了?|使用了|测试了|接受了)|\b(?:evaluated|tested|compared|received|administered|assigned to)\b"
CONDITIONAL = r"[?？]|是否|能否|如果|假如|若|并非|否认|尚未|疑似|可能|假设|尚不清楚|不能|无法|未(?:确认|证实|证明|明确)|没有证据|无证据|不一定|据称|不代表|\b(?:if|whether|unless|may|might|possible|potentially|unknown|uncertain|unclear|hypothes\w+|unconfirmed|unverified|no evidence|cannot|could|not yet|not excluded)\b"
NEGATIVE = r"并未|没有|不是|不含|未被|未能|未终止|未达到|未纳入|不包括|不包含|并不|\b(?:no|not|neither|nor|never|without|(?:is|are|was|were|did|does|do|has|have|had|ca|could|would|should)n['’]t)\b"
PLANNED = r"计划|拟(?:将|用|对|纳入|进行)|将(?:在|对|于|进行|评估)|预计|方案设计|\b(?:protocol|proposed|planned|will|would|intends?|aims? to|is designed to|ongoing)\b"
BACKGROUND = r"背景|既往(?:文献|研究)|参考文献|\b(?:background|references?|previous(?:ly)?|prior studies|cited)\b"
ACHIEVED = r"(?:达到|达成|满足)了?(?:预设(?:的)?)?(?:主要|首要|主)(?:研究)?终点|(?:主要|首要|主)终点.{0,5}已(?:达|满足)|\bmet (?:its |the |our )?(?:prespecified )?primary (?:end ?point|objective)\b|\bprimary end ?point was met\b"
ONGOING = r"(?:未|没有|否认|尚未)(?:被|宣布|正式)?终止|仍在(?:进行|继续)|\b(?:not (?:been )?terminated|is ongoing|still active|continues)\b"
ABSENT = r"不(?:包含|包括|纳入)|未(?:纳入|包含)|\b(?:not (?:include[ds]?|part of|in)|excluded)\b"

CUES = {
    "EVALUATED": DIRECT,
    "INCLUDES": r"包括|包含|纳入研究|\b(?:included?|includes|comprises|comprised)\b",
    "REPORTS": r"(?:本|该)(?:文|研究|试验|分析).{0,32}(?:报告|分析|结果)|(?:亚组分析|二次分析|随访结果|主要结果)|\b(?:we (?:report|analyzed|analysed|present)|(?:primary|secondary|subgroup|interim|final) (?:analysis|results)|results (?:from|of)|follow.up analysis)\b",
    "PRIMARY_RESULT": r"未(?:能)?(?:达到|达成|满足)(?:预设(?:的)?)?(?:主要|首要|主)(?:研究)?终点|(?:主要|首要|主)终点.{0,10}未(?:达|满足)|\b(?:did not meet|failed to meet|missed) (?:its |the |our )?(?:prespecified )?primary (?:end ?point|objective)|primary end ?point (?:was )?not met\b",
    "PROJECT_STATUS": r"项目.{0,32}(?:已(?:经)?(?:正式)?终止|宣布终止)|(?:已终止|终止了)项目|\b(?:project|program)\b.{0,30}\b(?:was |has been )terminated\b",
}


# Same token boundaries as the desktop. Chinese text may adjoin a code.
PART = r"[0-9A-Za-z_À-ÖØ-öø-ɏ\u0300-\u036f\u0370-\u052f]"
DASH = r"[-‐‑‒–—−]"
DECIMAL = r"[.,·]"
JOINED = re.compile(rf"(?:{PART}{DASH}{PART}|[0-9]{DECIMAL}[0-9])")


def splits_token(text, at):
    if not 0 < at < len(text):
        return False
    return bool(
        re.fullmatch(PART, text[at - 1])
        and re.fullmatch(PART, text[at])
        or (at >= 2 and JOINED.match(text, at - 2))
        or JOINED.match(text, at - 1)
    )


def complete_name(text, start, stop):
    return not (
        splits_token(text, start)
        or splits_token(text, stop)
        or re.fullmatch(DASH + PART, text[max(0, start - 1) : start + 1])
        or re.fullmatch(PART + DASH, text[stop - 1 : stop + 1])
    )


def contains(text, name):
    if not name:
        return False
    start = text.find(name)
    while start >= 0:
        if complete_name(text, start, start + len(name)):
            return True
        start = text.find(name, start + 1)
    return False


def mark_name(text, name):
    return re.sub(
        re.escape(name),
        lambda m: "\x00" if complete_name(text, *m.span()) else m[0],
        text,
    )


def sentences(text):
    return [
        s.strip() for s in re.split(r"(?<=[。！？!?])|(?<=\.)\s+|\n", text) if s.strip()
    ]


def match(pattern, text):
    return re.search(pattern, text, re.IGNORECASE) is not None


def uncertain(text, predicate):
    if match(CONDITIONAL, text):
        return True
    if predicate == "PRIMARY_RESULT":
        text = re.sub(CUES["PRIMARY_RESULT"], "", text, count=1, flags=re.IGNORECASE)
    return match(NEGATIVE, text)


def conflict(packet, predicate, source, target, sentence):
    if predicate not in ("INCLUDES", "EVALUATED", "PROJECT_STATUS", "PRIMARY_RESULT"):
        return False
    paired = predicate in ("INCLUDES", "EVALUATED")
    parts = [
        s
        for u in packet.units
        for s in sentences(u.text)
        if contains(s, source) and (not paired or contains(s, target))
    ]
    if predicate == "PRIMARY_RESULT":
        return any(
            match(ACHIEVED, s) and not match(CUES["PRIMARY_RESULT"], s) for s in parts
        )
    if predicate == "PROJECT_STATUS":
        return any(match(ONGOING, s) for s in parts)
    if predicate == "INCLUDES":
        return any(match(ABSENT, s) for s in parts)
    no = match(DENY, sentence) or any(match(DENY, s) for s in parts)
    yes = any(
        match(DIRECT, s)
        and not any(match(x, s) for x in (DENY, PLANNED, BACKGROUND))
        and not uncertain(s, predicate)
        for s in parts
    )
    return no and (yes or not match(DENY, sentence))


def count_matches(text, number, unit):
    if not unit or not contains(text, unit):
        return False
    marked = mark_name(text, unit)
    for m in re.finditer(r"[0-9]+", marked):
        if m[0] != str(number):
            continue
        before = marked[: m.start()]
        if re.search(r"[\w.+–−-]$|[0-9][,，]\s*$|[<>≤≥~≈] *$", before, re.ASCII):
            continue
        after = marked[m.end() :]
        if match(
            r"^\s*(?:(?:eligible|enrolled|evaluable|treated|randomi[sz]ed|assessable|participating)\s+|[名例位份个只人]\s*)?\x00",
            after,
        ):
            return True
        if match(r"\x00\s*\(?\s*n\s*=\s*$", before) and not match(
            r"^(?:[0-9a-z%]|[.,，][0-9])", after
        ):
            return True
    return False


def gate(packet: Packet, unit, row):
    span = row.span
    if span not in unit.text:
        return "HOLD", "unlocated"
    start = unit.text.find(span)
    if start != unit.text.rfind(span):
        return "HOLD", "ambiguous"
    if splits_token(unit.text, start) or splits_token(unit.text, start + len(span)):
        return "HOLD", "qualifiers"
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
        if (
            isinstance(row, Concept)
            and row.alias
            and match(r"^(?:and|or|to)(?:[ -]|$)", row.alias)
        ):
            return "HOLD", "qualifiers"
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
    if match(CONDITIONAL, sentence):
        return "HOLD", "indirect"
    if conflict(packet, row.predicate, s.name, t.name, sentence):
        return "HOLD", "conflict"
    if row.predicate == "EVALUATED" and match(DENY, sentence):
        return "REJECT", "exclusion"
    if any(match(x, sentence) for x in (DENY, PLANNED, BACKGROUND)) or uncertain(
        sentence, row.predicate
    ):
        return "HOLD", "indirect"
    if row.predicate == "PROJECT_STATUS":
        status = mark_name(span, s.name)
        if not match(
            r"(?:项目\s*\x00|\x00\s*项目)\s*(?:已(?:经)?(?:正式)?终止|宣布终止)|(?:终止了|已终止)\s*项目\s*\x00|(?:\b(?:project|program)\s+\x00|\x00\s+(?:project|program))\s+(?:was|has been)\s+(?:officially )?terminated\b",
            status,
        ) or match(CUES["PRIMARY_RESULT"], sentence):
            return "HOLD", "indirect"
        return "EXPERT", "human"
    if (
        row.analysis
        and row.analysis.denominator
        and not count_matches(span, row.analysis.denominator, row.analysis.unit)
    ):
        return "HOLD", "qualifiers"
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
