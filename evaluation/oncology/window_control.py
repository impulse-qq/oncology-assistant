"""Check the fixed monthly PMID list against nonoverlapping entry-date windows."""

import argparse
from datetime import date, datetime, timedelta, timezone
import json
from pathlib import Path
import re
import time
import urllib.error
import urllib.parse
import urllib.request

from controls import ROOT
from score import check, read

URL = "https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi"


def bins(query):
    bounds = re.findall(r'"(\d{4}/\d{2}/\d{2})"\[EDAT\]', query)
    start, end = [date.fromisoformat(v.replace("/", "-")) for v in bounds]
    until = end
    intervals = []
    while until >= start:
        since = max(start, until - timedelta(days=6))
        intervals.append((since, until))
        until = since - timedelta(days=1)
    for since, until in reversed(intervals):
        term = query.replace(bounds[0], since.strftime("%Y/%m/%d"))
        yield str(since), str(until), term.replace(bounds[1], until.strftime("%Y/%m/%d"))


def search(query):
    pairs = {
        "db": "pubmed", "tool": "oncology_assistant", "term": query,
        "retmax": 100, "retmode": "json",
    }
    failures = []
    for attempt in range(4):
        wait = 2 ** (attempt + 1)
        try:
            with urllib.request.urlopen(URL + "?" + urllib.parse.urlencode(pairs), timeout=45) as response:
                data = json.load(response)["esearchresult"]
            break
        except urllib.error.HTTPError as error:
            if attempt == 3 or error.code not in (429, 500, 502, 503, 504):
                raise
            minimum = error.headers.get("Retry-After", "")
            if minimum and not minimum.isdigit():
                raise
            wait = max(wait, int(minimum or 0), 10 if error.code == 429 else 0)
            failures.append(f"HTTP {error.code}")
        except (urllib.error.URLError, TimeoutError, ConnectionError) as error:
            if attempt == 3:
                raise
            failures.append(type(error).__name__)
        print("No result for this attempt:", failures[-1], "retry in", wait, "s", flush=True)
        time.sleep(wait)
    if data.get("errorlist") or data.get("warninglist") or int(data["count"]) != len(data["idlist"]):
        raise ValueError(f"Check incomplete ESearch result for {query}: " +
                         str(data.get("errorlist") or data.get("warninglist") or data["count"]))
    return data["idlist"], data["querytranslation"], failures


def verify(discovery, entries):
    expected = list(bins(discovery["query"]))
    check(len(entries) == len(expected) == 5, "Expected five consecutive windows")
    all_ids = []
    for row, (start, end, query) in zip(entries, expected, strict=True):
        check((row["from"], row["to"], row["query"]) == (start, end, query), "Window boundary")
        unique = set(row["ids"])
        check(len(row["ids"]) == len(unique), "Duplicate PMID inside a single window")
        check(not unique.intersection(all_ids), "Overlapping weekly results")
        check(row["candidates"] == sorted(unique.intersection(discovery["provisional_ai_screen"])),
              "Inconsistent candidate counts")
        check(row["snapshot_overlap"] == {
            name: len(unique.intersection(run["ids"])) for name, run in discovery["runs"].items()
        }, "Inconsistent intersection with monthly rankings")
        all_ids.extend(row["ids"])
    check(set(all_ids) == set(discovery["runs"]["reference"]["ids"]),
          "Weekly searches differ from monthly snapshot. Keep both and check for index changes.")
    print(len(entries), "windows cover", len(all_ids), "unique reference PMIDs")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("folder", type=Path, nargs="?", default=ROOT / "observations")
    parser.add_argument("--fetch", action="store_true")
    args = parser.parse_args()
    discovery = read(args.folder / "discovery.json")
    output = args.folder / "windows.json"
    if args.fetch:
        if output.exists():
            raise FileExistsError("Choose a fresh directory to repeat a saved run")
        progress = output.with_suffix(".part")
        entries = read(progress) if progress.exists() else []
        for index, (start, end, query) in enumerate(bins(discovery["query"])):
            if index < len(entries):
                check(entries[index]["query"] == query, "Window changed during retry")
                continue
            if entries:
                time.sleep(1)
            ids, translated, failures = search(query)
            candidates = sorted(set(ids).intersection(discovery["provisional_ai_screen"]))
            entries.append({
                "from": start, "to": end, "query": query, "translated": translated,
                "timestamp": datetime.now(timezone.utc).isoformat(), "ids": ids,
                "retried": failures,
                "candidates": candidates, "snapshot_overlap": {
                    name: len(set(ids).intersection(run["ids"]))
                    for name, run in discovery["runs"].items()
                },
            })
            progress.write_text(json.dumps(entries, indent=2) + "\n")
            print(start, end, len(ids), len(candidates), flush=True)
        progress.rename(output)
    verify(discovery, read(output))


if __name__ == "__main__":
    main()
