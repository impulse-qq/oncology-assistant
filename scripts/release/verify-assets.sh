#!/usr/bin/env bash
# Enforce the same allowlist both before and inside the publishing job.
set -euo pipefail
version=$(node -p 'require("./src-tauri/tauri.conf.json").version')
tag="v$version"
node scripts/validate-release-changelog.mjs "$tag"
summary=$(node -p 'require("./src/lib/update/changelog.json").releases[0].summary["zh-CN"]')
repo="${GITHUB_SERVER_URL:-https://github.com}/${GITHUB_REPOSITORY:-impulse-qq/oncology-assistant}"
url="$repo/releases/download/$tag"
win="Oncology-Assistant_${version}_x64-setup.exe"
deb="Oncology-Assistant_${version}_amd64.deb"
app="Oncology-Assistant-$version-x86_64.AppImage"
arch="oncology-assistant-bin-$version-1-x86_64.pkg.tar.zst"
packages=("$win" "$deb" "$app" "$arch")
expected=("${packages[@]}")
if [[ ${2:-} == --check ]]; then expected+=(SHA256SUMS RELEASE.md); fi
cd "$1"
diff -u <(printf '%s\n' "${expected[@]}" | sort) <(find . -mindepth 1 -maxdepth 1 -printf '%f\n' | sort)
for name in "${expected[@]}"; do
  [[ -f "$name" && -s "$name" && ! -L "$name" ]] || { echo "Invalid $name" >&2; exit 1; }
done
if [[ ${2:-} == --check ]]; then
  diff -u SHA256SUMS <(sha256sum "${packages[@]}")
  exit
fi
sha256sum "${packages[@]}" > SHA256SUMS
cat > RELEASE.md <<EOF
**[下载 Windows 64 位安装包（.exe）]($url/$win)**

双击安装，选择简体中文或英文。在开始菜单打开 **Oncology Assistant**。无需命令行。安装包未使用 Windows 代码签名证书，系统可能提示未知发布者。请核对来源和[文件校验值]($url/SHA256SUMS)。

| Linux 64 位桌面 | 选择一个下载 |
| --- | --- |
| Ubuntu 24.04、Debian 12 | [Debian 安装包]($url/$deb) |
| Arch、CachyOS | [Arch 安装包]($url/$arch) |
| 已具备 WebKitGTK 4.1、GTK 3、libsecret、glibc 2.36 和 FUSE | [AppImage]($url/$app) |

$summary

**第一次使用**　新建空知识库，在「本地文献」添加演练 PDF，加入待读并选中。在「证据检索」搜索 \`READ-204\`，可从摘录返回第 2 页。演练无需联网或配置模型。

[安装与使用说明]($repo/blob/$tag/ONCOLOGY.md) · [构建与验证记录]($repo/actions/runs/${GITHUB_RUN_ID:-0}) · [GitHub 构建证明]($repo/attestations)

供文献学习与科研使用。请核对原文，不用于诊疗决策。
EOF
sha256sum --strict --check SHA256SUMS
if [[ -n "${GITHUB_STEP_SUMMARY:-}" ]]; then
  printf '### %s\n\n' "$tag" >> "$GITHUB_STEP_SUMMARY"
  sed 's/^/    /' SHA256SUMS >> "$GITHUB_STEP_SUMMARY"
fi
