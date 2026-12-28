#!/usr/bin/env bash
# Only this job has contents:write. Never execute a downloaded app here.
set -euo pipefail
repo=${GITHUB_REPOSITORY:?}
tag="v$(node -p 'require("./src-tauri/tauri.conf.json").version')"
commit=$(git rev-parse HEAD)
[[ "$repo" == impulse-qq/oncology-assistant ]]
case "$GITHUB_EVENT_NAME" in
  push) [[ "$GITHUB_REF" == "refs/tags/$tag" ]] ;;
  workflow_dispatch) [[ "$GITHUB_REF" == refs/heads/main && "${PUBLISH:-}" == true ]] ;;
  *) exit 1 ;;
esac
scripts/release/verify-assets.sh "$1" --check
cd "$1"

if gh release view "$tag" --repo "$repo" >/dev/null 2>&1; then
  echo "Release or draft already exists for $tag. Refusing to overwrite it." >&2
  exit 1
fi
if [[ "$GITHUB_EVENT_NAME" == workflow_dispatch ]]; then
  # Only tag the tested SHA, and only if main has not advanced during the build.
  [[ $(gh api "repos/$repo/commits/main" --jq .sha) == "$commit" ]] || {
    echo 'main changed. Run the workflow again on the new commit.' >&2; exit 1;
  }
  ref=$(gh api "repos/$repo/git/matching-refs/tags/$tag" --jq ".[] | select(.ref == \"refs/tags/$tag\") | .ref")
  if [[ -z "$ref" ]]; then
    gh api --method POST "repos/$repo/git/refs" -f "ref=refs/tags/$tag" -f "sha=$commit" --silent
  fi
fi
check_tag() {
  [[ $(gh api "repos/$repo/commits/$tag" --jq .sha) == "$commit" ]] || {
    echo "Tag no longer points at the verified commit" >&2; exit 1;
  }
}
check_tag
# GitHub excludes prereleases from /releases/latest. Keep the preview notice
# visible in the title for 0.x, including when the release is marked Latest.
title="Oncology Assistant $tag · Windows & Linux"
if [[ "$tag" == v0.* ]]; then title+=" 桌面预览版"; fi
gh release create "$tag" --repo "$repo" --draft --verify-tag \
  --title "$title" --notes-file RELEASE.md
gh release upload "$tag" --repo "$repo" ./*.exe ./*.deb ./*.AppImage ./*.pkg.tar.zst latest.json SHA256SUMS
draft=$(gh api "repos/$repo/releases" --paginate --jq ".[] | select(.tag_name == \"$tag\" and .draft) | .id")
[[ "$draft" =~ ^[0-9]+$ ]] || { echo 'Expected exactly one draft' >&2; exit 1; }
# GitHub computes asset digests separately. Compare the complete set including
# SHA256SUMS before making anything public. On error leave the draft private.
remote=$(gh api "repos/$repo/releases/$draft" --jq '.assets[] | [.digest, .name] | join("  ")')
diff -u <(sha256sum ./*.exe ./*.deb ./*.AppImage ./*.pkg.tar.zst latest.json SHA256SUMS | sed -e 's|  \./|  |' -e 's/^/sha256:/' | sort) \
        <(sort <<< "$remote")
check_tag
# Backfilling an older release must not displace a newer installer.
published=$(gh api "repos/$repo/releases" --paginate --jq '.[] | select(.draft == false and .prerelease == false) | .tag_name')
newest=$(printf '%s\n' "$published" "$tag" | grep -Ex 'v[0-9]+\.[0-9]+\.[0-9]+' | sort -V | tail -1)
latest=false
if [[ "$tag" == "$newest" ]]; then latest=true; fi
gh release edit "$tag" --repo "$repo" --verify-tag --draft=false --latest="$latest"
if [[ -n ${GITHUB_OUTPUT:-} ]]; then echo "latest=$latest" >> "$GITHUB_OUTPUT"; fi
