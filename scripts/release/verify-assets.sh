#!/usr/bin/env bash
# Enforce the same allowlist both before and inside the publishing job.
set -euo pipefail
if (( $# < 1 || $# > 2 )); then
  echo "Usage: $0 DIR [--check-preview|--check]" >&2
  exit 2
fi
version=$(node -p 'require("./src-tauri/tauri.conf.json").version')
tag="v$version"
node scripts/validate-release-changelog.mjs "$tag"
summary=$(node -p 'require("./src/lib/update/changelog.json").releases[0].summary["zh-CN"]')
repo="${GITHUB_SERVER_URL:-https://github.com}/${GITHUB_REPOSITORY:-impulse-qq/oncology-assistant}"
url="$repo/releases/download/$tag"
win="Oncology-Assistant_${version}_x64-setup.exe"
standard="Oncology-Assistant_${version}_x64-standard-setup.exe"
deb="Oncology-Assistant_${version}_amd64.deb"
app="Oncology-Assistant-$version-x86_64.AppImage"
arch="oncology-assistant-bin-$version-1-x86_64.pkg.tar.zst"
packages=("$win" "$standard" "$deb" "$app" "$arch")
checksummed=("${packages[@]}")
case ${2:-} in
  --check) checksummed+=(latest.json) ;;
  --check-preview|'') ;;
  *) echo "Unknown verification mode: $2" >&2; exit 2 ;;
esac
expected=("${checksummed[@]}")
if [[ -n ${2:-} ]]; then expected+=(SHA256SUMS RELEASE.md); fi
cd "$1"
diff -u <(printf '%s\n' "${expected[@]}" | sort) <(find . -mindepth 1 -maxdepth 1 -printf '%f\n' | sort)
for name in "${expected[@]}"; do
  [[ -f "$name" && -s "$name" && ! -L "$name" ]] || { echo "Invalid $name" >&2; exit 1; }
done
if [[ -n ${2:-} ]]; then
  actual=$(sha256sum "${checksummed[@]}")
  diff -u SHA256SUMS <(printf '%s\n' "$actual")
  exit
fi
sha256sum "${packages[@]}" > SHA256SUMS
size_mib() {
  LC_ALL=C awk -v bytes="$(stat -c %s "$1")" 'BEGIN { printf "%.1f MiB", bytes / 1048576 }'
}
cat > RELEASE.md <<EOF
## Windows 64 位安装包

- [下载标准版（$(size_mib "$standard")）]($url/$standard)　已有 WebView2 时可直接安装，缺少时需要联网下载。
- [下载离线完整版（$(size_mib "$win")）]($url/$win)　内含 WebView2 安装程序，适合医院内网或网络受限的电脑。

任选一个安装包。两版都包含 PDF 引擎、词典和离线 OCR。双击安装，选择简体中文或英文，在开始菜单打开 **Oncology Assistant**。此版尚无 Windows 代码签名，系统可能提示未知发布者。请核对下载来源和 [SHA256SUMS 文件校验值]($url/SHA256SUMS)。

## Linux 64 位安装包

| 系统 | 点击下载 | 大小 |
| --- | --- | --- |
| Ubuntu 24.04、Debian 12 | [下载 .deb]($url/$deb) | $(size_mib "$deb") |
| Arch、CachyOS | [下载 .pkg.tar.zst]($url/$arch) | $(size_mib "$arch") |
| Linux 便携版 | [下载 AppImage]($url/$app) | $(size_mib "$app") |

AppImage 需要系统提供 WebKitGTK 4.1、GTK 3、libsecret、glibc 2.36 或更新版本及 FUSE。

$summary

**第一次使用**　新建空知识库，从「研究工具 → ··· → 本地文献」添加演练 PDF。在论文库右键演练材料，点「证据检索」搜索 \`READ-204\`，可从摘录返回第 2 页。演练无需联网或配置模型。

[安装与使用说明]($repo/blob/$tag/ONCOLOGY.md) · [论文领域与大模型演练]($repo/blob/$tag/docs/paper-domains.md) · [部署与备份]($repo/blob/$tag/DEPLOYMENT.md) · [研究档案]($repo/blob/$tag/docs/oncology-research-desk.md) · [构建与验证记录]($repo/actions/runs/${GITHUB_RUN_ID:-0}) · [GitHub 构建证明]($repo/attestations)

供文献学习与科研使用。请核对原文，不用于诊疗决策。
EOF
sha256sum --strict --check SHA256SUMS
if [[ -n "${GITHUB_STEP_SUMMARY:-}" ]]; then
  printf '### %s\n\n' "$tag" >> "$GITHUB_STEP_SUMMARY"
  sed 's/^/    /' SHA256SUMS >> "$GITHUB_STEP_SUMMARY"
fi
