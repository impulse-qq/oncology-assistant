# 肿瘤学文献助手桌面产品路线图

> [项目手册](../ONCOLOGY.md)和[部署说明](../DEPLOYMENT.md)随仓库提供。下文的本机复核、发布产物和中断记录仅在原工作区可用。八个上游仓库位于工作区的 `references/`，目录名对应源码快照表的第一列。

2026-12-28 · 基于[原调研](research/technology-selection.md)与[源码快照](research/upstreams.tsv) · 产品交付方案

**[专业研究工作台 v0.2.1 桌面预览版](https://github.com/impulse-qq/oncology-assistant/releases/tag/v0.2.1) 已公开发布。** [Windows 64 位](https://github.com/impulse-qq/oncology-assistant/releases/download/v0.2.1/Oncology-Assistant_0.2.1_x64-setup.exe) · [Linux 三种格式](https://github.com/impulse-qq/oncology-assistant/releases/tag/v0.2.1) · [SHA256SUMS](https://github.com/impulse-qq/oncology-assistant/releases/download/v0.2.1/SHA256SUMS) · [GitHub 最新版](https://github.com/impulse-qq/oncology-assistant/releases/latest)

[打开安装与演练手册](../../releases/v0.2.1/开始使用.html) · [两页部署速查 PDF](../../releases/v0.2.1/说明与评测/部署速查.pdf) · [本机安装文件](../../releases/v0.2.1) · [手册、虚构材料和服务源码](../../releases/v0.2.1/Oncology-Assistant-v0.2.1-部署与演练.zip)。资料 ZIP 不含安装包。

个人从[桌面部署与离线验收](../DEPLOYMENT.md)开始。用[知识库对话](../ONCOLOGY.md#在新对话里接着查上次的疑问)按手记找到论文，再到[研究档案](../ONCOLOGY.md#研究档案与后续核查)核对术语、审核关联、跟踪疑问和导出核查单。参见[研究与设计](research/dialogue-overview.md)和[版本变化](../PREVIEW.md#版本变化)。

团队按[独立服务部署与恢复](../services/knowledge/DEPLOYMENT.md)安装。桌面只连接 API。数据库和可选的图查询、模型执行进程留在服务器。桌面升级前分别保存工作台完整 JSON 和含隐藏目录的知识库副本。

此前的 [0.2.1 试用构建](../../releases/0.2.1/开始使用.html)也显示 0.2.1。请使用对应构建的校验清单。更早的复核资料见[旧版手册](../../本机复核/0.2.1/开始使用.html)、[旧版演练包](../../本机复核/Oncology-Assistant-0.2.1-离线手册.zip)和[版本截图](../../本机复核/0.2.1/本机版本核对.png)。

旧版资料保留在 [v0.1.5 发布页](https://github.com/impulse-qq/oncology-assistant/releases/tag/v0.1.5)和[本机图文指南](../../releases/0.1.5/开始使用.html)。

如果 GitHub 的 Assets 没有加载，请点发布说明顶部的蓝色 Windows 下载标题或 Linux 表格中的链接。[旧版本下载页截图](../../本机复核/GitHub下载页.png)标出了各平台的入口。[仓库首页](https://github.com/impulse-qq/oncology-assistant#readme)也提供安装包直链。

旧版 [Windows 快速上手](../../releases/0.1.5/说明与评测/Windows快速上手.pdf)中的链接、二维码和文件校验值仅适用于 0.1.5。

Windows 用户双击安装包，选择简体中文，在开始菜单打开 **Oncology Assistant**。首次可新建空知识库，在「本地文献」添加演练 PDF，加入待读并选中，搜索 `READ-204`，再从保存的摘录回到第 2 页。阅读、批注、检索、对比和复习无需终端、开发环境、独立 Agent 或模型密钥。PubMed 追踪需要联网，生成式精读需要在设置里选择兼容模型。预览版手动升级，Windows 可能提示未知发布者。

产品代码与验证边界见[开发与发布进度](#开发与发布进度)。排查本次任务中断及恢复过程见[构建中断与恢复记录](../../local-records/构建中断与恢复记录.md)。

## 下一阶段优先级（2026-12-28）

**下一步请真实读者隔一段时间用旧手记续查。** 观察忘记题名、换成另一种语言、换掉关键词或遇到相似论文时，能否辨认旧问题、发现误认并回到原文。记录找回结果、人工核查用时、判断是否改变。独立人工复核目前为 0 人。

0.2.1 已实现跨对话续查。读者可从手记、旧摘录和已存疑问找到论文，选取原句，按入库日期查补充材料，分别判断支持、反驳、资料不足或对象不同。AI 建议和个人判断分开显示，只有选段、预览并确认后才向工作台模型发送。疑问可连同出处、更正和下一步一起保存。

[开发版实测](oncology-dialogue-evaluation.md)中，31 篇英文论文配模拟中文手记，中文个人线索让目标进入前五的次数从只查题录的 11 次增至 31 次。另一组 18 道问题按整库排名选材，只有 3 道通过严格的整题初评。应保留人工选段与核查，优先改善中英文用词差异、大库找回及跨篇漏查，暂缓新增临床研究自动对比表。

## 产品形态决定选型

| 方案 | 适配交付要求的成本 | 决策 |
|---|---|---|
| 基于 Agentero 二次开发 | 已有 PDF、笔记、知识库和桌面打包。主要新增医学功能、内置 AI 调用和独立发布维护 | 已采用。保留独立上游镜像，在 [oncology-assistant](https://github.com/impulse-qq/oncology-assistant) 开发和发布 |
| 新建独立桌面应用 | 可掌控交互，但要重建阅读、批注回链、全文索引及升级迁移 | 仅在上游无法独立分发核心资源，或主要流程无法解除外部依赖时评估 |
| 原版 Agentero 配外部脚本 | 适合内部验证，用户要协调多个工具和配置 | 不作为交付方案 |
| 基于 LDR 开发 | 可复用科研搜索与订阅，仍需整合桌面阅读、离线批注和服务生命周期 | 用作效果对照，首版不随包部署 |

**阅读器从第一天就有。** 在产品分支中直接保留原有论文库、PDF、划词翻译、图表批注和笔记回链。新功能进入同一侧栏和阅读器，不要求用户另装官方 Agentero。肿瘤学逻辑放在单独模块，通过现有任务和数据接口连接，减少后续合并上游时的冲突。

## 用户打开后看到什么

| 界面 | 用户操作 | 预期结果 |
|---|---|---|
| 首次启动 | 选择语言和外观，创建本地知识库，进入肿瘤学工作台 | 在「本地文献」添加演练或自己的 PDF。建库不用配置 AI |
| 前沿追踪 | 检索或订阅 PubMed 主题，筛选后点「加入待读」 | 题录去重，区分摘要与已有全文。可查看来源、关联本地 PDF、回看检索批次 |
| 待读与本地文献 | 打开原文，划词、摘录、框选图表、写批注 | 从已保存的证据或 PDF 批注点击页码回到原处。英文查词使用本地词典 |
| 知识库对话（0.2.1） | 查手记和已存疑问，选段、核对、保存下一步 | 新对话可以按记号继续，点击出处回查。未配置模型也能完成 |
| 研究档案（0.2.1） | 核对术语与研究关联、审核关系候选、跟踪疑问和更正 | 原句、出处和个人判断可回查。撤回依据后可检查受影响的判断，导出 Markdown 核查单 |
| 证据检索与医学精读 | 选择 1–4 篇，查找原句或按模板准备材料，先核对入选篇数 | 未设模型仍能看原文、写提纲。有模型时主动确认发送，逐条核查解读，按选择保存与导出 |
| 研究对比 | 查看摘要中的人群、终点、随访等线索，对照笔记、摘录或共同注册号 | 保留缺项，点页码回查，导出表格。实际样本重叠须自行核实 |
| 本周简报与复习 | 查看新增、标记已读、设定复习日期 | 从复习列表回到原文。下次打开相应知识库时补查已启用的订阅，最长 366 天 |
| 设置与备份 | 配置模型、测试连接、备份或恢复工作台 | 模型设置可跳过。工作台快照不含 PDF、知识库笔记和密钥，另备份完整知识库 |

## 交付依赖与设计取舍

1. **桌面外壳**。在[产品 Tauri 配置](../src-tauri/tauri.conf.json)中独立打包，通过[逐文件检查](../scripts/verify-linux-preview.sh)核查 PDFium、词典、适配器、扫描识别资源和[第三方声明](../src-tauri/notices/THIRD_PARTY.md)。内部辅助程序由应用管理，不要求用户配置 PATH 或运行命令。
2. **AI 能力**。上游[对话](https://github.com/poco-ai/Agentero/blob/bbd017fb74911d36c0332e57856c1c6944460c1b/docs/content/docs/usage/agents/index.mdx)依赖电脑上已安装并登录的 Agent，[精读](https://github.com/poco-ai/Agentero/blob/bbd017fb74911d36c0332e57856c1c6944460c1b/docs/content/docs/usage/agents/deep-read.mdx)还依赖可解析的正文。工作台有[独立模型设置](../src/components/library/oncology/settings.tsx)。密钥默认只在当前会话使用，主动选择保存才放入系统凭据库。选段和预览在本机完成，发送前确认问题、题名和原文片段。可在本机识别英文及简体中文扫描页，须对照原图核查。
3. **检索和任务**。复用 Rust 的 PubMed 接口，在应用内实现订阅、增量记录、去重和周报。用户无须安装 LDR、Python、Docker 或 MCP 服务。断网保留本地阅读、批注、笔记和已有资料复习，联网功能明确标注。首版不承诺关机时持续追踪。
4. **独立发布**。产品名、图标、应用 ID 和数据目录独立。Windows 采用面向当前用户的 NSIS 安装包，内含 WebView2 离线安装程序，不启用[上游资源管理器菜单](https://github.com/poco-ai/Agentero/blob/bbd017fb74911d36c0332e57856c1c6944460c1b/src-tauri/nsis/hooks.nsh)。Linux 保留 Debian、Arch 和 AppImage 三种格式。[GitHub 打包流水线](../.github/workflows/release.yml)在两端验收通过后才发布同一版本。预览版从「设置 → 关于 → 下载桌面版」手动升级。正式版仍需验证代码签名、更新源和升级失败恢复。
5. **后续引擎**。SAG2、PaperQA 仅在效果验证后选配。需要独立进程时按平台封装所需运行时，应用负责启动、健康检查、停止和版本升级。不能满足单包交付的能力暂不加入正式版。
6. **可选团队服务**。Python 3.12 与 PostgreSQL 18 可提供签名目录和按文库授权的关系查询。需要两跳图查询时在数据库侧选装 Apache AGE。团队抽取使用独立账号和进程，逐次征得共享和模型发送授权。个人离线工作台无须部署这些组件。

## 里程碑与放行条件

| 阶段 | 交付物 | 验收 |
|---|---|---|
| M0 可安装原型 | 在优先平台制作独立标识的测试安装包，核查资源和外部依赖 | 干净系统从安装到打开 PDF、批注、重启回查，全程无终端、无需原版和开发工具。不能通过先解决打包问题 |
| M1 追踪与阅读 | 主题订阅、待读队列、入库、阅读、周报、复习 | 同批记录重复导入不产生副本。三篇论文一周后均能从笔记回到原处。网络失败可重试 |
| M2 医学精读 | 内置模型设置、正文提取、结构化笔记与多文献对比 | 无外部 Agent 的机器上可通过界面完成模型配置、精读、核查、保存和导出。断网或密钥失效不影响手工阅读 |
| M3 发布候选 | 经过签名的目标平台安装包、内置引导、示例与帮助、版本说明、备份恢复和升级路径 | 在干净系统及安装原版的系统分别验证安装、升级、卸载、重装和数据隔离，覆盖中文路径、普通用户权限和离线场景 |
| M4 增强检索 | 按下文评测决定是否内置额外引擎 | 对照有增益且安装包、启动时长和内存占用可接受，重新通过 M0–M3 验收 |

用户以 Windows 为主，优先验收 Windows x64 的安装、首次打开、中文路径和卸载，再与 Linux x86-64 一起发布。模型服务由试用者选择，可以跳过。暂不随包分发生成模型权重。商用费用承担方式和正式代码签名身份仍需后续决定。

## 内部评测参考（无需用户操作）

- **Agentero** 的 [CLI](https://github.com/poco-ai/Agentero/blob/bbd017fb74911d36c0332e57856c1c6944460c1b/docs/content/docs/usage/advanced/cli.mdx) 已有候选检索、按标识导入、JSON 读取和引用回查。[生物医学范围](https://github.com/poco-ai/Agentero/blob/bbd017fb74911d36c0332e57856c1c6944460c1b/crates/agentero-core/src/features/paper/scholar_api/search.rs#L85) 混合 PubMed、Semantic Scholar 和 Crossref，比较时单列来源。评测可用临时 Vault，产品走已有核心接口。
- **LDR** 的 [MCP search](https://github.com/LearningCircuit/local-deep-research/blob/d62861065d665d726bfeb35ea4c6cd9225e64654/src/local_deep_research/mcp/server.py#L759) 默认 10 条，返回标题、链接、片段。[引擎构造参数](https://github.com/LearningCircuit/local-deep-research/blob/d62861065d665d726bfeb35ea4c6cd9225e64654/src/local_deep_research/web_search_engines/engines/search_engine_pubmed.py#L227) 默认也是 10 条，[应用配置](https://github.com/LearningCircuit/local-deep-research/blob/d62861065d665d726bfeb35ea4c6cd9225e64654/src/local_deep_research/defaults/default_settings.json#L3204) 则为 20 条，开启查询优化、关闭全文获取。每次记录入口、实际参数和返回数。先用 list_search_engines 确认可用源，分别测试直接搜索和研究报告。拿不到最终检索式时标记未知，保留独立 PubMed 基准。
- **SAG-Wiki** 的 [MCP](https://github.com/Zleap-AI/SAG-Wiki/blob/5fdc636170182e32e8de796d242f710c92a0f34d/docs-site/content/docs/mcp-guide.mdx#L67) 支持 deep、fast 和按行 read。行号只定位索引文本，需另验 PDF 页码。[扩展轮数](https://github.com/Zleap-AI/SAG-Wiki/blob/5fdc636170182e32e8de796d242f710c92a0f34d/docs-site/content/docs/search-settings.mdx#L29) 在设置中切换，fast 不能替代 deep 零轮对照。用 [SAG-Benchmark](https://github.com/Zleap-AI/SAG-Benchmark/blob/bb7f82751ba1576219f9d9ebd021128603d130c3/README-CN.md) 参考消融方法。
- **PaperQA** 通过 [Docs.aadd / aquery](https://github.com/Future-House/paper-qa/blob/c692d0dfeac4a0296599f7fe21a253a58b7ac12a/README.md#L467) 在隔离环境跑同一批文件。记录引用上下文能否还原到原文，无法取得候选排名时只评答案，召回率记为不可测。
- **BioMCP** 仅在需要补查注册记录时试 [get trial](https://github.com/genomoncology/biomcp/blob/cf60cf43b22bd9fae2411748196cf1078b64f11d/tests/compatibility/1.0.0/commands.md#L3677)。[ScholarQA](https://github.com/allenai/ai2-scholarqa-lib/blob/403da6218efd88f200507317c36d14cbde81e516/README.md#L92) 涉及外部检索和模型配置，[PubMed RAG](https://github.com/google/pubmed-rag/blob/909b6e280b0f78ebc32fe4756513c859fe078491/README.md) 依赖 BigQuery 与 Vertex AI，首版均不部署。

### 评测设计

- 发现能力取同一主题最近 30 个完整自然日，保存日期字段、检索式、PMID 和人工必读清单。对照 PubMed 固定检索、LDR 和产品内检索。
- 证据能力选 30–50 篇获准使用的英文全文，单篇、对比、反例、证据不足各 3 题。对比产品基线、SAG2 deep 零轮与一轮、PaperQA，中英文共 96 次问答。关闭外部文献搜索，记录模型、预算与参数差异。

### 验收口径

1. **追踪**。必读召回率目标 ≥90%，同时展示命中数与分母，分母为零时换窗口复测。各入口先按相同条数比较，再单独评估完整工作流。记录重复数和额外有效论文，人工复核新增结果。超时、限流和截断必须显示，不能当成零新增。
2. **核查**。入选项均有可回查来源，摘要冒充全文为零。按陈述逐条核查，引用支持率目标 ≥95%，另列无引用的关键陈述。只有实际读到对应正文才能给出全文定位，只有题录时不生成研究结论。
3. **阅读**。三篇论文在第 7 天均能从笔记返回原段或图表，记录秒数及复制次数。并列时选核查时间更短、步骤更少的方案。
4. **推理**。按标注段落统计关键证据与反例 Recall@10，分别报中英文结果、拒答表现、单题费用与耗时。反例召回提升至少 10 个百分点且引用支持率不下降，才进入扩大样本复测。仅三道反例题，不能据此长期绑定引擎。

## 数据归属

复用 Agentero 的论文库与笔记。新增订阅、证据和复习数据通过带版本的应用模块维护，避免双份资料库。

| 数据 | 最少保存内容 | 规则 |
|---|---|---|
| 检索批次 | 主题、原查询、实际查询、时间窗、日期字段、来源、参数、原始响应位置、状态 | 保留快照供离线重放，成功后才推进进度 |
| 论文 | 本地 ID、PMID、规范化 DOI、标题、年份、来源链接、可选 NCT | PMID 或 DOI 一致且无冲突才自动合并。标题相近或标识冲突交人工。同一 NCT 下不同论文分开保留 |
| 证据 | 论文 ID、陈述、原文摘录、材料层级、页码或章节、方向、人工核查状态 | 区分人群、阈值、终点和随访。相反结果并列，证据不足明确留空 |
| 已存疑问 | 主论文、日期、核查与更正、下一步、选用的原句和出处 | v2 和 v3 保留疑问，v1 不含疑问。恢复会替换目标工作台，聊天全文与 AI 草稿不会自动保留 |
| 研究档案 | 本库术语、定义、关系、审核、跟踪和启用的目录 | 有研究档案时保存 v3。v1、v2 兼容副本均省略研究档案，团队服务另行备份 |
| 阅读状态 | 待筛、入选、已导入、已读、待复习、工作台引用 | 导入成功后才记已导入，引用失效时回退来源链接 |

## 开发与发布进度

在 [oncology-assistant](../README.md) 基于 Agentero 的 `bbd017fb7` 开发。八个参照仓库的提交号记录在 [upstreams.tsv](research/upstreams.tsv)。保留桌面阅读和笔记功能，新增工作台、独立数据目录和产品发布配置。[阅读源码的顺序](../LINUX-PREVIEW.md#怎样读这份-fork)从安装入口和工作台开始。

- [安装与演练](../ONCOLOGY.md) 和 [发布验证记录](../PREVIEW.md) 说明安装、升级、已验证的范围及限制。
- 0.2.1 已更新[桌面版本](../src-tauri/tauri.conf.json)和[中英文更新记录](../src/lib/update/changelog.json)。Linux 本机断网检查了版本号、重启后的疑问找回和 PDF 原页定位。用 0.1.5 在含中文和空格的路径保存阅读笔记与复习日，0.2.1 在原路径读到相同内容并能继续查找。
- [0.2.1 的持续集成](https://github.com/impulse-qq/oncology-assistant/actions/runs/52198133592) 通过 10 项检查。[公开发布](https://github.com/impulse-qq/oncology-assistant/actions/runs/52203728884)使用提交 [`294f13238`](https://github.com/impulse-qq/oncology-assistant/commit/294f13238a89d53ff084e265a5b7c00005bfba38)，在 Windows Server 2025 验证默认安装、开始菜单启动、卸载和中文路径重装，在 Ubuntu 24.04 安装启动 Debian 包。发布流程为四个安装文件生成构建证明，并在发布后检查公开下载。Windows 安装包未做代码签名，个人电脑跨版本升级仍待验证。
- [发布前试用](https://github.com/impulse-qq/oncology-assistant/actions/runs/52198135392)及[本机校验记录](../../releases/0.2.1/开始使用.html#verify-kit) 记录了独立服务、普通表、图查询和模拟模型演练。使用隔离的测试库，未对外部署。
- [检索对照与证据记录](../evaluation/oncology/README.md) 包含固定主题追踪、两批正文、题目、评测参数和选择依据。
- [0.1.5 源码](https://github.com/impulse-qq/oncology-assistant/commit/7a61a3195425ac0b8d8a649e6690fab935b225a2)通过 [10 项持续集成检查](https://github.com/impulse-qq/oncology-assistant/actions/runs/52007065916)和[双平台构建、安装及发布的 8 项检查](https://github.com/impulse-qq/oncology-assistant/actions/runs/52011621281)。[发布手册](../RELEASING.md)说明如何试打包、发布新版本和处理失败的构建。
- 0.1.5 曾在 GitHub 显示为 Latest。[公开下载复测](https://github.com/impulse-qq/oncology-assistant/actions/runs/52044999389)验证了未登录用户可以从首页、Releases 列表及 Latest 找到 Windows 安装文件。Windows 与 Ubuntu 分别核对了公开下载，四种安装包均与原始构建清单相符。后续发布会在独立运行器上复查公开直链和文件校验值。
- [0.1.5 本地交付目录](../../releases/0.1.5)里的四个安装文件来自公开下载页。已核对[安装包校验清单](../../releases/0.1.5/SHA256SUMS)、GitHub 文件摘要和构建证明。可查看[公开版 Windows 重装复测](https://github.com/impulse-qq/oncology-assistant/actions/runs/52019386580)、[带截图的本机安装验收记录](../../releases/0.1.5/说明与评测/安装验收.html)和[离线检索评测](../../releases/0.1.5/说明与评测/检索评测.html)。另有[本机指南与评测文件校验清单](../../releases/0.1.5/GUIDE-SHA256SUMS)。
- 历史 Linux 本地预览版 [0.1.4](../../releases/0.1.4)、[0.1.3](../../releases/0.1.3) 和 [0.1.2](../../releases/0.1.2) 保留在原目录。换版前请导出工作台、关闭应用并备份整个知识库，避免用旧版直接写入新版资料。

| 阶段 | 做到了什么 | 验证边界 |
| --- | --- | --- |
| M0 | Windows 与 Linux 独立图形程序。随包提供 PDFium、英文与简体中文 OCR 资源、词典、演练和内部助手。在 Windows 桌面中创建中文路径知识库，导入虚构 PDF、检索、保存高亮句并打开第 2 页。在没有开发环境、没有安装 Agentero 的 Ubuntu 普通用户目录完成阅读、批注和重启回查。 | Windows 安装器内含 WebView2 离线安装程序。Linux 依赖系统组件，包管理器可补齐依赖。离线演练不考核在线检索和模型服务。 |
| M1 | 工作台提供 PubMed 主题订阅、检索批次、查重、待读、复习与周报。重复刷新新增 0 条。0.1.4 [回查三条摘录和三处图表批注](../evaluation/oncology/observations/reader-014.json)，六次均回到原位，用时 0.69–1.25 秒，未用剪贴板。 | 第七天测试只改了隔离进程的日历时间，图表批注另测退出重启和跨版本保留。真实使用一周后的留存与人工核查时间待验证。 |
| M2 | 本机检索、相关英文词补查、英文查词、空白提纲、摘要与摘录对比、共同注册号线索、按选择发送材料、引文检查和导出。0.1.4 按篇展示材料、可定位的引文与实际导出的来源。 | 无需安装外部 Agent。生成式解读须选择兼容模型服务，用户自行决定能否向该服务发送材料。找到引文不能证明解读正确。 |
| M3 | 0.1.5 同时发布 Windows 安装器和三种 Linux 格式。Windows Server 2025 自动化复测中，卸载重装后从已存摘录回到 PDF 第 2 页，扫描演练定位到第 1 页。Linux 在 Debian 12 环境打包，Ubuntu 24.04 安装启动，Arch 从 0.1.4 升级、卸载和重装，并打开 AppImage。 | 当前为 x86-64 预览版。Windows 尚无代码签名，手动升级。Windows 10 和 11 个人电脑、不同版本间的 Windows 升级、macOS 和 ARM 未验收。 |
| M4 | 对比 PubMed、RSS、LDR 和原版题名查找，另测两套报告配置。完成两批共 72 篇公开授权全文的检索验证。四路统一问答 96 组，另有 24 组 PaperQA 原生回答、36 次工作台提示测试和安装版 24 次 PDF 提问。 | 保留内置检索和按需补查。未达到自动采纳解读的证据要求。筛选清单和语义判读仍需独立研究者复核。 |

性能记录沿用 Ubuntu 上的 0.1.4 [空配置三次启动](../evaluation/oncology/observations/startup-014.json)。欢迎页出现时间中位数为 1.16 秒，启动后进程合计 PSS 中位数为 428 MiB。Windows 端尚未做同条件对照。

### 上游同步策略

**定期选择性吸收上游高价值提交。** 每次规划桌面版本时复查 [Agentero 主分支](https://github.com/poco-ai/Agentero/commits/main/)，发现可能导致资料丢失或错误归并的问题时提前评估。优先处理知识库读写、PDF 定位、离线 OCR、文献导入和跨平台稳定性。

1. 从上次审查的提交开始比对，另查之前暂缓的改动。核对补丁依赖和本地已实现的功能。审查进度与实际合入范围分开记录，避免把审过的提交误当成已合入。
2. 按目的分批试合并，在提交说明保留上游提交号。涉及同步协议、资料外发、工作台入口或发布配置时，先核对旧版兼容性和用户授权范围。
3. 用临时知识库验证相关流程。导入改动要复查旧库、重复导入、同名不同标识和离线行为。阅读器改动要复查缩略图、原页回跳和扫描页。按[发布流程](../RELEASING.md)分别验收 Windows 与 Linux。

2026-12-28 已审查 [基线至 3ba6adb74 的差异](https://github.com/poco-ai/Agentero/compare/bbd017fb74911d36c0332e57856c1c6944460c1b...3ba6adb74b83bfec5c513760cf52254c2c32bcce)。0.2.3 优先修复阅读和笔记，0.2.4 处理文献身份和出版日期。同步协议、通用证据引用、云端解析与 Agent 布局留待专项验证。各版范围见[桌面预览记录](../PREVIEW.md#版本变化)。

### M4 取舍

- **发现新论文**。在同一检索式下，基准和工作台都找回 26 条。工作台前十条两次分别命中 5/5 和 4/5 篇事后挑选的候选。首屏顺序会变，必须保留可回看的整批记录。尚无预先独立标注的必读清单，因此不宣称稳定达到 90%。
- **核对自动报告**。LDR 的[默认报告](../evaluation/oncology/observations/report.json)和[按来源组织的报告](../evaluation/oncology/observations/report-sources.json)分别用时 132.2 分钟和 21.5 分钟。默认配置的首次查询已换成最近五年发表日期条件。第二套配置首次保留了检索式和入库日期，检到候选 5/5，最终来源表只留下 3/5。默认配置的来源表为 0/5。来源表未逐句核查。订阅继续保留原式和完整批次，避免用报告书目代替检索记录。
- **查证据**。工作台在开发题上已找回 3/3 条反例。SAG2 多扩展一轮没有新增反例，小样本无法支持把额外推理服务放入安装包。第二批换问法时中文检索会明显下降，相关词补查有得有失，保留两套可切换的结果。
- **看回答**。工作台检索搭配统一评测用的小模型时，41 条陈述有 37 条能定位引文，初评 16 条可直接支持，另 5 条需要补看上下文。找得到引文远未达到 95% 的支持目标。沿用逐条勾选、保存待核查、分别查看原页与上下文的做法。评测服务没有随包安装。
- **在安装版读 PDF**。用 0.1.3 打开 9 份原始 PDF。在 24 次提问中，6 次因缺失指定标识没有发送。对另外 18 次，16 次的选段包含全部标注页。初评只有 7 次在每篇目标论文中都有一条直接支持且切题的解读，跨篇为 0/6。对格式合格回复中的 36 条陈述，14 条因引文无法定位被拦下，22 条可回查，11 条由原句直接支持。详见[安装版补测](../evaluation/oncology/holdout/PDF.md)与[逐项记录](../evaluation/oncology/observations/desktop-pdf.json)。这组结果不能并入四路统一评测。
- **据此修改界面**。0.1.4 把三个问题分开显示。发送了几篇、几篇有可定位的引文、选中的解读又引用了几篇。跨篇对比只剩一篇时禁止发送。重放 348 组检索、36 个请求和 4 道桌面题，覆盖只入选一篇、没有可定位结论、超长引文、选择导出和回到原页。这些复测验证的是界面与请求内容，没有证明模型的支持率提高。
- **复算与独立核查**。用表格软件查看[逐题记录](../evaluation/oncology/observations/questions.csv)。先做独立评估时，直接在浏览器打开[本机复核页](../../本机复核/独立复核.html)，在看比较结果前自行完成筛选和逐条判读。复核页包含原文片段，仅放在本机，不随安装包分发。

### 试用时优先核查

1. 用新知识库完成演练。确认能保存自己的笔记、回到同一处原文，并从备份恢复。用副本做迁移，工作台备份和含 PDF 的完整知识库都要保留。
2. 由研究者预先确定必读标准，在固定检索集合中独立筛选。对未读到正文的记录只依据实际材料标注。出现共同注册号时，检查真实的入组、时间与样本重叠。
3. 用[七天阅读回查表](../../本机复核/七天阅读回查.html)记录三篇论文的线索和页码。下载首日文件，第七天载入后再计时核查。人工核查时间包含窗口切换与阅读，另记复制次数。提前演练与逾期记录单列。
4. 用[PDF 解读复核页](../../本机复核/PDF解读复核.html)逐条核查 22 条可定位引文和 13 条证据缺口。请保留旁边的「PDF原文」目录，用页码开本地文件。下载复核进度后可以继续，做完再查看分组统计。生成的网页和原文只在本机使用。
5. 扩大试用前，以普通用户在实际 Windows 电脑上验证安装、重装、升级和资料恢复。另行配置可接收 PubMed 运维通知的项目邮箱，沿用当前项目标识期间不填写个人邮箱。正式版还需确认签名身份、更新通道和模型费用。根据独立检索、引文质量和安装成本决定是否增加随包引擎。
