"""Combine two desktop reading exercises for independent, local review.

Supply the original local review HTML plus the private document.mjs and
packets.mjs outputs. No text, ratings or page images are uploaded.
"""
from collections import Counter
from hashlib import sha256
import argparse
import json
from pathlib import Path
import re

ROOT = Path(__file__).resolve().parent
TEMPLATE = ROOT.parent / "assessment.html"


def make(baseline, material, checked, dest):
    original = re.search(r'<script type="application/json" id="packet">(.*?)</script>',
                         baseline.read_text(), flags=re.S)
    if not original:
        raise ValueError("Expected a local PDF review")
    data = json.loads(original[1])
    pdfs = json.loads((ROOT.parent / "holdout/pdf.json").read_text())["pdfs"]
    for pmc, pdf in pdfs.items():
        path = dest.parent / "PDF原文" / (pmc + ".pdf")
        if sha256(path.read_bytes()).hexdigest() != pdf["sha256"]:
            raise ValueError(f"Unexpected local source {pmc}")
    cards, first, second = {}, Counter(), Counter()

    def add(target, card, count=1):
        card_id = sha256(json.dumps(card, sort_keys=True).encode()).hexdigest()[:16]
        if cards.setdefault(card_id, card) != card:
            raise ValueError("Card ID conflict")
        target[card_id] += count

    for key, value in data["cards"].items():
        if value["kind"] == "finding":
            add(first, value, data["counts"]["pdf"][key])
    rows = {r["id"] + "-" + r["language"]: r for r in json.loads(material.read_text())}
    for run in json.loads(checked.read_text()):
        if not run["id"].startswith("H"):
            continue
        row = rows[run["id"]]
        for item in run["items"]:
            suggestion = item.get("suggestion") or {}
            if not suggestion.get("reason"):
                continue
            pmc = item["paper"]
            snippet = next(v for v in row["materials"][pmc]
                           if v["source"]["quote"] == item["text"] and v["source"]["page"] == item["page"])
            if item["text"] not in snippet["context"]:
                raise ValueError("Original text mismatch")
            add(second, dict(kind="finding", question=row["query"], claim=suggestion["reason"],
                             quote=item["text"], source=pmc, page=item["page"], excerpt=snippet["context"]))
    if sum(first.values()) != 21 or not second:
        raise ValueError("Missing review items")
    data.update(cards=dict(sorted(cards.items())), counts={"before": first, "after": second}, query=(
        "本次仅比较已能定位的非空解读。两套程序使用同一批 PDF 和本机模型，选段和提问方式有差异。"
        "本页未提供评审答案。先按所列原句判断，再查看上下文与原页。未定位、留空及格式错误另行统计。"
        "同一陈述可能重复出现，统计按出现次数还原。"
    ))
    data.pop("revision", None)
    data["revision"] = sha256(json.dumps(data, sort_keys=True).encode()).hexdigest()
    payload = json.dumps(data, ensure_ascii=False).replace("<", "\\u003c")
    html = (TEMPLATE.read_text()
            .replace("PDF 安装版", "PDF 复核")
            .replace('const methods={desktop:', 'const methods={before:"原有精读",after:"知识库对话",desktop:')
            .replace("独立复核</h1>", "原文解读对照</h1>")
            .replace("模型引用的原句", "待核对的原句")
            .replace("PDF 引用与缺证", "PDF 逐句核对")
            .replace("相同内容只需核一次。", "当前只评有出处的解读。")
            .replace("pdf-review-filled.csv", "dialogue-review-filled.csv")
            .replace("oncology-pdf-review.json", "dialogue-review.json")
            .replace("context=0,assertion=0", "context=0,related=0")
            .replace('if(label==="assertion")assertion+=n;', "")
            .replace('if(label==="direct")direct+=n;',
                     'if(label==="direct"){direct+=n;if(responses.get(id).responsive==="yes")related+=n;}')
            .replace(',"未定位","缺证栏中有断言"', ',"原句支持且切题"')
            .replace("fraction(direct+context),missing,assertion", "fraction(direct+context),fraction(related)")
            .replace("未能定位的引文另计。", "未定位与缺失回复另计。")
            .replace("分母为模型在陈述栏返回的条数，包括未能定位的引文。", "分母仅包含成功定位并返回解读的条数。")
            .replace('"__PRIVATE_DATA__"', payload))
    if dest.exists() and dest.read_text() != html:
        raise FileExistsError("Use a new path to keep earlier reviews intact")
    dest.write_text(html)
    print("cards", len(cards), "occurrences", sum(first.values()), sum(second.values()))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for field in ("baseline", "material", "checked", "dest"):
        parser.add_argument(field, type=Path)
    args = parser.parse_args()
    make(**vars(args))
