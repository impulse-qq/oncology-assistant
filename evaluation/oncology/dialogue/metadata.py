"""Prepare a private shelf of titles and abstracts matching the pinned XML snapshots."""
import argparse
import hashlib
import json
from pathlib import Path
import sys
import xml.etree.ElementTree as ET

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from prepare import article, validate  # noqa: E402


def display(element):
    return "" if element is None else " ".join("".join(element.itertext()).split())


def prepare(directory):
    manifest = [row for folder in (ROOT, ROOT / "holdout")
                for row in json.loads((folder / "corpus.json").read_text())]
    sources = {row["id"]: row for row in manifest}
    observed = {}
    shelf = {}
    for path in sorted(directory.glob("PMC*.xml")):
        for document in ET.parse(path).getroot():
            meta = document.find("./front/article-meta")
            if meta is None:
                continue
            pmc = meta.findtext("article-id[@pub-id-type='pmcid']")
            if pmc not in sources:
                continue
            if pmc in observed:
                raise ValueError(f"Duplicate PMC record {pmc}")
            observed[pmc] = article(document)
            abstract = meta.find("abstract")
            paragraphs = abstract.findall(".//p") if abstract is not None else []
            shelf[pmc] = {
                "id": pmc, "pmid": sources[pmc]["pmid"],
                "title": display(meta.find("./title-group/article-title")),
                "abstract": " ".join(map(display, paragraphs)) if paragraphs else display(abstract),
            }
    list(validate(list(observed.values()), manifest))
    return [shelf[key] for key in sorted(shelf)]


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("xml", type=Path)
    parser.add_argument("out", type=Path)
    args = parser.parse_args()
    rows = prepare(args.xml)
    content = json.dumps(rows, ensure_ascii=False, separators=(",", ":")).encode()
    if len(rows) != 72 or any(not item["title"] for item in rows):
        raise ValueError("Missing test article")
    with args.out.open("xb") as file:
        file.write(content)
    print(len(rows), "titles,", sum(bool(row["abstract"]) for row in rows), "abstracts")
    print("SHA256", hashlib.sha256(content).hexdigest())
