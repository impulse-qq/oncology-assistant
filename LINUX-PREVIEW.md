# Linux 预览版维护说明

桌面包依赖、校验和试用步骤见[部署指南](DEPLOYMENT.md)。阅读流程见 [ONCOLOGY.md](ONCOLOGY.md)。GitHub 上的 Windows 与 Linux 双平台发布见[发布说明](RELEASING.md)。代码入口和离线指南适用于 0.2.1。历史 Linux 环境、安装实测和测试签名对应 0.1.4。

## 研究档案开发版

从[操作手册](docs/oncology-research-desk.md)核对入口和外发范围。试用包可继续沿用 0.2.1 元数据，交付时另标提交号，使用新的练习库。首次写入个人档案会生成工作台 v3 数据，降级前保留 v3 及原始文件。[知识服务](services/knowledge/DEPLOYMENT.md)使用同一提交单独部署。Linux 打包无需安装 Python 依赖、数据库、图扩展、模型或后台执行进程。

构建后用同一工具链和编译参数比较 GUI、CLI 与最终 AppImage。检查包内没有 `services/knowledge`、Python 环境、发布私钥、访问令牌或工作台数据库。离线验收先查术语和 PDF，再走疑问保存、重启、撤回影响及核查单。团队验证使用独立测试库，对照 SQL 与图查询，另测图索引尚未更新时的撤回。勿将本机测试包当成签名发布包。

## 桌面与服务同机验证

本机调试知识服务时，示例使用 `http://127.0.0.1:18765`，避免与桌面 MCP 默认端口 `8765` 冲突。连接账户请用单独的测试文库。仅测试打包时保持服务关闭。启用图和团队抽取的验证步骤见[管理员手册](services/knowledge/README.md)。

测试包可用 `--appimage-extract-and-run` 临时解压。它仍会访问当前用户的配置与数据库。使用隔离测试账户或独立的 XDG 目录和空知识库。核对扫描件的英文编号和中文原图，再检查未嵌入中文字体的 PDF。Arch 系统可检查 `/usr/share/fonts/noto-cjk/NotoSansCJK-Regular.ttc` 等系统字体。能提取文字不保证原页显示完整。

## 代码位置

| 范围 | 入口 |
| --- | --- |
| 追踪、去重、快照、检索、引文验证、CSV | [前端无界面模块](src/lib/paper/oncology) |
| 阅读、复习、检索、服务设置与恢复界面 | [工作台](src/components/library/oncology) |
| 知识库对话、个人核查与疑问记录 | [交互界面](src/components/library/oncology/dialogue)、[检索、选段与发送](src/lib/paper/oncology/dialogue)、[文件和批注查找](crates/agentero-core/src/features/oncology/clues.rs)、[试验口径](evaluation/oncology/dialogue/protocol.md) |
| 从论文卡片回查批注 | [仅展开时读取](src/components/library/oncology/reader-marks.tsx)、[按主文件筛选](src/lib/pdf/annotation-ref.ts)、[返回原页或图表区域](src/lib/workspace/actions/citation-actions.ts) |
| PDF 选区交接 | [阅读器](src/components/viewer/pdf/pdf-viewer.tsx)、[会话 UI 状态](src/lib/shell/ui-store.ts) |
| 扫描页与语言文件 | [阅读器本地识别](crates/agentero-core/src/features/paper/analyze/parse/scan.rs)、[扫描页索引](crates/agentero-core/src/features/pdf/ocr_index.rs)、[资源校验与暂存](scripts/prepare-tessdata.mjs) |
| PubMed 取回、PDF 文本与定位、模型请求及工作台数据库 | [Rust 核心](crates/agentero-core/src/features/oncology)、[桌面命令](src-tauri/src/features/oncology.rs) |
| 打包标识与资源 | [Tauri 配置](src-tauri/tauri.conf.json)、[演练 PDF](src-tauri/practice/reading-practice.pdf) |
| 评测定义、脚本与汇总 | [评测说明](evaluation/oncology/README.md) |

