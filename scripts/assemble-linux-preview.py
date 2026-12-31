"""Stage three trusted, locally built Linux packages and an offline reading guide.

This runs the AppImage runtime to verify the installed files. Never run this
on an untrusted download. Signing and release to users are separate steps.
"""
import argparse
import hashlib
import json
from html.parser import HTMLParser
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile
from urllib.parse import unquote, urlsplit


ROOT = Path(__file__).resolve().parents[1]
STUDY = ROOT / "evaluation/oncology"
VERSION = json.loads((ROOT / "src-tauri/tauri.conf.json").read_text())["version"]
OBSERVATIONS = """
answers.csv desktop-pdf.json discovery.json e5.json environment.json metrics.json
paperqa-native.csv questions.csv reader-013.json reader-014.json reader.json report-sources.json
report.json retrieval.csv review.csv review.json rss.json startup.json startup-013-repeat.json
startup-014.json static.json sufficiency.json upstream.json variants.csv variants.json
windows.json wording.json
""".split()
DIALOGUE_RECORDS = """
narrow-names.csv phrasing.csv recall-personal.csv desktop-jumps.csv
batches-stable.csv answers.csv ranked-answers.csv
""".split()
DIALOGUE_SCREENSHOTS = ("oncology-practice-recall.png", "oncology-dialogue.png")


class Links(HTMLParser):
    def __init__(self):
        super().__init__()
        self.ids, self.links = set(), []

    def handle_starttag(self, tag, attrs):
        attributes = dict(attrs)
        if tag in {"script", "iframe", "object", "form"}:
            raise ValueError("Unexpected active content in offline guide")
        if tag == "img" and not attributes["src"].startswith("data:image/png;base64,"):
            raise ValueError("Expected an embedded screenshot")
        if "id" in attributes:
            if attributes["id"] in self.ids:
                raise ValueError("Duplicate HTML ID " + attributes["id"])
            self.ids.add(attributes["id"])
        if tag == "a":
            self.links.append(attributes["href"])


def check_links(folder):
    for path in folder.rglob("*"):
        if path.suffix not in {".html", ".md"}:
            continue
        parsed = Links()
        if path.suffix == ".html":
            parsed.feed(path.read_text())
            parsed.close()
        else:
            parsed.links = re.findall(r"\]\(([^)]*)\)", path.read_text())
        for link in parsed.links:
            dest = urlsplit(link)
            if dest.scheme == "https" and dest.netloc:
                continue
            if not dest.scheme and not dest.netloc:
                if not dest.path and unquote(dest.fragment) in parsed.ids:
                    continue
                target = (path.parent / unquote(dest.path)).resolve()
                if dest.path and target.is_relative_to(folder) and target.is_file():
                    continue
            raise ValueError(f"Invalid link in {path.name}: {link}")


def companion_links(markdown):
    # The HTML guide embeds these sections in both standalone and full builds.
    for source, section in (
        ("DEPLOYMENT.md", "deployment"),
        ("docs/oncology-research-desk.md", "research-desk"),
        ("docs/paper-domains.md", "paper-domains"),
        ("services/knowledge/DEPLOYMENT.md", "service-deployment"),
    ):
        markdown = markdown.replace(f"]({source})", f"](../开始使用.html#{section})")
        markdown = markdown.replace(f"]({source}#", f"](../开始使用.html#{section}-")
    return markdown


