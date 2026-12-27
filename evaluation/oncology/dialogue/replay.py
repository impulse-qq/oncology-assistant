"""Replay isolated desktop requests in order. Use only the public study fixtures in a private directory."""
import argparse
import hashlib
import json
from pathlib import Path
from time import perf_counter
import urllib.request

from ablate import MODEL, ROOT, SYSTEM, URL


def read(path):
    return json.loads(path.read_text())


def replay(directory, destination, dry):
    cases = {q["id"]: q for q in read(ROOT.parent / "holdout/cases.json")}
    plan = read(ROOT.parent / "holdout/pdf.json")["plan"]
    requests = read(directory / "baseline.json")
    if len(requests) != len(cases) * 2 or {(q["id"], q["language"]) for q in requests} != {
            (item, lang) for item in cases for lang in ("zh", "en")}:
        raise ValueError("Expected the 24 scheduled tasks")
    destination.mkdir(parents=True, mode=0o700, exist_ok=True)
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
    for item in requests:
        key = item["id"] + "-" + item["language"]
        if not item["selected"]:
            if item.get("which"):
                raise ValueError("Unexpected call with no selection")
            print(key, "not sent", flush=True)
            continue
        body = (directory / f"call-{item['which']}.json").read_bytes()
        req = json.loads(body)
        content = req["messages"][1]["content"]
        if req != {"model": MODEL, "stream": False, "messages": [
                {"role": "system", "content": SYSTEM}, {"role": "user", "content": content}]}:
            raise ValueError("Unexpected endpoint format")
        if cases[item["id"]][item["language"]] not in content:
            raise ValueError("Missing original question")
        cards = json.loads(content.splitlines()[-1])
        if [(s["id"], s["location"], s["text"]) for s in cards] != [
                (s["id"], "PDF page " + str(s["page"]), s["text"]) for s in item["selected"]]:
            raise ValueError("Passages differ from the recorded selection")
        if any(s["paper"] not in plan[item["id"]]["papers"] for s in item["selected"]):
            raise ValueError("Unexpected article")
        signature = hashlib.sha256(body).hexdigest()
        out = destination / f"{key}.json"
        if out.exists():
            if read(out)["request"] != signature:
                raise ValueError("Protocol changed, use a new directory")
            continue
        if dry:
            print(key, signature)
            continue
        result = {"id": key, "request": signature}
        call = urllib.request.Request(URL, data=body, headers={"Content-Type": "application/json"})
        start = perf_counter()
        try:
            with opener.open(call, timeout=120) as stream:
                reply = json.load(stream)
            response = reply["choices"][0]["message"]["content"]
            status = reply["choices"][0]["finish_reason"]
            result.update(status=status, response=response, prompt=reply["usage"]["prompt_tokens"],
                          output=reply["usage"]["completion_tokens"])
        except TimeoutError:
            result["status"] = "timeout"
        result["elapsed_ms"] = round(1000 * (perf_counter() - start))
        if result["elapsed_ms"] >= 120000:
            result["status"] = "timeout"
        tmp = out.with_suffix(".partial")
        tmp.write_text(json.dumps(result, ensure_ascii=False))
        tmp.replace(out)
        print(key, result["status"], result.get("output"), result["elapsed_ms"], flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory", type=Path)
    parser.add_argument("destination", type=Path)
    parser.add_argument("--dry", action="store_true")
    opts = parser.parse_args()
    replay(opts.directory, opts.destination, opts.dry)
