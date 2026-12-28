#!/usr/bin/env bash
# Exercise the same links a signed-out reader sees. Never run the installers.
set -euo pipefail
tag="v$(node -p 'require("./src-tauri/tauri.conf.json").version')"
repo="https://github.com/${GITHUB_REPOSITORY:?}"
expected="${1:?release metadata directory}/SHA256SUMS"
page="$repo/releases/tag/$tag"
case "${CHECK_LATEST:?}" in
  true) entry="$repo/releases/latest" ;;
  false) entry="$page" ;;
  *) exit 1 ;;
esac
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
fetch() {
  curl -q --fail --silent --show-error --location --proto '=https' --proto-redir '=https' \
    --retry 3 --retry-all-errors --connect-timeout 15 --max-time 300 "$@"
}

# Allow GitHub's latest redirect and rendered release notes to propagate.
for delay in 0 5 10 20 30; do
  sleep "$delay"
  effective=$(fetch --output "$work/page" --write-out '%{url_effective}' "$entry")
  if [[ "$effective" == "$page" ]] && grep -Fq "$repo/releases/download/$tag/SHA256SUMS" "$work/page"; then
    break
  fi
done
[[ "$effective" == "$page" ]] || { echo "Expected $entry to lead to $page" >&2; exit 1; }

download() {
  local url="$repo/releases/download/$tag/$1"
  grep -Fq "href=\"$url\"" "$work/page" || { echo "Missing public link to $1" >&2; exit 1; }
  fetch --output "$work/file" "$url"
}
download SHA256SUMS
cmp "$expected" "$work/file"
[[ $(wc -l < "$expected") == 5 ]]
while read -r hash name; do
  [[ "$hash" =~ ^[0-9a-f]{64}$ && "$name" =~ ^[A-Za-z0-9._-]+$ ]]
  if [[ "$name" == latest.json ]]; then
    fetch --output "$work/file" "$repo/releases/download/$tag/latest.json"
    if [[ "$CHECK_LATEST" == true ]]; then
      fetch --output "$work/latest" "$repo/releases/latest/download/latest.json"
      cmp "$work/file" "$work/latest"
    fi
  else
    download "$name"
  fi
  [[ $(sha256sum "$work/file" | cut -d' ' -f1) == "$hash" ]] || {
    echo "Checksum mismatch for $name" >&2; exit 1;
  }
  echo "Verified public download $name"
done < "$expected"