上游起点为 `poco-ai/Agentero@bbd017fb74911d36c0332e57856c1c6944460c1b`。产品在 `main` 上维护。应用版本以 Tauri 配置和本分支版本说明为准。保留上游内部 crate、包名、版本与知识库元数据目录，以减少跨模块改动。主程序名为 `oncology-assistant`，内置的 `agentero-cli` 位于应用资源目录。首次运行无需注册到用户 PATH。合并上游前复查标识、凭据、远程更新、账号、安装钩子和发布工作流的隔离。

### 怎样读这份 fork

第一次看代码时，建议先在[原版入口](src-tauri/src/app/mod.rs)找到应用初始化和窗口，再沿着一次真实阅读操作往回看。重点对照上游起点的同名文件，区分沿用的机制和本分支增加的流程。

1. 用「本地文献」导入演练 PDF。从[侧栏](src/components/shell/vault-sidebar.tsx)进入[工作台](src/components/library/oncology/workspace.tsx)，跟踪 [importLocalPdf](src/lib/paper/import-actions.ts) 到 [paper_import_local_pdf](src-tauri/src/features/paper/import/commands.rs)。通过[应用生命周期事件](src/app/bootstrap/lifecycle.ts)看论文入库和识别改名后，论文库与已打开标签页怎样一起更新。重点检查本地导入有没有额外发起联网请求。
2. 在第 2 页划词，观察[选区菜单](src/components/viewer/pdf/cards/selection-menu.tsx)如何交接当前知识库、论文路径、页码和原句。再读 [paperForSelection 和 addEvidence](src/lib/paper/oncology/workspace.ts)。区分 PubMed 题录 ID、论文库条目 ID 和证据所指的文件。替换 PDF 后，先确认旧页码已经停用。
3. 保存笔记，重启再点页码。顺着 [useReadingWorkspace](src/components/library/oncology/use-workspace.ts)、[桌面接口](src/lib/paper/oncology/api.ts) 和 [Rust 存储与定位](crates/agentero-core/src/features/oncology/mod.rs) 看版本冲突和摘录匹配。最后检查 [openOncologyExcerpt](src/lib/workspace/actions/citation-actions.ts) 如何复用阅读器。工作台数据与论文库文件分别备份。
4. 最后再看联网动作。订阅从 [PubMed 查询](crates/agentero-core/src/features/oncology/discovery.rs) 到 [collect](src/lib/paper/oncology/workspace.ts)，精读从[材料预览](src/components/library/oncology/analysis.tsx)到[服务请求](crates/agentero-core/src/features/oncology/model.rs)，再回到[原句校验](src/lib/paper/oncology/evidence.ts)。分别测试无摘要、断网、重复检索和引用不匹配。

## 构建与资源限制

