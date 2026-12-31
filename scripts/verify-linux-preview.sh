#!/usr/bin/env bash
# Maintainer check for three trusted local build artifacts. The extraction
# step starts the AppImage runtime. Never run this against untrusted files.
set -euo pipefail
if [[ $# != 3 ]]; then
  echo "Usage: $0 desktop.deb desktop.pkg.tar.zst desktop.AppImage" >&2
  exit 2
fi
deb=$(realpath -e "$1")
pac=$(realpath -e "$2")
image=$(realpath -e "$3")
models=$(realpath -e "$(dirname "$0")/../resources/packaging/tessdata.json")
tmp=$(mktemp -d)
trap 'rm -rf -- "$tmp"' EXIT
cd "$tmp"
mkdir debian pacman
ar p "$deb" data.tar.gz | bsdtar -xf - -C debian
bsdtar -xf "$pac" -C pacman
"$image" --appimage-extract > /dev/null
[[ $(readlink squashfs-root/AppRun) == usr/bin/oncology-assistant ]]
for root in debian pacman squashfs-root; do
  (
    cd "$root/usr"
    app='lib/Oncology Assistant'
    desktop='share/applications/Oncology Assistant.desktop'
    grep -Fxq Terminal=false "$desktop"
    grep -Fxq 'Exec=oncology-assistant %U' "$desktop"
    [[ -x bin/oncology-assistant && -x "$app/cli/agentero-cli" && ! -e bin/agentero-cli ]]
    for file in dictionary/lexicon.sqlite pdfium/libpdfium.so pdfium/PDFium-NOTICES.txt \
      tessdata/eng.traineddata tessdata/chi_sim.traineddata notices/Tesseract-Data-LICENSE.txt \
      notices/THIRD_PARTY.md notices/Agentero-LICENSE.txt practice/reading-practice.pdf practice/scanned-reading.pdf \
      practice/llm-orion.pdf practice/llm-vega.pdf
    do
      [[ -s "$app/$file" ]] || { echo "Missing $root resource $file" >&2; exit 1; }
    done
    unexpected=$(find . -type f \( -name '.env' -o -name '*.gguf' -o -name '*.key' \
      -o -name '*.pem' -o -name '*.log' -o -name 'oncology.sqlite*' -o -name '*.asc' \) -print -quit)
    [[ -z "$unexpected" ]] || { echo "Unexpected file $root/$unexpected" >&2; exit 1; }
  )
done
python3 - "$models" <<'PY'
import json
import sys
from hashlib import sha256
from pathlib import Path

def manifest(root, marker):
    base = Path(root) / "usr"
    files = {}
    for path in base.rglob("*"):
        if path.is_symlink():
            raise ValueError(f"Unexpected symlink {path}")
        if not path.is_file():
            continue
        key = path.relative_to(base).as_posix()
        data = path.read_bytes()
        if key == "bin/oncology-assistant":
            prefix = b"__TAURI_BUNDLE_TYPE_VAR_"
            if data.count(prefix) != 1 or prefix + marker not in data:
                raise ValueError(f"Unexpected Tauri marker in {path}")
            data = data.replace(prefix + marker, prefix + b"UNK")
        files[key] = sha256(data).hexdigest()
    return files

reference = manifest("debian", b"DEB")
for filename, expected in json.loads(Path(sys.argv[1]).read_text())["sha256"].items():
    if reference.get("lib/Oncology Assistant/tessdata/" + filename) != expected:
        raise ValueError(f"Changed OCR data: {filename}")
for name, marker in [("pacman", b"PAC"), ("squashfs-root", b"APP")]:
    files = manifest(name, marker)
    if marker == b"APP":
        files.pop("lib/Oncology Assistant/notices/AppImage-Runtime-LICENSE.txt")
    if files != reference:
        delta = sorted(path for path in files.keys() | reference.keys()
                       if files.get(path) != reference.get(path))
        raise ValueError(f"{name} differs on {len(delta)} files: {delta[:10]}")
print(f"{len(reference):,} shared files match after normalizing Tauri bundle markers.")
PY
test -s 'squashfs-root/usr/lib/Oncology Assistant/notices/AppImage-Runtime-LICENSE.txt'
sha256sum "$deb" "$pac" "$image"
