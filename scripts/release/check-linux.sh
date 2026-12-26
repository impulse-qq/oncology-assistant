#!/usr/bin/env bash
# Called under Xvfb on a fresh Ubuntu host after installing the .deb.
set -euo pipefail
app=/usr/bin/oncology-assistant
res='/usr/lib/Oncology Assistant'
node scripts/release/check-desktop.mjs "$app" "$res"
grep -Fxq 'Exec=oncology-assistant %U' '/usr/share/applications/Oncology Assistant.desktop'
export LIBGL_ALWAYS_SOFTWARE=1 WEBKIT_DISABLE_DMABUF_RENDERER=1
"$app" &
pid=$!
trap 'kill "$pid" 2>/dev/null || true' EXIT
for _ in {1..60}; do
  if ! kill -0 "$pid" 2>/dev/null; then
    echo "Desktop exited before displaying a window" >&2
    exit 1
  fi
  if xdotool search --onlyvisible --pid "$pid" --name 'Oncology Assistant'; then
    echo 'Visible Oncology Assistant window'
    exit 0
  fi
  sleep 1
done
xwininfo -root -tree
echo 'Desktop did not display a window' >&2
exit 1
