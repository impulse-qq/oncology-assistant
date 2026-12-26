"""Count PDF evidence coverage from the released desktop observations.

Locating a quote on the specified page, answering the question and supporting
the claim are three independent checks. Only the counts can be reconstructed
without the PDF text, raw model responses and the original passage selection.
"""

import json
import re
from collections import Counter
from hashlib import sha256
from statistics import median

from controls import ROOT
from score import check, read


def counts(rows):
    protocol = read(ROOT / "holdout/pdf.json")
    plans, pdfs = protocol["plan"], protocol["pdfs"]
    cases = {entry["id"]: entry for entry in read(ROOT / "holdout/cases.json")}
    expected = {f"{ident}-{lang}" for ident in cases for lang in ("en", "zh")}
    check(plans.keys() == cases.keys(), "PDF study questions differ")
    check(len(rows) == len(expected) and {r["id"] for r in rows} == expected,
          "Duplicate or missing PDF question")
    result, times = Counter(), []
    for row in rows:
        key = row["id"]
        task = key.split("-")[0]
        item, plan = cases[task], plans[task]
        papers = set(plan["papers"])
        check(papers <= pdfs.keys() and set(item["targets"]) == plan["target_pages"].keys(), key)
        targets = {(name.split(":")[0], page) for name, page in plan["target_pages"].items()}
        check(not targets or papers == {p for p, _ in targets}, key)
        check(all(1 <= page <= pdfs[p]["pages"] for p, page in targets), key)
        parts = {source: (paper, page) for source, paper, page in row["passages"]}
        check(len(parts) == len(row["passages"]), "Duplicate evidence " + key)
        check(all(n <= 3 for n in Counter(p for p, _ in parts.values()).values()), key)
        for source, (paper, page) in parts.items():
            check(re.fullmatch(r"E[1-9]\d*", source) and paper in papers
                  and 1 <= page <= pdfs[paper]["pages"], key)
        result["attempts"] += 1
        result["answerable" if targets else "insufficient"] += 1
        state = row["status"]
        check(state in {"not_sent", "timeout", "length", "format", "ok"}, key)
        result[state] += 1
        keys = {"id", "passages", "status"}
        if state == "not_sent":
            check(not parts and set(row) == keys, key)
            result["answerable_not_sent" if targets else "insufficient_not_sent"] += 1
            continue
        keys.update(("request", "elapsed_ms"))
        check(parts and re.fullmatch("[a-f0-9]{64}", row["request"]), key)
        check(row["elapsed_ms"] > 0 and (state == "timeout" or row["elapsed_ms"] < 120000), key)
        if state != "timeout" or "response" in row:
            keys.update(("response", "prompt", "output"))
            check(re.fullmatch("[a-f0-9]{64}", row["response"])
                  and row["prompt"] > 0 and row["output"] > 0, key)
        if state == "ok":
            keys.update(("findings", "gaps", "rejected"))
        check(set(row) == keys, "Missing or unexpected PDF fields " + key)
        times.append(row["elapsed_ms"])
        result["sent"] += 1
        result["passages"] += len(parts)
        if targets:
            result["all_papers_sent"] += papers == {p for p, _ in parts.values()}
            result["target_pages_sent"] += len(targets.intersection(parts.values()))
            result["all_pages_sent"] += targets.issubset(parts.values())
        if state != "ok":
            continue
        check(0 <= row["rejected"] <= 12 - len(row["findings"]) and 0 <= row["gaps"] <= 12, key)
        result["rejected"] += row["rejected"]
        result["accepted"] += len(row["findings"])
        result["gaps"] += row["gaps"]
        result["no_claim"] += not (row["findings"] or row["rejected"])
        result["no_accepted"] += not row["findings"]
        cited, direct = set(), set()
        for finding in row["findings"]:
            check(set(finding) == {"source", "label", "responsive", "page_match"}, key)
            source, label = finding["source"], finding["label"]
            check(source in parts and label in {"direct", "context", "partial", "unsupported"}, key)
            check(type(finding["responsive"]) is bool and type(finding["page_match"]) is bool, key)
            result[label] += 1
            result["page_match"] += finding["page_match"]
            cited.add(parts[source])
            if label == "direct" and finding["responsive"]:
                result["direct_responsive"] += 1
                direct.add(parts[source][0])
        if targets:
            result["target_pages_cited"] += len(targets & cited)
            result["all_pages_cited"] += targets <= cited
            result["answered"] += papers <= direct
            result[item["kind"] + "_answered"] += papers <= direct
        else:
            result["insufficient_with_claim"] += bool(row["findings"] or row["rejected"])
    if times:
        result["median_elapsed_ms"] = median(times)
    return dict(result)


def review_cards(directory):
    """Rebuild private review cards from the frozen requests and responses.

    Only use the already scored corpus. Accept a card when the normalized
    quote appears in that excerpt and the resulting source IDs agree with
    the product's verify() trace. Do not expose any preliminary labels.
    """
    study = read(ROOT / "observations/desktop-pdf.json")
    check(counts(study["rows"]) == study["summary"], "Inconsistent PDF study")
    cases = {item["id"]: item for item in read(ROOT / "holdout/cases.json")}
    cards, weights = {}, Counter()

    def add(**values):
        key = sha256(json.dumps(values, sort_keys=True).encode()).hexdigest()[:16]
        check(cards.setdefault(key, values) == values, "Review ID collision")
        weights[key] += 1

    for row in study["rows"]:
        if row["status"] != "ok":
            continue
        name = row["id"]
        task, lang = name.split("-")
        question = cases[task][lang]
        captured = {}
        for kind in ("request", "response"):
            raw = (directory / (name + "." + kind)).read_bytes()
            check(sha256(raw).hexdigest() == row[kind], "Wrong capture " + name)
            captured[kind] = json.loads(raw)
        user = captured["request"]["messages"][-1]["content"]
        check("Question: " + question == user.splitlines()[1], "Different question " + name)
        sources = {}
        for (key, paper, page), item in zip(row["passages"], json.loads(user.split("\n")[-1]), strict=True):
            check(item["id"] == key and item["location"] == f"PDF page {page}", name)
            sources[key] = dict(source=paper, page=page, excerpt=" ".join(item["text"].split()))
        answer = captured["response"]["choices"][0]["message"]["content"].strip()
        parsed = json.loads(re.sub(r"^```(?:json)?\s*|\s*```$", "", answer, flags=re.IGNORECASE))
        found = []
        for entry in parsed["findings"]:
            source = sources.get(entry["source"])
            quote = " ".join(entry["quote"].split())
            if source and quote in source["excerpt"]:
                found.append(entry["source"])
                add(kind="finding", question=question, claim=entry["claim"].strip(), quote=quote, **source)
        check(found == [f["source"] for f in row["findings"]]
              and len(parsed["findings"]) == len(found) + row["rejected"]
              and len(parsed["gaps"]) == row["gaps"], "Different citation check " + name)
        weights[""] += row["rejected"]
        for gap in parsed["gaps"]:
            add(kind="gap", question=question, claim=gap)
    return dict(sorted(cards.items())), dict(weights)