def handbook(folder, screens):
    docs = folder / "说明与评测"
    (docs / "observations").mkdir(parents=True)
    (docs / "holdout").mkdir()
    for name in OBSERVATIONS:
        shutil.copyfile(STUDY / "observations" / name, docs / "observations" / name)
    records = Path("dialogue/records")
    (docs / records).mkdir(parents=True)
    for name in DIALOGUE_RECORDS:
        shutil.copyfile(STUDY / records / name, docs / records / name)
    for name in ("cases.json", "corpus.json", "transfer.json", "sufficiency.json",
                 "holdout/cases.json", "holdout/corpus.json", "holdout/rephrased.json",
                 "holdout/pdf.json", "holdout/PDF.md"):
        shutil.copyfile(STUDY / name, docs / name)
    manual = (ROOT / "ONCOLOGY.md").read_text()
    for name in DIALOGUE_SCREENSHOTS:
        source = Path("docs/public/assets/screenshots") / name
        shutil.copyfile(ROOT / source, docs / name)
        manual = manual.replace(f"]({source.as_posix()})", f"]({name})")
    manual = manual.replace("](docs/oncology-dialogue-evaluation.md)", "](检索评测.md#知识库对话)")
    manual = manual.replace("](src-tauri/practice/scanned-reading.pdf)", "](扫描演练.pdf)")
    manual = manual.replace("](src-tauri/practice/reading-practice.pdf)", "](阅读演练.pdf)")
    for name in ("semantic-modeling.pdf", "semantic-modeling.ttl"):
        manual = manual.replace(f"](docs/public/assets/{name})", f"]({name})")
    for page in ("menu", "comparison", "source"):
        name = f"oncology-reader-{page}.png"
        manual = manual.replace(f"](.github/readme/{name})", f"]({name})")
    (docs / "ONCOLOGY.md").write_text(companion_links(manual))
    preview = (ROOT / "PREVIEW.md").read_text()
    if not preview.startswith("# Oncology Assistant " + VERSION + " "):
        raise ValueError("Check the version in PREVIEW.md")
    (docs / "PREVIEW.md").write_text(
        companion_links(preview).replace("](evaluation/oncology/README.md)", "](检索评测.md)")
    )
    shutil.copyfile(STUDY / "README.md", docs / "检索评测.md")
    subprocess.run(["node", ROOT / "scripts/package-linux-guide.mjs", screens,
                    folder / "开始使用.html", docs / "检索评测.html"], check=True)
    check_links(folder)


def assemble(bundle, image, screens, destination):
    if destination.exists() or destination.is_symlink() or destination.resolve().is_relative_to(ROOT):
        raise ValueError("Choose a new release folder outside the source tree")
    portable = f"Oncology-Assistant-{VERSION}-x86_64.AppImage"
    deb = bundle / f"deb/Oncology Assistant_{VERSION}_amd64.deb"
    packages = {
        f"Oncology-Assistant_{VERSION}_amd64.deb": deb,
        f"oncology-assistant-bin-{VERSION}-1-x86_64.pkg.tar.zst":
            bundle / f"pacman/oncology-assistant-bin-{VERSION}-1-x86_64.pkg.tar.zst",
        portable: image,
    }
    if any(not path.is_file() for path in packages.values()) or image.name != portable:
        raise ValueError("Check the three local package files and their versions")
    series = json.loads((STUDY / "observations/startup-014.json").read_text())["summary"]
    if VERSION in series:
        with deb.open("rb") as stream:
            if hashlib.file_digest(stream, "sha256").hexdigest() != series[VERSION]["sha256"]:
                print("Warning: local deb differs from the one in the published startup study.", file=sys.stderr)
    subprocess.run([sys.executable, "-B", STUDY / "audit_observations.py"], check=True)
    destination.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=destination.parent) as temporary:
        folder = Path(temporary).resolve() / VERSION
        folder.mkdir()
        for name, path in packages.items():
            shutil.copyfile(path, folder / name)
            (folder / name).chmod(0o755 if name.endswith(".AppImage") else 0o644)
        subprocess.run([ROOT / "scripts/verify-linux-preview.sh", *(folder / k for k in packages)], check=True)
        handbook(folder, screens)
        entries = []
        for path in sorted(p for p in folder.rglob("*") if p.is_file()):
            with path.open("rb") as stream:
                digest = hashlib.file_digest(stream, "sha256").hexdigest()
            entries.append(f"{digest}  ./{path.relative_to(folder)}\n")
        (folder / "SHA256SUMS").write_text("".join(entries))
        folder.rename(destination)
    print(f"{len(entries)} files checked. Sign all packages and SHA256SUMS before distribution.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("bundle", type=Path, help="Tauri release/bundle with deb and pacman subdirectories")
    parser.add_argument("appimage", type=Path)
    parser.add_argument("screens", type=Path, help="Reviewed screenshots of the fictional exercises")
    parser.add_argument("destination", type=Path, help="New staging folder outside the source tree")
    args = parser.parse_args()
    assemble(args.bundle, args.appimage, args.screens, args.destination)
