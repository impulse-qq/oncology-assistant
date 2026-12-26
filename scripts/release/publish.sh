#!/usr/bin/env bash
# Only this job has contents:write. Never execute a downloaded app here.
set -euo pipefail
repo=${GITHUB_REPOSITORY:?}
tag=${GITHUB_REF_NAME:?}
commit=$(git rev-parse HEAD)
[[ "$repo" == impulse-qq/oncology-assistant && "$GITHUB_REF" == "refs/tags/$tag" ]]
[[ "$tag" == "v$(node -p 'require("./src-tauri/tauri.conf.json").version')" ]]
scripts/release/verify-assets.sh "$1" --check
cd "$1"

check_tag() {
  [[ $(gh api "repos/$repo/commits/$tag" --jq .sha) == "$commit" ]] || {
    echo "Tag no longer points at the verified commit" >&2; exit 1;
  }
}
check_tag
if gh release view "$tag" --repo "$repo" >/dev/null 2>&1; then
  echo "Release or draft already exists for $tag. Refusing to overwrite it." >&2
  exit 1
fi
flags=()
if [[ "$tag" == v0.* ]]; then flags+=(--prerelease --latest=false); fi
gh release create "$tag" --repo "$repo" --draft --verify-tag "${flags[@]}" \
  --title "Oncology Assistant $tag · Windows & Linux" --notes-file RELEASE.md
gh release upload "$tag" --repo "$repo" ./*.exe ./*.deb ./*.AppImage ./*.pkg.tar.zst SHA256SUMS
draft=$(gh api "repos/$repo/releases" --paginate --jq ".[] | select(.tag_name == \"$tag\" and .draft) | .id")
[[ "$draft" =~ ^[0-9]+$ ]] || { echo 'Expected exactly one draft' >&2; exit 1; }
# GitHub computes asset digests separately. Compare the complete set including
# SHA256SUMS before making anything public. On error leave the draft private.
remote=$(gh api "repos/$repo/releases/$draft" --jq '.assets[] | [.digest, .name] | join("  ")')
diff -u <(sha256sum ./*.exe ./*.deb ./*.AppImage ./*.pkg.tar.zst SHA256SUMS | sed -e 's|  \./|  |' -e 's/^/sha256:/' | sort) \
        <(sort <<< "$remote")
check_tag
gh release edit "$tag" --repo "$repo" --verify-tag --draft=false "${flags[@]}"
