"""Prepare the five additional document-boundary probes, separately from retrieval."""

import argparse
import hashlib
import json
import subprocess
import time
import urllib.request
import xml.etree.ElementTree as ET
from pathlib import Path

from prepare import article, download

PDFS = {
    "PMC13243390": "d8d2f7a92fb5fbf85804b1dd216164e9ca7fc7fca3378abeedb5b63994f71949",
    "PMC13430781": "acb7b81f968b6e471d2afec727af1f7851f664f57e9313e57f2ce7696ab8cab4",
    "PMC13512279": "9166b6e5852b596c0c31754dc81294f7b11869bd81b0bf75632d2a6924acfab0",
    "PMC8826362": "6a850f5f0f87acb7a63bd58584dd6776a4568b1d9c1141296289c1b7febc4418",
    "PMC13333999": "8bb0caf69dac1dd83f1ccd0747393963b65ba746c46089bc942883bfc5c832f8",
}


def extract(pmc, directory):
    path = directory / f"{pmc}.pdf"
    if not path.exists():
        url = f"https://pmc-oa-opendata.s3.amazonaws.com/{pmc}.1/{pmc}.1.pdf"
        time.sleep(0.6)
        with urllib.request.urlopen(url, timeout=60) as response:
            data = response.read(24 * 1024 * 1024)
        if hashlib.sha256(data).hexdigest() != PDFS[pmc]:
            raise ValueError("PDF version changed for " + pmc)
        path.write_bytes(data)
    if hashlib.sha256(path.read_bytes()).hexdigest() != PDFS[pmc]:
        raise ValueError("PDF hash mismatch for " + pmc)
    raw = subprocess.check_output(["pdftotext", "-enc", "UTF-8", str(path), "-"], timeout=45)
    return [{"page": n, "text": t} for n, t in enumerate(raw.decode().split("\f"), 1) if t.strip()]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory", type=Path)
    parser.add_argument("--xml", type=Path, help="Existing PMC eFetch XML file containing the articles")
    args = parser.parse_args()
    pdfs = args.directory / "pdfs"
    pdfs.mkdir(exist_ok=True, parents=True)
    xml = ET.parse(args.xml) if args.xml else download(list(PDFS), args.directory)
    docs = {}
    for doc in xml.findall("./article"):
        meta = doc.find("./front/article-meta")
        pmc = meta.findtext("article-id[@pub-id-type='pmcid']")
        if pmc not in PDFS:
            continue
        info = article(doc)  # includes the CC BY 4.0 check
        docs[pmc] = {
            "id": pmc, "pmid": info["pmid"],
            "title": " ".join("".join(meta.find(".//article-title").itertext()).split()),
            "summary": " ".join(" ".join("".join(t.itertext()) for t in meta.findall(".//abstract")).split()),
            "pages": extract(pmc, pdfs),
        }
    if docs.keys() != PDFS.keys():
        raise ValueError("Missing a required PMC article")
    with (args.directory / "input.json").open("x") as out:
        json.dump(docs, out, ensure_ascii=False)


if __name__ == "__main__":
    main()
