"""Build a local evaluation corpus from the licensed PMC XML manifest.

Python 3.11+ and the standard library suffice. No account, credentials, or user vault.
"""

import argparse
import hashlib
import json
import re
import time
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from pathlib import Path

BASE = Path(__file__).parent
EFETCH = "https://eutils.ncbi.nlm.nih.gov/entrez/eutils/efetch.fcgi"
LICENSE = "https://creativecommons.org/licenses/by/4.0/"
HREF = "{http://www.w3.org/1999/xlink}href"


def article(element):
    meta = element.find("./front/article-meta")
    body = element.find("./body")
    if meta is None or body is None:
        raise ValueError("Missing metadata or article body")
    pmc = meta.findtext("article-id[@pub-id-type='pmcid']")
    pmid = meta.findtext("article-id[@pub-id-type='pmid']")
    rights = [e.get(HREF, "") for e in meta.findall(".//license")]
    rights.extend(e.text or "" for e in meta.findall(".//{*}license_ref"))
    rights.extend(e.get(HREF, "") for e in meta.findall(".//license//ext-link"))
    if LICENSE not in rights:
        raise ValueError(f"{pmc} no longer declares the expected license")
    sections = []
    # Match the fixed JATS snapshot. Only direct paragraphs of body sections count.
    for section in body.iter("sec"):
        name = section.findtext("title") or ""
        for p in section.findall("p"):
            text = " ".join("".join(p.itertext()).split())
            if len(text) > 80:
                sections.append({"section": name, "text": text})
    return {"id": pmc, "pmid": pmid, "license": [LICENSE], "sections": sections}


def validate(data, manifest):
    indexed = {item["id"]: item for item in data}
    if len(indexed) != len(data) or set(indexed) != {s["id"] for s in manifest}:
        raise ValueError("Unexpected, duplicate, or missing articles")
    for spec in manifest:
        doc = indexed[spec["id"]]
        body = "\n".join(p["text"] for p in doc["sections"])
        if (
            hashlib.sha256(body.encode()).hexdigest() != spec["sha256"]
            or spec["paragraphs"] != len(doc["sections"])
            or spec["pmid"] != doc["pmid"]
            or spec["license"] != LICENSE
            or LICENSE not in doc["license"]
        ):
            raise ValueError("Text, identifier or license changed for " + doc["id"])
        yield doc


def download(ids, cache):
    params = {"db": "pmc", "retmode": "xml", "tool": "oncology_assistant",
              "id": ",".join(p[3:] for p in ids)}
    xml = cache / ("-".join(ids) + ".xml")
    if not xml.exists():
        time.sleep(0.5)  # single process, below three requests per second
        url = EFETCH + "?" + urllib.parse.urlencode(params)
        with urllib.request.urlopen(url, timeout=90) as response:
            raw = response.read(32 * 1024 * 1024)
        ET.fromstring(raw)
        xml.write_bytes(raw)
    return ET.parse(xml).getroot()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path)
    parser.add_argument("--split", choices=["development", "holdout"], default="development")
    parser.add_argument("--cache", type=Path, help="local cache of downloaded batches")
    parser.add_argument("--xml", type=Path, nargs="+", help="local XML files, offline mode")
    args = parser.parse_args()
    root = BASE / "holdout" if args.split == "holdout" else BASE
    manifest = json.loads((root / "corpus.json").read_text())
    ids = [item["id"] for item in manifest]
    if any(not re.fullmatch("PMC[0-9]+", pmc) for pmc in ids):
        parser.error("Invalid manifest")
    if args.xml:
        groups = (ET.parse(path).getroot() for path in args.xml)
    else:
        cache = args.cache or args.output.parent / "pmc-xml"
        cache.mkdir(parents=True, exist_ok=True)
        groups = (download(ids[i:i + 5], cache) for i in range(0, len(ids), 5))
    data = [article(doc) for group in groups for doc in group
            if doc.findtext("./front/article-meta/article-id[@pub-id-type='pmcid']") in ids]
    ordered = list(validate(data, manifest))
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(ordered, ensure_ascii=False))
    print(len(ordered), "articles,", sum(len(d["sections"]) for d in ordered), "paragraphs")


if __name__ == "__main__":
    main()