分支的联网查询使用独立的项目标识。PubMed、PMC 的请求共享进程内至少 350 毫秒的发送间隔。由发布维护者在编译时设置 `ONCOLOGY_NCBI_CONTACT` 指定可联系的项目邮箱。本地预览使用仓库所有者标识的 noreply 地址，不能接收运维通知。公开分发前应换成受监控的地址，复核 [NCBI 接口规则与数据声明](https://www.ncbi.nlm.nih.gov/home/about/policies/) 和各学术服务的联系信息。同一公网出口上多台设备或进程的总请求量不在单一进程控制范围内。

本轮在 Debian 12 x86-64 的构建环境编译发行二进制，在 Arch 系主机用 Tauri 和 makepkg 封装。前端使用 Node 26.14.0、pnpm 12.29.0、Rust 1.101.0 和锁定依赖。使用系统 GTK 3、WebKitGTK 4.1、DBus、libsecret、编译工具和仓库要求的 OCR、PDFium 依赖。Pdfium、词典、适配器等文件在构建时预备，不在使用时下载。Windows、macOS 和移动端未按此流程构建。

先检查可用内存，在独立容器或带限制的 systemd scope 里构建。预览时将高负载任务串行化。容器上限 3,840 MiB，额外交换空间 256 MiB，3 个逻辑核心。原生检查和本地模型分别使用 3,840 MiB 上限和最多 128 MiB 额外交换空间。可用内存不足时先释放构建进程，再启动下一项。仅限制 Cargo 并发不能限制其他进程的内存。

面向使用 systemd 用户会话和 cgroup v2 的开发机，仓库提供可选的 [限额运行脚本](scripts/limited-linux-job.sh)。例如 `scripts/limited-linux-job.sh pnpm build`。同一用户通过该脚本启动的重任务共享互斥锁，内存不足或系统未应用限制时会退出。锁不管理由其他入口启动的进程。Docker 守护进程创建的任务须在容器上独立设限。使用桌面安装包无需运行此脚本。

普通单一发行版构建可在依赖齐全的环境中按以下顺序执行。构建器也可分离，跨环境时请同时复制目标发行版的内部助手和桌面程序。

```bash
export CARGO_BUILD_JOBS=1 RAYON_NUM_THREADS=2 NODE_OPTIONS=--max-old-space-size=3072
export CARGO_PROFILE_RELEASE_LTO=false CARGO_PROFILE_RELEASE_CODEGEN_UNITS=32
export CARGO_PROFILE_RELEASE_OPT_LEVEL=1
pnpm install --frozen-lockfile
pnpm tauri build --bundles deb,pacman --ci
```

本轮分离了编译和封装。先运行 `pnpm dictionary:stage`、`pnpm pdfium:stage`、`pnpm ocr:stage`、`pnpm adapters:stage` 与 `pnpm build`。按下面的顺序在目标环境构建，内部助手先就位，便于桌面构建脚本校验资源。保存两个二进制，封装环境中再次确认 `src-tauri/cli/agentero-cli` 是来自同一目标系统的版本。

[OCR 准备脚本](scripts/prepare-tessdata.mjs)从 [Tesseract 官方数据仓库的固定提交](https://github.com/tesseract-ocr/tessdata_best/tree/e12c65a915945e4c28e237a9b52bc4a8f39a0cec) 获取英文和简体中文识别文件，核对 [SHA-256 清单](resources/packaging/tessdata.json)。可将 `ONCOLOGY_TESSDATA_DIR` 指向预置的两个原始文件所在目录，离线准备资源。用 `node scripts/prepare-tessdata.mjs --verify` 仅检查已暂存的文件。保留[数据许可](src-tauri/notices/Tesseract-Data-LICENSE.txt)。缺少语言数据时，阅读器禁止自动回退到网络下载。

```bash
cargo build --release --locked -p agentero-cli
install -Dm755 "${CARGO_TARGET_DIR:-target}/release/agentero-cli" src-tauri/cli/agentero-cli
cargo build --release --locked -p agentero --bin agentero --features tauri/custom-protocol
install -m755 "${CARGO_TARGET_DIR:-target}/release/agentero" "${CARGO_TARGET_DIR:-target}/release/oncology-assistant"
pnpm tauri bundle --bundles deb,pacman --ci
```

在 `release/bundle/pacman` 用非 root 账号执行 makepkg，限制压缩并发。解出安装树后，使用 [便携封装脚本](scripts/package-linux-appimage.sh)。传入安装树根目录、已验证的 appimagetool、type-2 运行时和新文件路径。脚本仅修改临时目录内副本的 Tauri 类型标记并附带运行时许可。归档使用 Zstandard、两个压缩线程和 256 MiB 压缩缓存。

- [appimagetool 11d54c9](https://github.com/AppImage/appimagetool/commit/11d54c9acc7f246df1398050a4b880314ac76862) 的 x86-64 AppImage SHA-256 为 `e8c1169c4af66c3184d7ee110713d4be04befe671fa358e2c1591ee840553b03`。可解出后把 AppRun 作为工具路径。
- [type2-runtime fedfad5](https://github.com/AppImage/type2-runtime/commit/fedfad51acc2860b2916a1eef32ba4a500ff31ef) 的 x86-64 运行时 SHA-256 为 `617aa77314d57c8b8e4fae9c3f0b35af7b30d5529cb69e98f64f92510ed98a46`。对应[许可和依赖清单](resources/packaging/AppImage-Runtime-LICENSE.txt)随便携包分发。

## 交付前核查

1. 运行前端生产构建、`pnpm deps:check` 和 `pnpm exec vitest run --maxWorkers=1`。按 [AGENTS.md](AGENTS.md) 执行原生库、命令绑定、事件合约、监听器和变更相关的检查。测试使用独立 HOME 和 XDG 数据目录。
2. 对本地刚完成的构建用 [安装树核对脚本](scripts/verify-linux-preview.sh) 依次传入 deb、pkg.tar.zst 和 AppImage 的路径。脚本使用 ar、bsdtar、Python 3 及便携版自带的解包命令，只可检查可信文件。核对桌面入口、主程序和内部助手的可执行位、包类型、词典、PDFium、许可及演练材料。除包类型和便携版许可外，共享内容应逐文件一致。另在目标系统检查动态依赖。隔离运行桌面程序，避免误用开发机的 PDFIUM_LIB_PATH、模型配置或用户知识库。
3. 在隔离测试账户下检查首次启动、离线中文路径、同机原版、升级与卸载重装。用三份不同文档回查已保存的页码。升级前后分别校验原始 PDF 和批注。测试服务只使用虚构密钥与演练材料。
4. 只使用欢迎页和虚构材料的桌面截图，逐张查看后放入单独的演练目录。需要 `first-welcome-zh.png`、`practice-search.png`、`practice-page.png`、`practice-select.png`、`practice-excerpt.png`、`practice-marks.png`、`practice-related.png`、`practice-ocr.png`、`practice-preview.png`、`practice-materials.png`、`practice-coverage.png`、`practice-findings.png` 和 `practice-replayed.png`。

### 整理离线交付目录

[交付脚本](scripts/assemble-linux-preview.py)使用 Python 3.11 或以上版本，调用上面的核对脚本和 [Node 指南生成器](scripts/package-linux-guide.mjs)。只可传入本机刚完成并确认可信的构建。AppImage 名称须与版本一致。目标为源码树外的新目录。以下示例按顺序执行，不与编译或模型推理并行。

```bash
version=$(node -p 'require("./src-tauri/tauri.conf.json").version')
scripts/limited-linux-job.sh python3 scripts/assemble-linux-preview.py \
  "${CARGO_TARGET_DIR:-target}/release/bundle" \
  "$WORK/Oncology-Assistant-$version-x86_64.AppImage" "$WORK/screens" "$WORK/releases/$version"
```

脚本先复算公开评测，核对三个安装文件，生成「开始使用」和「检索评测」两份离线网页，放入四份演练 PDF（阅读、扫描件和两篇大模型论文）和两份公开 JSON 样例，再检查本地链接及文件校验值。知识库对话使用仓库内的[重启后续查截图](docs/public/assets/screenshots/oncology-practice-recall.png)和[跨篇对照截图](docs/public/assets/screenshots/oncology-dialogue.png)。另有[团队查询结果](docs/public/assets/screenshots/oncology-team-library.png)展示用公开编号补查的实际界面。评测资料按清单复制，包含对话摘要引用的七张公开记录表，禁止整目录复制本机数据。完成这些步骤后才会出现目标目录。

只更新图文说明时可单独调用 `node scripts/package-linux-guide.mjs <screens> <guide.html> [<report.html>]`。指定报告时，先按[交付脚本](scripts/assemble-linux-preview.py)准备报告旁的公开评测资料，演练和样例也会放在报告旁。省略报告时，指南内嵌对话评测摘要，省去逐项记录链接，演练和样例放在指南旁。两种方式都会在同一页面内嵌桌面部署、研究档案、知识服务部署和操作参考。对照 `services/knowledge/examples` 检查 `public-trials.sample.json` 和 `synthetic-unit.json`。同名文件内容不同会中止，请改用新的空目录。

交付前还需核查界面、版本说明和签名。校验清单用相对路径，签名和公钥放在「校验与签名」中。对清单和三个程序文件分别做分离签名，验证每份签名及清单内的文件。签名材料另行管理，脚本不读取密钥。正式发行前重新复核授权、发布者身份、更新源与回滚路径。本次测试密钥只用于本机预览。
