#!/usr/bin/env bash
# Create the portable preview from the same installed tree as our Linux package.
# Use a pinned appimagetool and type-2 runtime. Never download a runtime implicitly.
set -euo pipefail
if [[ $# -ne 4 ]]; then
  echo "Usage: $0 installed-root appimagetool runtime-file output.AppImage" >&2
  exit 2
fi
root=$(realpath "$1")
tool=$(realpath "$2")
runtime=$(realpath "$3")
out=$(realpath -m "$4")
[[ -x "$tool" && -s "$runtime" && ! -e "$out" ]] || {
  echo "Check tool, runtime and new destination" >&2
  exit 2
}
cd "$(dirname "$0")/.."
# Tagged 20251108 (CI) and fedfad5 (local 0.1.4) have identical license notices.
case "$(sha256sum < "$runtime" | cut -d' ' -f1)" in
  2fca8b443c92510f1483a883f60061ad09b46b978b2631c807cd873a47ec260d) ;;
  617aa77314d57c8b8e4fae9c3f0b35af7b30d5529cb69e98f64f92510ed98a46) ;;
  *) echo "Unexpected AppImage runtime" >&2; exit 1 ;;
esac
version=$(node -p 'require("./src-tauri/tauri.conf.json").version')
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
app="$work/OncologyAssistant.AppDir"
mkdir -p "$app" "$(dirname "$out")"
cp -a "$root/usr" "$app/"
res="$app/usr/lib/Oncology Assistant"
for asset in cli/agentero-cli pdfium/libpdfium.so pdfium/PDFium-NOTICES.txt \
  dictionary/lexicon.sqlite dictionary/ECDICT-LICENSE.txt dictionary/AI-GLOSSARY-LICENSE.txt \
  dictionary/AI-ENGINEERING-LICENSE.txt practice/reading-practice.pdf practice/scanned-reading.pdf \
  practice/llm-orion.pdf practice/llm-vega.pdf notices/Agentero-LICENSE.txt \
  notices/THIRD_PARTY.md notices/Tesseract-Data-LICENSE.txt \
  tessdata/eng.traineddata tessdata/chi_sim.traineddata tessdata/chi_sim_vert.traineddata
do
  if [[ ! -s "$res/$asset" ]]; then
    echo "Missing resource $asset" >&2
    exit 1
  fi
done
cp resources/packaging/AppImage-Runtime-LICENSE.txt "$res/notices/"
[[ -x "$app/usr/bin/oncology-assistant" && -x "$res/cli/agentero-cli" ]]
# Tauri stamps its binary with a fixed-width bundle identifier before
# packaging. This copy comes from an already staged Debian or Pacman tree.
# Change only the unique marker in the temporary tree, before signing.
node --input-type=module - "$app/usr/bin/oncology-assistant" <<'NODE'
import { closeSync, openSync, readFileSync, writeSync } from "node:fs";
const path = process.argv[2];
const bytes = readFileSync(path);
const marker = "__TAURI_BUNDLE_TYPE_VAR_";
const at = bytes.indexOf(marker);
if (at < 0 || at !== bytes.lastIndexOf(marker)) throw new Error("Unexpected Tauri bundle marker");
const start = at + marker.length;
if (!["DEB", "PAC", "UNK"].includes(bytes.toString("ascii", start, start + 3))) {
  throw new Error("Expected a staged Linux binary");
}
const fd = openSync(path, "r+");
try {
  if (writeSync(fd, "APP", start, "ascii") !== 3) throw new Error("Short write");
} finally {
  closeSync(fd);
}
NODE
# The symlink leaves the binary in usr/bin, keeping Tauri's resource lookup intact.
ln -s usr/bin/oncology-assistant "$app/AppRun"
cp "$app/usr/share/applications/Oncology Assistant.desktop" "$app/oncology-assistant.desktop"
cp "$app/usr/share/icons/hicolor/128x128/apps/oncology-assistant.png" "$app/"
ln -s oncology-assistant.png "$app/.DirIcon"
export VERSION="$version" ARCH=x86_64
"$tool" --no-appstream --runtime-file "$runtime" --comp zstd \
  --mksquashfs-opt -processors --mksquashfs-opt 2 \
  --mksquashfs-opt -mem --mksquashfs-opt 256M "$app" "$work/preview.AppImage"
install -m755 "$work/preview.AppImage" "$out"
sha256sum "$out"
