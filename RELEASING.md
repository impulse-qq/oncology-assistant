# 发布 Windows 和 Linux 桌面版

读者请看[安装包选择与校验](DEPLOYMENT.md#选择安装包)和[使用手册](ONCOLOGY.md)。本页供维护人员使用。当前[工作流](.github/workflows/release.yml)只构建 Windows 和 Linux 桌面包。[团队知识服务](services/knowledge/DEPLOYMENT.md)从同一提交单独部署。

| 入口 | 结果 |
| --- | --- |
| 推送 `main` | 触发 [CI](.github/workflows/ci.yml)，包含文档、前端和原生检查 |
| `pnpm desktop:preview`（完整试打包） | 推送已提交的代码到 `build/desktop`，确认云端接收后返回运行编号和状态。后续新提交会取消该分支尚未完成的试打包 |
| `pnpm desktop:preview --status` | 查询当前提交的运行状态。成功后列出四个下载链接 |
| `pnpm desktop:preview --fast` | 仅推送到 `build/windows-fast`，生成 Windows x64 测试 ZIP。加 `--status` 查询同一提交 |
| 手动运行 `Desktop release`，保持 `publish=false` | 在指定云端分支试打包，适合重打同一提交 |
| 在 `main` 手动选择发布，或推送匹配的 `vX.Y.Z` 标签 | 构建、验收、签发构建证明、发布并检查公开下载。仅在明确准备公开发行时使用 |

## 默认发布流程

在本项目中，“推送”“推送到远程”“发布”和“发一版”默认都表示发布新版。明确要求只同步代码、只试打包或不发布时，按指定范围执行。

更新 `src-tauri/tauri.conf.json` 中的桌面版本号，在 `src/lib/update/changelog.json` 顶部添加中英文更新记录。用 `node scripts/validate-release-changelog.mjs vX.Y.Z` 校验目标版本。将目标提交推至 `main` 后，在该提交上创建与桌面版本一致的新标签，用 `git push origin refs/tags/<标签名>` 只推送该标签。不要覆盖已有标签，也无需再手动触发工作流。

推送成功即告知标签名和[构建入口](https://github.com/impulse-qq/oncology-assistant/actions/workflows/release.yml)，到此结束。GitHub Actions 会自动构建、验收、发布并检查公开下载。只有用户明确要求时，才继续等待、下载复验、更新首页或跟进后续 CI。

## 异步试打包

在仓库根目录使用已登录的 GitHub CLI 和具有本仓库推送权限的 Git 账号。先核对目标提交，尤其是尚未推送的历史提交。

```sh
git log -1 --oneline
pnpm desktop:preview
```

[试打包命令](scripts/release/desktop-preview.mjs)只推送已提交的 HEAD 到 `origin` 的 `build/desktop`，保留工作区和暂存区。它不推送标签，不改远端 `main`。如果无法快进，先核对分支差异，勿强推。同一提交已在分支顶端时复用已有运行。需要重打或产物已过期时，在下方网页入口选择 `build/desktop` 并保持发布选项关闭。

命令按工作流、分支、事件和提交号核对运行记录，推送后最多查询约 20 秒。记下运行编号和提交号即可关闭终端或关机。排队或运行中只表示云端已接收，Windows 和 Linux 的编译、安装验收、校验清单生成全部在 GitHub 执行。日常试打包无需本地编译、下载或复验。未安装项目依赖时，可直接用 Node.js 执行 `node scripts/release/desktop-preview.mjs`。

```sh
pnpm desktop:preview --status
```

这条命令只查询当前 HEAD，显示运行链接。若尚未取得运行编号，稍后重查即可。切换提交后可执行 `gh run view <运行编号> --repo impulse-qq/oncology-assistant`。可在 [GitHub 的 Actions 通知设置](https://docs.github.com/en/subscriptions-and-notifications/how-tos/managing-github-actions-notifications)选择站内或邮件通知。

### 仅验证 Windows 程序

`pnpm desktop:preview --fast` 走独立分支，后续快速构建只取消同分支旧运行。它编译桌面端和 CLI，按 Tauri 资源清单准备目录，检查 PDF、OCR、词典和助手后上传 `windows-fast-x64`。使用 `pnpm desktop:preview --fast --status` 获取下载链接。在已安装 WebView2 的 Windows x64 电脑上完整解压，运行目录里的 `oncology-assistant.exe`。测试程序与安装版共用用户配置，请用测试账号和知识库副本。

快速模式跳过 Linux、NSIS、开始菜单、卸载重装、发布和更新签名。需要检查安装行为、文件关联或提供试用安装包时，请运行不带 `--fast` 的完整试打包。

## 从 GitHub 网页打包

1. 在 [Actions → Desktop release](https://github.com/impulse-qq/oncology-assistant/actions/workflows/release.yml) 点 **Run workflow**，选择分支。默认只构建。希望先验证待合并的代码时，选择该分支即可。
2. 打开运行记录。Windows 和 Linux 分别编译，两种 Windows 安装包和 Debian 包分别在独立运行器上验收。构建后 **Artifacts** 就会出现 `installers-windows-standard-x64`（标准版）、`installers-windows-x64`（离线版）和 `installers-linux-x64`。等两端验收都通过、生成含校验清单及发布文案的 `release-metadata` 再下载。测试用的 ZIP 保存 7 天，解压后再安装。
3. 正式向用户提供某个版本时，先核对下文的版本准备步骤，在 **main** 上运行并勾选 **发布到 GitHub Releases**。工作流会重新构建和验收，给通过的提交创建版本标签，并在同一条 Release 中发布全部安装文件。默认分支在构建期间有新提交时，请从新提交重新运行。
4. 等待[公开下载检查](scripts/release/check-downloads.sh)通过。它会在独立运行器上以未登录用户的身份打开发布页，从正文检查五个安装包及校验清单的直链，下载文件并与构建清单核对。
5. 向用户提供[最新版本](https://github.com/impulse-qq/oncology-assistant/releases/latest)或对应版本的链接。发布较新版本后，更新[中文首页](README.md)与[英文首页](README.en.md)顶部的版本号、文件大小、安装包及校验清单直链，在未登录的浏览器中复查。

公开发布的 `0.x` 版本在标题和说明中注明“桌面预览版”。[GitHub 的 Latest 入口会排除标为 Pre-release 的版本](https://docs.github.com/en/rest/releases/releases#get-the-latest-release)，因此按版本号将最新公开版本设为 **Latest**。补发较低版本时只检查该版本的下载页，保留原来较新的下载入口。内部试用请使用默认的只构建模式。

也可向本仓库推送 `vX.Y.Z` 标签来发布。标签必须与桌面版本完全相同，提交必须已进入默认分支。选择一种入口即可。推送到 `build/desktop` 会自动试打包，后来的推送会取消该分支仍在运行的旧构建。普通 `main` 推送只触发日常 CI。

## 客户端更新签名

正式发布会在五个安装包通过验收后运行 `scripts/release/sign-updates.mjs`。更新清单沿用 Windows 离线版和三种 Linux 包。标准版供手动安装，包含在 SHA256SUMS 和构建证明中。脚本调用锁定的 Tauri CLI 签署四个更新文件和版本号，用客户端配置里的公钥复验，再生成内嵌签名和固定版本下载链接的 `latest.json`。普通试打包跳过签名，不读取签名密钥。不要在构建阶段启用 `createUpdaterArtifacts`，Linux AppImage 和 Arch 包在后续步骤才完成封装。

- GitHub Actions 仓库 Secrets 需要 `TAURI_SIGNING_PRIVATE_KEY` 和 `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`，分别保存 Tauri 私钥文件内容和密码。私钥及密码请分开离线备份，勿提交。更新签名不替代 Windows Authenticode。
- `src-tauri/tauri.conf.json` 的 `plugins.updater.pubkey` 必须与已安装客户端一致。更换公钥时先用旧私钥签发包含新公钥的过渡版本。若旧私钥丢失，旧客户端需从发布页手动安装。
- 第一次发布带更新器的版本时，现有用户仍要手动安装一次。下一次正式发布后，在测试环境使用前一版检查更新，确认下载、系统授权、重启、版本号和原知识库。不要用同一版本号覆盖已发布的文件。

## 按需跟进和本地复验

只试用某个平台时，在运行成功后下载该平台的 ZIP 和同次的 `release-metadata`，按[部署指南](DEPLOYMENT.md#选择安装包)核对所选文件。以下是需要持续跟进并下载五个包时的完整步骤。请使用目标提交的源码，在 Bash 中将 `run` 替换成链接末尾的运行编号。

```sh
run='<本次 Desktop release 运行编号>'
(
  set -eu
  repo=impulse-qq/oncology-assistant
  commit=$(git rev-parse HEAD)
  source=$(gh run view "$run" --repo "$repo" --json workflowName,headBranch,headSha \
    --jq '[.workflowName, .headBranch, .headSha] | join(" ")')
  test "$source" = "Desktop release build/desktop $commit"
  gh run watch "$run" --repo "$repo" --exit-status --compact
  out=$(mktemp -d)
  for name in installers-windows-x64 installers-windows-standard-x64 installers-linux-x64 release-metadata
  do
    gh run download "$run" --repo "$repo" --name "$name" --dir "$out"
  done
  scripts/release/verify-assets.sh "$out" --check-preview
  printf 'Verified files in %s\n' "$out"
)
```

`--check-preview` 核对五个安装包、校验清单和文案草稿。正式发布的 `--check` 还要求签名更新清单 `latest.json` 及其校验值。试打包应跳过签名、构建证明、发布与公开下载检查。

`release-metadata` 里的 `RELEASE.md` 是发布文案预览。没有对应公开标签时，请分享运行链接与提交号，并提醒试用者登录 GitHub 在 7 天内下载。不要把草稿里的链接当成试用包地址。归档时一并保存运行编号、提交号、清单和安装包。需要团队服务时，按[同版源码导出方法](DEPLOYMENT.md#团队部署)另取 `services/knowledge`。

## 版本准备

- 先更新[发布范围](PREVIEW.md)、[部署指南](DEPLOYMENT.md)、[安装说明](ONCOLOGY.md)和[工作台说明](docs/oncology-workspace.md)，核对[下载文案生成脚本](scripts/release/verify-assets.sh)。预览记录的标题与五个预期文件名使用目标版本。首页标明源码版本，安装包直链保留最近一次通过公开下载检查的版本。
- 更新 [Tauri 配置](src-tauri/tauri.conf.json) 的 `version`，例如 `0.2.1`。在[更新记录](src/lib/update/changelog.json)最前面写入同版标签、发布日期、中文和英文小标题与项目列表。内部 Rust 和 npm 版本沿用兼容约定，安装包和标签以 Tauri 版本为准。公开版本不重复使用旧版本号。
- 在仓库根目录运行 `node scripts/validate-release-changelog.mjs v0.2.1`，按目标版本替换参数。检查 `pnpm build` 和 `pnpm --dir docs build`。核对中英文更新说明，启动桌面后在 **设置 → 关于** 核对版本。
- 验收 0.2.1 时，在测试知识库按[三页演练](ONCOLOGY.md#用随包的三页演练试一次)用阅读笔记找回论文，保存疑问，重启后按下一步中的词回查第 2 页。对带研究档案的构建，再按[离线验收](DEPLOYMENT.md#离线验收)检查跟踪、重读和单条核查单。用独立副本确认完整 v3 保留研究档案、v2 保留疑问、v1 仅保留基础工作台。自动安装检查不覆盖这些人工步骤。
- 在仓库的 **Settings → Secrets and variables → Actions → Variables** 中，可设置用于 PubMed 请求的项目邮箱 `ONCOLOGY_NCBI_CONTACT`。请使用可公开、有人查收的地址。该值会编译进桌面程序，留空时沿用仓库的 noreply 标识，无法接收运维通知。扩大分发前请按 [NCBI 开发者说明](https://www.ncbi.nlm.nih.gov/books/NBK25501/pdf/Bookshelf_NBK25501.pdf#page=23)核对联系信息。
- 工作流使用 GitHub 自动提供的令牌。构建任务仅读取仓库，证明任务可签发 GitHub 构建证明，只有发布任务可写入标签和 Release。请勿把模型密钥、个人资料库、测试签名私钥或上游发布凭据放进源码或安装包。

## 产物和验收

| 产物 | 构建及验证 |
| --- | --- |
| `Oncology-Assistant_X.Y.Z_x64-standard-setup.exe` | 标准版缺少 WebView2 时联网安装。使用独立运行器执行与离线版相同的安装、启动和中文路径重装检查。运行器已带 WebView2，无法覆盖缺少运行时的情况。 |
| `Oncology-Assistant_X.Y.Z_x64-setup.exe` | Windows Server 2025 x64、MSVC、NSIS。安装包内含 [WebView2 离线安装程序](https://v2.tauri.app/distribute/windows-installer/)。先装到当前用户的默认目录，再卸载并重装到含中文和空格的目录。两次都从开始菜单打开，检查版本、运行库、阅读功能和中英文切换。重装后应恢复上次选用的语言。 |
| `Oncology-Assistant_X.Y.Z_amd64.deb` | 在 Debian 12 中编译，在新的 Ubuntu 24.04 运行器安装，检查桌面入口、PDF 及 Xvfb 中的窗口。 |
| `Oncology-Assistant-X.Y.Z-x86_64.AppImage` | 复用 Debian 安装树，固定 appimagetool 1.9.1 和 type2-runtime 20251108，先核对工具散列。便携包依赖系统的 GTK 和 WebKitGTK 等组件。 |
| `oncology-assistant-bin-X.Y.Z-1-x86_64.pkg.tar.zst` | 用 Tauri 的 PKGBUILD 和同次编译结果构建。非 root 账号运行 makepkg，保留 Arch 运行时依赖。 |
| `latest.json` | 正式发布时提供。客户端通过 `releases/latest/download/latest.json` 读取，按系统和安装包类型选择下载。 |
| `SHA256SUMS` | 列出五个安装包，正式发布时还包含 `latest.json`。公开发行时，每个文件的 SHA-256 均用于[构建证明](https://github.com/impulse-qq/oncology-assistant/attestations)。 |

[桌面验收脚本](scripts/release/check-desktop.mjs)让已安装的桌面程序和内部助手各自用新的缓存目录解析四份随包 PDF，检查普通页与扫描页中的 `READ-204`、扫描页中文和识别索引、两篇大模型演练中的 `Orion-7B` 与 `Vega-3B`、词典、语言文件散列及第三方声明。内部助手另测导入、回查与抽取。[Linux 包比对](scripts/verify-linux-preview.sh)解出三份包，除类型标记和便携运行时许可外，要求所有共享文件相同。

Windows 云端构建用一次 Cargo 调用编译桌面程序和内部助手，共享依赖的编译结果。Tauri 在打包前通过 `beforeBundleCommand` 把独立的 `agentero-cli.exe` 放入资源目录。OCR 语言文件按清单缓存，每次构建都核对 SHA-256。ACP 适配器按系统、架构、Node 版本、依赖清单和准备脚本缓存，命中后复核依赖树摘要，异常时重新安装。Actions 摘要列出各阶段秒数，下载 `windows-cargo-timings` 可查看各 crate 的编译耗时。工作流已统一关闭 LTO，使用 16 个代码生成单元和优化级别 2。Windows 试打包只调整工作区 crate，完整试用安装包用级别 1，快速 ZIP 用级别 0，外部依赖仍用级别 2。快速 ZIP 适合功能验证，性能测试请使用正式配置。Tesseract 和 Leptonica 的原生构建目录在 Cargo 之外，按架构、MSVC 版本、Rust 编译参数和 Cargo.lock 单独缓存。试打包与正式构建分开缓存 Rust 依赖，首次运行可能较慢，摘要会标明是否精确命中。`build/desktop` 的 NSIS 试用包用 zlib 加快压缩，体积可能略大。正式发布沿用 LZMA，两种流程都用同一份编译结果依次封装离线版和标准版。仅离线版包含 WebView2 离线安装程序。若标准版没有变小则停止上传。

[Windows 验收脚本](scripts/release/check-windows.ps1)通过系统自带的 UI Automation 点击欢迎页按钮，确认页面标题和语言设置。每次卸载都要移除应用链接和快捷方式，保持设置文件的散列、原版 Agentero 的链接和文件夹菜单注册不变。`build/desktop` 试打包时会额外保存一张空配置下的应用窗口截图，方便检查中文显示。

重装目录和测试缓存路径都包含中文及空格。OCR 引擎通过 C 运行库读取语言文件。两个可执行程序共用[应用清单](resources/packaging/windows-app.manifest)，让原生库按 UTF-8 处理文件名。[微软说明](https://learn.microsoft.com/zh-cn/windows/apps/design/globalizing/use-utf8-code-page)列出了支持此设置的系统版本。

[构建证明](https://docs.github.com/en/actions/how-tos/secure-your-work/use-artifact-attestations/use-artifact-attestations)可用于核对来源。Windows Authenticode 证书需单独配置，此预览版会提示用户尚无代码签名。历史 Linux 本地包的 OpenPGP 测试密钥不参与 GitHub 发布。

## 异常处理

- 任一平台构建或验收失败，发布任务跳过。先查第一个出错步骤。外部服务临时故障可在原记录点 **Re-run failed jobs**。改动代码后应从新提交重新构建。
- [发布脚本](scripts/release/publish.sh)先核对标签和清单，创建草稿并上传，最后比对 GitHub 返回的全部七个文件名和散列。若上传或比对失败，请查看草稿和日志。确认是本次失败产生的草稿后，在 GitHub 中单独清理该草稿再重试。脚本不覆盖已存在的版本或强制移动标签。
- 公开下载检查失败时，版本已经发布。先核对 Latest 跳转、正文直链、附件和 `SHA256SUMS`。网络故障恢复后可以单独重跑失败的检查。若文件校验不符，暂停分发并排查原因。
- 已发布的版本发现问题时，保留原版本记录，使用新版本号发行修复包。预览版手动升级，提醒用户导出工作台并备份整个知识库。
