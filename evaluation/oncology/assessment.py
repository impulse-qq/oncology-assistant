"""Make a private, offline form for a separate reviewer. Never bundle source text."""
import argparse
from hashlib import sha256
import json
import os
from pathlib import Path
from xml.etree import ElementTree as ET

from prepare import BASE, article, validate
from review import assemble
from score import check, read


def screening(directory):
    snapshot = read(BASE / "observations/discovery.json")
    runs = snapshot["runs"]
    ids = runs["reference"]["ids"]
    articles = read(directory / "product.json")["articles"]
    check(len(articles) == len(set(ids)) == len(ids) and {p["pmid"] for p in articles} == set(ids),
          "Review the exact captured PMID set")
    # Hide the order and the retrospective screening labels in the interface.
    records = [dict(id=p["pmid"], title=p["title"], journal=p["journal"], date=p["date"])
               for p in articles]
    records.sort(key=lambda p: sha256(p["id"].encode()).hexdigest())
    methods = {
        "PubMed": "reference.top10",
        "工作台初测": "product.top10",
        "工作台复测": "product-repeat.top10",
        "LDR PubMed": "ldr.engine.10",
        "LDR MCP": "ldr.mcp.10",
    }
    for key in methods.values():
        group = runs[key]["ids"]
        check(len(group) == len(set(group)) == 10 and set(group) <= set(ids),
              f"Unexpected top ten for {key}")
    prefixes = {label: runs[key]["ids"] for label, key in methods.items()}
    rss = read(BASE / "observations/rss.json")
    check(rss["rss10"]["ids"] == ids[:10], "Recheck captured RSS prefix")
    prefixes["PubMed RSS"] = rss["rss10"]["ids"]
    return dict(query=snapshot["query"], records=records, prefixes=prefixes)


def credits(xml):
    manifest = read(BASE / "corpus.json")
    expected = {row["id"] for row in manifest}
    sources, docs = {}, []
    for path in xml:
        root = ET.parse(path).getroot()
        for node in [root] if root.tag == "article" else root.findall("article"):
            meta = node.find("./front/article-meta")
            if meta is None:
                continue
            pmc = meta.findtext("article-id[@pub-id-type='pmcid']")
            if pmc not in expected:
                continue
            docs.append(article(node))
            authors = []
            for author in meta.findall(".//contrib[@contrib-type='author']"):
                name = " ".join((author.findtext(".//given-names", ""),
                                 author.findtext(".//surname", ""))).strip()
                if name:
                    authors.append(name)
            title = meta.find(".//article-title")
            check(title is not None, f"Missing title for {pmc}")
            sources[pmc] = dict(title=" ".join("".join(title.itertext()).split()),
                                authors=", ".join(authors), rights=meta.findtext(".//copyright-statement"))
    list(validate(docs, manifest))
    return sources


def render(directory, xml):
    data = screening(directory)
    cards, sources, counts = {}, {}, {}
    if xml:
        cards, uses = assemble(directory)
        # Retain multiplicity without exposing question order or passage rank.
        for ref in uses:
            row = counts.setdefault(ref["engine"], {})
            key = ref["card"]  # Empty when automatic source validation failed.
            row[key] = row.get(key, 0) + 1
        all_sources = credits(xml)
        for c in cards.values():
            for part in c.get("source", "").split("+"):
                if part:
                    pmc = part.split(":")[0]
                    sources[pmc] = all_sources[pmc]
    data.update(cards=cards, sources=sources, counts=counts)
    data["revision"] = sha256(json.dumps(data, sort_keys=True).encode()).hexdigest()
    payload = json.dumps(data, ensure_ascii=False).replace("<", "\\u003c")
    template = (BASE / "assessment.html").read_text()
    check(template.count("__PRIVATE_DATA__") == 1, "Unexpected review template")
    return template.replace("__PRIVATE_DATA__", payload)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--xml", type=Path, nargs="+", help="Include answer cards from a scored run")
    args = parser.parse_args()
    html = render(args.directory, args.xml)
    # Never overwrite previous review rounds, or write generated excerpts to the repository.
    check(args.output.suffix.lower() == ".html"
          and not args.output.resolve().is_relative_to(BASE.resolve().parents[1]), "Choose a private HTML file")
    os.umask(0o077)
    args.output.parent.mkdir(parents=True, exist_ok=True)
    with args.output.open("x", encoding="utf-8") as file:
        file.write(html)
