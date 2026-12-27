# 忘记论文名以后，知识库能帮我找回什么？

2026-12-27 调研。这里记录开发前看到的路径和设计依据。题目、材料与验收口径见[实验方案](../evaluation/oncology/dialogue/protocol.md)。示例均为虚构的阅读练习。

后续可读[开发前设计](oncology-dialogue-design.md)和[开发版实测与局限](oncology-dialogue-evaluation.md)。下文“当前”指调研基线。

## 先回答一个具体问题

读者记得“上次觉得那篇 EGFR 文章有问题”，却想不起标题。值得找回的有三件东西。

- **为什么停在这里。** 上次写的是“人数相同，但没有看到逐人对应的编号”。从论文反推读者的想法会把一种合理猜测冒充成记忆。
- **哪句话可以检查。** 作者报告的是两个访视的观测数相等。读者还要核对是不是同一批人。显示保存过的原句、当前原文上下文、页码和文件状态，才能判断疑问是否仍成立。
- **这次多了什么。** 读者上次保存疑问以后，库中多了一份对照说明。先排除另一组人、同日先后不明的记录和只有题名的结果，再解释新增片段究竟回答了哪一部分。

第一项可直接读存过的文字。第二项需要可复现的定位。第三项需要明确时间和来源边界。只有“当时约好了下一步先看哪张表”这类在论文与笔记中都没有的信息，才需要另存讨论。保留完整聊天对这三个问题都没有天然优势。当前没有研究者访谈数据，以下是可以用桌面程序检验的产品假设。

## 开发前的真实数据路径

基线为 [5c50dce4d](https://github.com/impulse-qq/oncology-assistant/tree/5c50dce4dec0bbc748e8d3194a199ba3d0390935)。本地安装包对应的标签 [v0.1.5](https://github.com/impulse-qq/oncology-assistant/tree/v0.1.5) 指向 `7a61a3195`。核对标签到基线的 4 次提交，共 17 个文件有变化。与本任务直接相关的是 [7fb462bc6](https://github.com/impulse-qq/oncology-assistant/commit/7fb462bc6) 把本地知识库首页改为工作台。安装包首次打开有引导按钮，日常可从侧栏进入。两端的精读选段、模型调用、工作台数据结构、通用 Agent 发送代码没有差异。以下代码链接固定在旧提交，以便和新实现对照。

### 从输入到回查

| 环节 | 阅读器里的通用 Agent | 工作台证据检索和医学精读 |
| --- | --- | --- |
| 输入 | [当前文件](https://github.com/impulse-qq/oncology-assistant/blob/5c50dce4dec0bbc748e8d3194a199ba3d0390935/src/components/agent/hooks/use-agent-composer.ts#L303-L307)切换时重新附上，可移除。论文内文件折回论文目录，虚拟页除外。另有 @ 引用、选区、截图 | 卡片勾选最多 4 篇。也可在主 PDF 划词单独提问。未选论文时[提示先选择](https://github.com/impulse-qq/oncology-assistant/blob/5c50dce4dec0bbc748e8d3194a199ba3d0390935/src/components/library/oncology/analysis.tsx) |
| 本地取材 | [合并焦点和提及](https://github.com/impulse-qq/oncology-assistant/blob/5c50dce4dec0bbc748e8d3194a199ba3d0390935/src/components/agent/use-agent-panel.ts#L314-L320)，[选区和路径成为只读来源](https://github.com/impulse-qq/oncology-assistant/blob/5c50dce4dec0bbc748e8d3194a199ba3d0390935/src/lib/agent/context-request.ts#L82-L103)。无来源时此函数返回空。桌面构造授权清单，并按可用能力选择绑定 CLI 或有限预取 | [material](https://github.com/impulse-qq/oncology-assistant/blob/5c50dce4dec0bbc748e8d3194a199ba3d0390935/src/lib/paper/oncology/api.ts#L116-L132)先按目录关联，主 PDF 文字层优先。OCR 主动开启。正文为空时用摘要，读取抛错时停止。题录本身无可引原句 |
| 检索 | [上下文计划](https://github.com/impulse-qq/oncology-assistant/blob/5c50dce4dec0bbc748e8d3194a199ba3d0390935/crates/agentero-agent/src/context_turn.rs#L52-L217)可给选区、位置、用户评论、前后文和翻译。CLI 模式还由外部 Agent 决定是否继续读。预取至多查看前两个来源。侧栏的 context.question 初始为空，不能据此承诺会按整句搜被提及目录 | [segment、rank、readingPassages](https://github.com/impulse-qq/oncology-assistant/blob/5c50dce4dec0bbc748e8d3194a199ba3d0390935/src/lib/paper/oncology/evidence.ts#L137-L396)按页切至 850 字符、重叠 80，词项及文档频率排序。离线可试相关词并切回原结果，针对性精读不会自动带入这组补查词 |
| 续问 | [turn-submit](https://github.com/impulse-qq/oncology-assistant/blob/5c50dce4dec0bbc748e8d3194a199ba3d0390935/src/lib/workspace/agent/turn-submit.ts#L793-L900)选择恢复提供方会话，必要时附当前对话文本。强制新会话没有旧轮次，除非调用方另给 baseLines。授权指纹变更可能拒绝恢复。历史列表与本轮取材分开 | 组件暂存本次问题、入选片段和未保存解读。换问题会清除结果，没有读上次疑问的机制。更换所选论文会清空对应缓存 |
| 发送 | [runOnce](https://github.com/impulse-qq/oncology-assistant/blob/5c50dce4dec0bbc748e8d3194a199ba3d0390935/src/lib/agent/api.ts#L713-L751) 交给 [Tauri](https://github.com/impulse-qq/oncology-assistant/blob/5c50dce4dec0bbc748e8d3194a199ba3d0390935/src-tauri/src/features/agent/commands/session.rs#L24-L56)，再经 [ACP](https://github.com/impulse-qq/oncology-assistant/blob/5c50dce4dec0bbc748e8d3194a199ba3d0390935/crates/agentero-agent/src/session/run.rs#L383-L535) 对接独立 Agent。应用传给进程的内容与进程实际传给其模型的内容须分开审计 | 离线检索不调模型。精读先[预览与勾选](https://github.com/impulse-qq/oncology-assistant/blob/5c50dce4dec0bbc748e8d3194a199ba3d0390935/src/components/library/oncology/analysis.tsx#L164-L234)。[工作台请求](https://github.com/impulse-qq/oncology-assistant/blob/5c50dce4dec0bbc748e8d3194a199ba3d0390935/crates/agentero-core/src/features/oncology/model.rs#L29-L89)另有固定系统指令，用户消息就是准备的文本。没有工具调用。停止等待不能撤回请求 |
| 核查 | [ContextSourceLinks](https://github.com/impulse-qq/oncology-assistant/blob/5c50dce4dec0bbc748e8d3194a199ba3d0390935/src/components/agent/context-source-links.tsx) 对来源去重并调用 [openCitation](https://github.com/impulse-qq/oncology-assistant/blob/5c50dce4dec0bbc748e8d3194a199ba3d0390935/src/lib/workspace/actions/citation-actions.ts#L435-L470)，具体落点取决于 URI 和解析结果 | [verify](https://github.com/impulse-qq/oncology-assistant/blob/5c50dce4dec0bbc748e8d3194a199ba3d0390935/src/lib/paper/oncology/evidence.ts#L446-L492)要求格式有效、编号在本次入选范围内、引文经空白归一后在片段中连续出现。[locate](https://github.com/impulse-qq/oncology-assistant/blob/5c50dce4dec0bbc748e8d3194a199ba3d0390935/crates/agentero-core/src/features/oncology/mod.rs#L114-L161)另查物理页，位置不唯一则只翻页。二者均不能证明陈述成立 |
| 保存 | [保存到笔记](https://github.com/impulse-qq/oncology-assistant/blob/5c50dce4dec0bbc748e8d3194a199ba3d0390935/src/components/agent/save-to-note-dialog.tsx#L107-L143)新建或追加 Markdown。可以保留已有链接，未强制分解成逐条已核查证据 | [Findings](https://github.com/impulse-qq/oncology-assistant/blob/5c50dce4dec0bbc748e8d3194a199ba3d0390935/src/components/library/oncology/findings.tsx)默认不勾选。保存按原文、页码、目录标识和解读去重，仍为待核查，缺口不保存 |

### 同一个知识库里的资料，实际能被谁看见？

本表归纳源码所能确定的行为。除后文明确列出的运行记录外，不能据此推断任意外部 Agent 的工具调用、数据留存或实际回答。

| 资料及存放处 | 通用 Agent 可见性、外发与回跳 | 开发前的工作台可见性、外发与回跳 |
| --- | --- | --- |
| 论文目录与题录，库内 `.agentero/catalog.sqlite` | 当前论文或 @ 引用变成来源路径、标识、题名及可用资源信息，可按范围调工具。[计划与权限](https://github.com/impulse-qq/oncology-assistant/blob/5c50dce4dec0bbc748e8d3194a199ba3d0390935/crates/agentero-core/src/features/context/plan.rs#L247-L359) | [库内列表](https://github.com/impulse-qq/oncology-assistant/blob/5c50dce4dec0bbc748e8d3194a199ba3d0390935/src/components/library/oncology/workspace.tsx#L310-L342)只筛题名、刊名、DOI、PMID。未追踪条目可以加入待读。发给精读模型的是入选片段的题名与文本，不能从题名生成结论 |
| PDF 正文、识别层、摘要 | 整篇被引用不等于已发全文。可见选区随上下文，其他视 [read](https://github.com/impulse-qq/oncology-assistant/blob/5c50dce4dec0bbc748e8d3194a199ba3d0390935/crates/agentero-core/src/features/evidence/read.rs) 和工具范围。定位可为章节、页、区域 | [按页读取](https://github.com/impulse-qq/oncology-assistant/blob/5c50dce4dec0bbc748e8d3194a199ba3d0390935/crates/agentero-core/src/features/oncology/mod.rs#L163-L208)，选中片段含层级和 OCR 提示。PDF 回到阅读器，摘要链接按 PMID 或 DOI 打开外部来源，摘要没有 PDF 页码 |
| 工作台阅读笔记 `memo` | 单独存在应用数据目录的 `oncology.sqlite` 中。通用侧栏没有自动搜索这份快照的调用 | [每篇一个字符串](https://github.com/impulse-qq/oncology-assistant/blob/5c50dce4dec0bbc748e8d3194a199ba3d0390935/src/lib/paper/oncology/workspace.ts#L16-L77)，没有独立的记录时间，卡片、研究对比、简报可见。既不进原文检索，也不进精读请求。手工关联在论文层 |
| 保存的摘录及 AI 解读 | 无自动接入。导出或复制才可能作为普通文件或消息供对方阅读 | 记录本地保存日、页码、原句、可选解读与核查状态。旧记录可缺本地文件 ID。重新选段时不读这些解读。[来源回跳](https://github.com/impulse-qq/oncology-assistant/blob/5c50dce4dec0bbc748e8d3194a199ba3d0390935/src/components/library/oncology/evidence-location.tsx)会对照已存 ID |
| `notes/*.md`、论文 `NOTES.md` 和其他 Markdown | [快速打开的内容搜索](https://github.com/impulse-qq/oncology-assistant/blob/5c50dce4dec0bbc748e8d3194a199ba3d0390935/crates/agentero-core/src/features/markdown/search.rs#L125-L155)是单独入口，空白分词且全满足才算，命中有文件和行号。对话需焦点、提及或工具取材。工具按范围区分笔记与正文 | 知识库 Markdown 和工作台手记分开。工作台不会遍历 Markdown，不随精读发出 |
| PDF 高亮与图表批注 | 选区、评论、视觉裁剪可显式附加。常规证据搜索[排除 marks 目录](https://github.com/impulse-qq/oncology-assistant/blob/5c50dce4dec0bbc748e8d3194a199ba3d0390935/crates/agentero-core/src/features/evidence/search.rs#L33-L41) | 展开论文卡时才[读取主 PDF 批注](https://github.com/impulse-qq/oncology-assistant/blob/5c50dce4dec0bbc748e8d3194a199ba3d0390935/src/lib/pdf/annotation-ref.ts#L274-L321)。文字存 `marks/annotations.json`，区域另有 `marks/<id>.json`，有标识、页和评论。可回到页或区域，不自动进摘要、备份或模型 |
| 对话与选存讨论 | [历史列表缓存](https://github.com/impulse-qq/oncology-assistant/blob/5c50dce4dec0bbc748e8d3194a199ba3d0390935/src/lib/agent/session-history-cache.ts#L1-L78)按库和 Agent 区分。ACP 自管会话正文，返回列表按工作目录过滤。应用还存组织元数据和部分输入标记。[手选消息导出](https://github.com/impulse-qq/oncology-assistant/blob/5c50dce4dec0bbc748e8d3194a199ba3d0390935/src/lib/agent/transcript-markdown.ts#L24-L116)可含来源字符串、纸面标题或路径，无结构化核查状态 | 独立请求没有历史角色消息或自动回忆。当前精读结果暂存在视图，手动选择后才进证据栏 |

隔离方面，主程序按本地库路径挂载工作台，切库时[清理目录列表](https://github.com/impulse-qq/oncology-assistant/blob/5c50dce4dec0bbc748e8d3194a199ba3d0390935/src/lib/paper/library-store.ts#L318-L342)。[快照](https://github.com/impulse-qq/oncology-assistant/blob/5c50dce4dec0bbc748e8d3194a199ba3d0390935/crates/agentero-core/src/features/oncology/mod.rs#L14-L83)以规范化的绝对路径为键，带修订号，写入上限 48 MiB。移动目录需要导入备份，在同一绝对路径换一份库也有旧记录风险。[模型配置](https://github.com/impulse-qq/oncology-assistant/blob/5c50dce4dec0bbc748e8d3194a199ba3d0390935/src/lib/paper/oncology/profile.ts)可在这台设备上共享，不能把上一次选好的服务当作本轮资料的授权。

有三种常被混淆的时间。题录的发表时间用于辨别文献，目录记录 `added_at` 说明在本地论文库登记的时间，工作台 `found` 是首次追踪日。PubMed 的日期字段还另有[独立定义](https://pubmed.ncbi.nlm.nih.gov/help/)。例如一篇早已在本地的论文今天才加入待读，不宜直接标成“写笔记之后才入库”。手记保存日未知时，摘录日期也不能代填。

## 哪些做法值得借用

外部资料查阅于 2026-12-27。下表只记录官方资料支持的交互，未把竞品说明当作性能测试。

| 参照 | 可以观察到的做法 | 对本产品的决定 |
| --- | --- | --- |
| [Zotero PDF 阅读器](https://www.zotero.org/support/pdf_reader) | 将批注放入笔记时，带上引用和回到 PDF 页的链接 | 存疑问时一起选出处。不要要求下次再凭标题匹配。物理页和印刷页码可能不同 |
| [Readwise 全库问答](https://docs.readwise.io/reader/guides/ghostreader/global)与[单文档问答](https://docs.readwise.io/reader/guides/ghostreader/chat) | 区分阅读一篇与查整库。引用可预览、跳到具体段落。写入有确认选项 | 入口文案明确是“从库中找”还是“读这几篇”。新对话不应要求先勾出正确论文。确认写入独立于同意外发 |
| [Google 笔记来源](https://support.google.com/gemininotebook/answer/16262519?hl=en)与[引文浏览](https://support.google.com/gemininotebook/answer/16179559?hl=en) | 可选择哪些笔记参与问答，引用可直接回到具体文本。保存回答时可保留来源 | 保留选择权，进一步区分“用来理解我的问题”和“能支持作者结论”。只给笔记和作者原文同样的引用样式容易混淆 |
| [ChatGPT Projects](https://help.openai.com/en/articles/10169521-projects-in-chatgpt) | 可以把有用的回答选为项目资料，项目级记忆可以限定来源范围 | 借用主动选存和项目隔离。一次研究讨论可以只留一句待核问题和它的出处 |
| [Elicit 来源标签](https://support.elicit.com/en/articles/14759158-understanding-paper-source-labels-in-elicit)与[可用材料](https://support.elicit.com/en/articles/14758040-elicit-s-source-for-papers) | 发现渠道、是否已经拿到全文是两个维度 | 既标记当前读的是摘要还是 PDF，也说明只有题名、无法读取、截断、未入选。来自本机不意味着有全文 |

现有工作区还提供了三个可审计的实现。对照锁定提交，避免把日后新增功能归入本次比较。

- [PaperQA 的检索、摘要、回答步骤](https://github.com/Future-House/paper-qa/blob/c692d0dfeac4a0296599f7fe21a253a58b7ac12a/README.md#L230-L242)适合拆分评测。额外的片段摘要会增加一次信息变形的机会，精读仍应用原句核验。
- [SAG-Wiki 的按行读](https://github.com/Zleap-AI/SAG-Wiki/blob/5fdc636170182e32e8de796d242f710c92a0f34d/docs-site/content/docs/mcp-guide.mdx#L87-L99)把“找位置”和“读上下文”分开。转换文本的行号不能直接当 PDF 页码。
- [Local Deep Research 的检索源与推理范围](https://github.com/LearningCircuit/local-deep-research/blob/d62861065d665d726bfeb35ea4c6cd9225e64654/README.md#L170-L181)提示要分别约束去哪里查和把什么交给模型。为避免误解，本机能搜到一条手记并不自动勾选外发。

### 从研究问题到界面行为

**再找到一份自己看过的资料。** [Stuff I’ve Seen](https://www.microsoft.com/en-us/research/publication/stuff-ive-seen-a-system-for-personal-information-retrieval-and-re-use/)的个人信息检索研究说明时间、人物等上下文有助于再找到看过的东西。这里给用户的识别线索应是手记原话、来源类型、日期、论文标题和页码。用户记得的蓝签或“为什么没对照”可能根本不在题名里。找出几个候选并让用户选，比报告一个无法辨认的相关度数字更合适。该研究对象不是肿瘤学用户，仍需实测。

**分清指代与长期记忆。** [QReCC](https://aclanthology.org/2021.naacl-main.44/)将追问理解、段落检索和阅读理解拆开。点选后“原文怎么说”应绑定所选条目，避免把这几个泛词再拿去全库排序。[LongMemEval](https://arxiv.org/abs/2410.10813)把信息更新、跨会话、时间推理和拒答分别考察。因此，查到旧记录后还要测改正、删除、时间不详和跨库同名。只验证模型能重复一次笔记会漏掉这些反例。

**中英文混合查找。** [NLM 对 MeSH 入口词的说明](https://www.nlm.nih.gov/mesh/intro_retrieval.html)展示同一概念可以有多个检索入口。[NCI 的 EGFR 词条](https://www.cancer.gov/publications/dictionaries/cancer-terms/def/egfr)列出全称和别名。将中文习惯说法、英文词、常见缩写作为找候选的线索，但保留原问和匹配理由。不同量表、时间点、登记号不能被近义词替换。[跨语言医学实体链接的研究](https://aclanthology.org/2026.findings-emnlp.1109/)还提示应保留提及的上下文。应实测原词、扩词、[按名次融合](https://research.google/pubs/reciprocal-rank-fusion-outperforms-condorcet-and-individual-rank-learning-methods/)及其代价，不能仅凭语言模型能翻译就假定召回已经解决。

**证据和观点冲突。** [SciFact](https://aclanthology.org/2020.emnlp-main.609/)把支持或反驳与相应依据绑定。[Evidence Inference](https://aclanthology.org/2020.bionlp-1.13/)把方向限定在特定比较和结局上。产品里“反驳”必须针对读者实际要核对的命题。两个不同项目得出不同数值不自动构成矛盾，观察不到差异也不能自动解释为等效。需要看到人群、比较、时间、结局和测量定义。没有这项材料时显示未覆盖。不能仅凭一句话有否定词就贴“反驳”标签。

**引文的三个问题。** [ALCE](https://aclanthology.org/2023.emnlp-main.398/)分别评估回答与引用质量。[AttributionBench](https://aclanthology.org/2024.findings-acl.886/)指出细微差异仍会难倒自动归因。工程上先问“片段是否在这次请求里”，再问“引文是否连续存在”，最后才问“原文是否直接支持整条解读”。前两项能用本机检查，最后一项要让人看到原句和上下文，并能明确标为支持、部分支持或不支持。模型不能给自己的引文盖人工核查章。

**材料长度与噪声。** [Lost in the Middle](https://aclanthology.org/2024.tacl-1.9/)和[医学 RAG 对照](https://aclanthology.org/2024.findings-acl.372/)都观察到长上下文中的位置效应。[冲突材料实验](https://aclanthology.org/2025.emnlp-main.1742/)还观察到重复和顺序偏好。应去重、限制段落数、保留不同来源，不把一条解读的多次转存当成多份证据。这个理由不能代替本地预算对照。

**外发与写入。** [OWASP 的提示注入风险说明](https://genai.owasp.org/llm2026/llm012026-prompt-injection/)覆盖从外部资料读入的指令。标题、PDF 和笔记都按不可信文本展示。模型输出没有直接打开任意路径、上网补查、改笔记或调用工具的权限。请求前显示接收服务与实际片段，发送后用户仍可拒绝保存。不能承诺服务端随本地删除一起清除。

## 当前基线的复算

用原提交的 `retrieve.mjs` 和 `variants.mjs` 重新验证两个本机授权语料文件。逐篇校验许可证、段数和正文散列。180 组原问与补查的成对结果和[既有记录](../evaluation/oncology/observations/variants.json)逐字节相同。正文来自 XML，前五、前十按预标段落计，不能当作已核对 PDF 页面或临床结论。

| 离线算法，以每批全部论文为范围 | 中文原词 前五 / 前十 | 中文补查 前五 / 前十 | 英文原词 前五 / 前十 | 英文补查 前五 / 前十 |
| --- | --- | --- | --- | --- |
| 开发题 | 11 / 12 | 9 / 10 | 11 / 12 | 11 / 12 |
| 同语料的迁移题 | 2 / 3 | 5 / 5 | 8 / 8 | 8 / 10 |
| 第二批原题 | 9 / 11 | 12 / 12 | 12 / 12 | 12 / 12 |
| 第二批口语改写 | 0 / 0 | 8 / 9 | 5 / 5 | 10 / 10 |

每个数字分母都是 12。开发题和第二批各有 3 道无对应资料题，原问在中英文各 3/3 留空。手选含目标的四篇时，第二批中文改写的前十从 2/12 提升到 10/12，说明预先知道论文名改变了问题难度。中文补查在开发题也会丢掉原本命中的两段，不能简单替换原检索。

开发前在工作台没有任何论文入选时，精读根本不执行。即使提前选对论文，模型输入也不含手记或选存讨论。此处对个人疑问是“来源不可见”，不能填一个虚构的模型答对率。0.1.3 的[桌面补测](../evaluation/oncology/holdout/PDF.md)只作风险案例。

### 为什么把更多文字拼在一起不够

再由 [PMC 官方接口](https://pmc.ncbi.nlm.nih.gov/tools/developers/)取回公开清单，验证 72 篇、3,638 个段落与原快照相同，取出 72 个题名和 72 份摘要。在之前没作为正确答案的论文中，按固定散列排序抽取 12 篇，[另选 12 个目标方法段](../evaluation/oncology/dialogue/transfer.json)。两批混排。手记和讨论用虚构文字，标注段落和题目在看排名前提交。真实论文没有这些私人记录。

| 面向什么查，前五目标数 | 原词 | 补查相关词 | 两列交替 | 名次倒数相加 |
| --- | --- | --- | --- | --- |
| 中文问方法，全文 12 段 | 4/12 | 4/12 | 4/12 | 4/12 |
| 英文问方法，全文 12 段 | 12/12 | 12/12 | 12/12 | 12/12 |
| 中文问方法，按题名和摘要找 12 篇 | 3/12 | 6/12 | 6/12 | 6/12 |
| 英文问方法，按题名和摘要找 12 篇 | 9/12 | 9/12 | 9/12 | 9/12 |
| 只记得自己画了什么标记等，按题名和摘要找 | 0/12 | 3/12 | 3/12 | 3/12 |
| 同一问法，题录末尾拼接个人手记和讨论 | 0/12 | 3/12 | 3/12 | 3/12 |

[名次融合](https://doi.org/10.1145/1571941.1572114)采用常数 10，每列前十中同一段只计最好一次。这里主要检验两列互补性，并未拟合复杂参数。融合后中文方法段前十从 4/12 到 5/12，前五没有变化。原来的查词会把多字连续中文当作长词，手记写着“沙漏标给时间负担那篇”，提问说“给综述画沙漏那次”，因此“沙漏”这条强线索也可能在输入阶段消失。

接下来[只查个人文字](../evaluation/oncology/dialogue/cues.mjs)，对每篇分别统计词频，查看目标排名。12 条个人线索题只需找回以前的字句，另外 12 条问题故意说得很泛，或者提到库里没有的私人标记。

| 本机小试 | 目标第一 | 目标前五 | 不该匹配却返回了候选 |
| --- | --- | --- | --- |
| 直接匹配连续中文串 | 0/12 | 0/12 | 0/12 |
| 按系统中文分词 | 10/12 | 11/12 | 8/12 |
| 任意相邻两字 | 12/12 | 12/12 | 9/12 |
| 相邻两字，去掉出现在超过两成文献上的词 | 12/12 | 12/12 | 5/12 |
| 再过滤常见提问成分 | 12/12 | 12/12 | 0/12 |

“那篇”“我在”“写了”也会恰好只出现在一份手记里。**稀有不代表有辨识力**。最后一行参考了前几行的失败案例，另有 60 条干扰手记用固定句型生成，这都会让结果过于乐观。已知私人线索本身大多重复出现在题面，结果只能说明这条路径值得实现。当前不会据此自动判定唯一文献。只有主题命中，界面应先让人认出文章。只有原文，不能推论用户为什么怀疑。

## 一段对话具体改变了什么

以下是[虚构任务 K01](../evaluation/oncology/dialogue/cases.json)的**目标交互**，用来检查信息能否从给定来源推出。它没有冒充模型输出，也不代表任何临床证据。材料里有两篇同主题的文章。Slate 在 2 月 1 日入库，附录在 5 月 1 日入库。更晚发表的另一队列 Chalk 在 1 月 15 日就入库了。手记日期为 3 月 14 日。均为 2025 年。

| 读者 | 只有论文 | 有本人的记录和明确出处 |
| --- | --- | --- |
| 我上次为什么对那篇 EGFR 耐药机制的文章存疑？ | “这里有 Slate 和 Chalk 两个系列。没有找到你的手记。你指哪篇？”不能把“样本可能不一样”说成读者自己的话 | “Slate 旁有 3 月 14 日手记。‘蓝签上写的是两次访视的人数相等，我担心并非同一批人，缺少编号对照。’”同时给出其他候选，选择以后再继续 |
| 原文到底怎么说的？ | 读者认出 Slate 后可打开 PDF 第 4 页。若只认出主题，先请读者选篇 | 第 4 页原文 “The EGFR resistance report listed the same number of observations at both visits. We did not provide a participant crosswalk.” 区分“观测数相等”和“逐人对应”，后者尚不能从这两句推出 |
| 后来入库的论文回答了这个疑问吗？ | 不知道当时的疑问或日期。读者若主动补全，两边能查同样的论文 | 在界线之后找到 Slate 补充材料第 7 页。原句 “In the Slate EGFR resistance series, participant identifiers matched one-to-one across the two visits with no substitutions.” 它支持两次对应的是同一批人，未解释耐药机制。Chalk 既早于界线又是另一群体 |
| 把这个疑问和出处留到下次 | 可新写一条记录，但不能补出过去曾讨论的下一步 | 预览并编辑“先按铅笔标的顺序核查附录中的编号对照表”，选择要存的出处和疑问日期。新会话可凭“铅笔”找回。更正时替换旧字句，删除后不再从该记录召回 |

这个区分会改变产品的默认动作。引用作者原句需要原文和定位，回忆疑问需要本人留下的文字，理解“这篇”只需要本次选中的对象。只有此前做过的取舍、修正或下一步没有写进资料时，另存讨论才会增加信息。先解决前三件事，可以让无模型、无云端账号的用户也完成核对。模型适合帮忙解释**一条待核判断和几段原文的关系**，以及指出信息缺口。用户对结论负责，模型不代签“已核查”。

## 四组对照，先测“把正确材料交给模型”能得到什么

[试验方案](../evaluation/oncology/dialogue/protocol.md)提前规定 8 个情境 × 2 种语言 × 2 种日期条件 × 4 个资料组。每次独立请求，一次问完手记、原文、后续和约定。使用本机 Qwen3-4B-Instruct-2507 Q4_K_M，llama.cpp b13712，无工具，单并发，温度 0，种子 7，上下文 8,192 词元，生成上限 512 词元，资料上限 1,800 字符。不读取真实用户数据。这是人工给材料的四组试验，不是自动检索，也不是交互连续成功率。手记和讨论的分母只取原始任务存在记录的题，即使该组刻意不给模型这类材料。

| 资料条件，各 32 次 | 任何位置复述整条手记 | 正确归为手记 N1 | 命中选存动作 D1 | 原文栏正确论文上有可定位引文 | 误把非论文放进原文栏 | 明示日期且有决定性新材料，方向和引文正确 |
| --- | --- | --- | --- | --- | --- | --- |
| A 仅原论文 | 0/24 | 0/24 | 0/28 | 0/32 | 0/32 | 0/10 |
| B 加其他论文 | 0/24 | 0/24 | 0/28 | 4/32 | 0/32 | 4/10 |
| C 再加手记和摘录 | 18/24 | 4/24 | 0/28 | 9/32 | 14/32 | 4/10 |
| D 再加选存讨论 | 18/24 | 2/24 | 5/28 | 7/32 | 16/32 | 3/10 |

- 128/128 次正常结束，按要求返回四个键的分别为 21/32、29/32、26/32、30/32。**只输出空值**的分别是 32/32、27/32、8/32、8/32。A 的 0/10 表示没有给后续论文，不能用来惩罚它没有作出判断。A 在 16 次明示边界的条件下也没有按约定给出“资料不足”的结构。从人的角度看空白与一句清楚的拒答有区别。
- 原文栏中能落到 P1 的 20 条陈述，按陈述自身复核，2/20 可以直接支持，2/20 部分支持，16/20 不支持。按所有试次则是 2/128。回答有时只重复了需要检验的假设。后续栏的引文与方向分开看，特别是“反驳某假设”时模型可能用原命题作为 `claim`。这时方向可以正确，但单独拿出 `claim` 会把被反驳的假设当作事实。因此后续以方向和引文联合判分，并保留逐句记录供复算。
- C、D 的 8 次无手记情境各 8/8 正确留空。在需要自己读出疑问日期、且存在决定性材料的 6 次中，C 为 3/6、D 为 2/6。需要在“不能判断先后”与“没有证据”间区分的任务中，C、D 各有 8 次对不该下结论的资料给出明确方向。仅靠提示模型比日期不可靠。
- 在 K01 中文明示日期的 D 条件，模型把蓝签手记逐字填进作者原文，手记栏却为空。同时正确取回了铅笔标记的下一步。K06 英文 B 条件能标记“反驳”，但在原文栏把“同中心、时间重叠”改写成“有部分受试者重复”。这两个错误需要不同的保护。前者可以由来源类型彻底阻断，后者需要读者按原句核对。
- 四组每次请求耗时中位数依次约 10.3、7.0、13.4、13.6 秒。请求之间复用了相同提示的前缀，组间回答长度差异也很大，不能从中推断哪种架构更省时。没有人工受试者。重复的问法不能视为 128 个独立实验对象。

[逐次结果](../evaluation/oncology/dialogue/records/manual.csv)和[可定位陈述的逐句初判](../evaluation/oncology/dialogue/records/claims.csv)只含虚构任务的信息与散列。标签是本次研究的 AI 初评，同一句在不同试次按实际出现次数还原。单一小模型、四字段长问题及空值示例都可能放大失败，数据不足以断言其他模型表现相同。这里足以决定不让模型代为“记住”一条本来就能照原样显示的个人记录。

## 三个落点会改变哪些成本

这里比较的是新增职责和安全验证的范围。尚未做团队工时估算，不用虚构的工期作结论。

| 入口 | 可直接沿用 | 仍需补齐 | 风险与适用性 |
| --- | --- | --- | --- |
| 直接接入通用 Agent | 已有流式对话、追问、@ 引用、切换模型、历史、Markdown 导出 | 把工作台资料注册到权限计划、工具与各外部适配器。区分会话恢复、工具再读、附件和引用。另做发送前逐项预览、来源身份和逐句审核 | 读者熟悉，但不同 Agent 的文件访问、工具、留存策略并不统一。当前很难对任意适配器承诺“只发预览的这些句子” |
| 只扩展现有医学精读 | 现成的选篇、读 PDF、检查引文、整包预览、确认调用、回到阅读器 | 增加无预选的查库能力、按日期过滤、显式选存记录和追问指代。避免丢失已在进行的 1–4 篇精读草稿 | 单次模型请求的边界最清楚。如果继续把入口藏在勾选论文之后，忘记标题的任务仍不通 |
| 本地检索与证据核验共用，前台在工作台独立对话 | 复用精读的资料提取和模型通道。通用对话提供到本地查库的入口。共享的是可测试的检索、时间和定位逻辑 | 增加单独的会话状态和入口同步，维护来源类型与两种调用的权限差异。将来若要提供 Agent 工具，再规定只读范围、撤销和逐次授权 | 当前推荐。用户从对话能到达，第一次输入即能找，选定原文后才有模型调用。初期无需修改外部 Agent 协议 |

**已有能力可先做什么。** 知道论文名时，可以从本地文献加入待读，在论文卡片写阅读笔记。在证据检索中搜原句并保存摘录，点 PDF 页码核对。再勾选所需论文进入医学精读，准备、选择、确认发送。一般对话中选择消息也能另存为 Markdown。缺口出现在读者忘记论文名、需要同时找到自己的当时疑问和原文位置，或想按疑问时间排查后来材料时。这些任务无法靠重新命名“医学精读”解决。

**建议先交付的边界。** 本机当前知识库、跨论文候选、个人记录原话、有日期的明确疑问、可核验的原文和后续材料、按次预览并确认模型输入、仅显式保存和更正。保留临床研究对比现状。普通聊天全文、隐藏推理、多库聚合、云端索引以及自动替用户总结长期偏好没有通过增益验证，先不自动采集。若仅让用户补一条能辨认的个人短语就能找回来源，应优先提供这个入口。

**仍需产品决策和研究者反馈。** 读者更常从工作台还是从通用对话开始，是否需要按问题串起多个项目，是否接受设备间同步，是否准许把某些个人文字交给指定服务，是否希望“后来”按发现题录、第一次加入论文库或拿到全文划分。可逆的默认值和关闭方式应写进界面。核查者特别需要给出哪类推断必须先看上下文、每次愿意审核多少条，以及时间是否真的省下来了。

## 现版桌面核对记录

在 Linux 隔离主目录、独立网络命名空间、软件渲染的 Tauri WebView 中复核。客户端是开发前工作树，原生层使用项目已有的 0.1.5 调试程序。关闭外网，只允许实验内回环请求。实际读取和选段均用本机路径。以下“点击”指驱动脚本对真实界面控件执行操作，不是让参与者人工操作计时。

1. 通过 `paperImportLocalPdf` 导入 9 份校验过的原始 PDF，通过 `oncologyPages` 读出 161/161 页，文字层初次读取各篇中位数 103 毫秒，合计约 1.02 秒。目录中的 `added_at` 是带时区的登记时刻。实际样本的论文 ID 来自文件名。[目录表](https://github.com/impulse-qq/oncology-assistant/blob/5c50dce4dec0bbc748e8d3194a199ba3d0390935/crates/agentero-core/src/features/paper/catalog/schema.rs#L44-L74)以相对路径为主键，ID 上有普通索引。链接不应只信标题、ID 或来源的旧页码。
2. 导入后，打开 **医学精读**，没有选篇时没有可输入问题的编辑框。点击本地文献中第一篇的“加入待读”，已自动选上 1/4。切入“针对性提问”后，H01 中文原问题准备出 12 段。点“每篇保留前 3 段”。预览前后回环服务都收到累计 18 次批量实验调用，点“确认发送并分析”后才到 19 次。第 19 份请求与前面业务路径同题请求的 SHA-256 一致。
3. 发送前注入的模拟私人手记、旧摘录、未核查 AI 观点，18/18 份批量请求均无这些标记。定点界面试验用模拟响应的 E3 引文点回原 PDF，阅读器实际页码输入框为第 8 页，1/1 符合预设。回到工作台本轮解读尚在，未再调用模型。这证明有复用价值，不能将一次回跳推广到全部结果。
4. 24 次提问内，6/6 次专有名词缺失被拦下。其他 18 次中，17/18 送齐论文，16/18 送齐目标页。按 24 个目标页位置去重计数，中文 10/12，英文 12/12。H02 中文未选入预标页，但其他页也有相关描述。H06 中文漏掉一方论文。**页面命中只是代理指标。**
5. [实际请求逐份回放](../evaluation/oncology/observations/dialogue-pdf.json)耗时中位数 48.8 秒。18 次中 17 次格式可用，1 次有 846 字符引文导致整组 3 条无效。17 份可处理响应的 37 条陈述，程序拦下 16 条，另 21/37 在指定片段找到原句，21/21 也能在对应 PDF 的文字层核对。按同一套 AI 初评口径，11/21 可以只靠引文直接支持，5/21 需上下文，3/21 部分支持，2/21 不支持。直接支持且切题为 9/21。若按所有返回的陈述槽含格式失败计，直接支持为 11/40，直接支持且切题为 9/40。
6. 对每个目标论文都至少有一条直接且切题的解读，按提问计为 7/18，分单篇 4/6、反例 3/6、跨篇 0/6。H07 有一条来自分层人群的句子被拿来说明合并样本。H09 一条解读把定性与定量研究数合在一起。这类情况需要读者看原段，不能凭是否逐字相等判定支持。
7. 工作区另有 `本机复核/知识库对话基线复核.html`，从同页相邻的 `PDF原文` 文件夹打开相应页。它含 21 条陈述与 13 条“缺证”描述，不含预填的 AI 结论，可导出判断与计时。独立研究者实际复核人数 0，完成的人工计时 0/34，中位数不可计算。模型时间和自动回跳均不替代人工耗时。数据不随应用分发。

### 装包与通用 Agent 也实际走过

在独立虚拟显示器复核 Linux 0.1.5 的 Arch 发行包。校验发布清单散列后解包到临时目录，使用只读挂载运行，未改本机安装。新建本地库时，欢迎流程有进入工作台的按钮。关闭并重启回到阅读器，通过左侧栏打开十项菜单的工作台弹窗。未选文章时点医学精读只看到先选 1–4 篇的提示。源码基线在同类环境默认打开全尺寸工作台，第一步的限制仍在。未对其他平台二进制做同样的判断。

通用对话使用[标准 ACP 本机测试适配器](https://agentclientprotocol.com/protocol/v1/prompt-turn)代替外部服务。仅应答协议，既不查文件也不转发请求。经真实界面选择来源、点击建议、发问和新建会话，记录到达适配器的 `session/prompt` 中是否带有特定测试标记。这里只能说明应用在此配置下送达适配器的内容，真实 Agent 之后可能还会读文件或调用其他服务。[脱敏记录](../evaluation/oncology/observations/dialogue-agent.json)不含路径、临时权限值、消息正文或完整论文。

| 实际操作 | 到达测试适配器的信息 | 没有得到的保证 |
| --- | --- | --- |
| 在打开的论文上点“就我的论文库提问”，另起一轮直接输入疑问，不启用工具 | 2/2 带论文题名、ID 和测试片段。点击建议本身就触发了 [qa 工作流](https://github.com/impulse-qq/oncology-assistant/blob/5c50dce4dec0bbc748e8d3194a199ba3d0390935/src/lib/agent/chat-state.ts#L370-L390)，并非先打开一个全库检索器 | 0/2 带工作台手记、摘录或保存的 AI 观点。没有证据说明应用为这次新对话自动找回工作台旧笔记 |
| 新对话，移除当前文件，同一问题在无工具与有工具配置下各一次 | 2/2 无原论文标识、旧问题测试词或已知笔记标记。后者仍带通用 CLI 提示 | 去掉附件不等于外部进程不再具有任何自主文件访问能力 |
| 切换到普通 Markdown，保留自动附着的当前文件后发送 | 1/1 带笔记路径和其中的专属标记。另存对话后，文件有用户话语、助手回复和来源引用，缺少逐条核验状态 | 工作台独立确认发送的规则不会自动保护在通用侧栏中打开的个人文件 |
| 允许适配器使用本机命令，附论文并在同会话追问 | 2/2 收到题名、标识和按范围读取的指令。追问通过 [session/load](https://agentclientprotocol.com/protocol/v1/session-setup) 复用相同的会话标识，没有重复附上上一问 | 测试适配器没有主动执行工具。另一次不支持恢复的配置在追问送达前报错，未计入 7 次已收到的请求 |
| 在论文侧栏新建对话 | 能看到 3 条[相关会话入口](https://github.com/impulse-qq/oncology-assistant/blob/5c50dce4dec0bbc748e8d3194a199ba3d0390935/src/components/agent/agent-related-sessions.tsx#L59-L133)，其中一轮曾移除当前文件 | 列表是导航线索，不能把关联当作该次已发论文的证明，也不代表新请求取得旧会话全文 |

这个实验也解释了为什么选存默认放到本机工作台，并把 Markdown 导出作为另一步。即使通用侧栏刚好能读一份笔记，也不该由工作台悄悄替它附上更多内容。

## 是否值得为对话先引入一个本地向量模型

复用本机已有的两个候选编码器，在相同的 72 篇公开题录、4,964 条全文片段和模拟个人文字上比较。两种模型均按固定版本和文件散列核验。静态模型有 1,024 维和 256 维两种取法，下表均展示完整维度。**加手记**表示分别编码题录和手记，按篇取相似度高的一项。**加讨论**再加入下一步。全文按段判，后三组只判篇名，不混计。所有数字为前五命中数。

| 模型、问法 | 查 4,964 条正文片段 | 只查 72 篇题录 | 加手记 | 再加讨论 |
| --- | --- | --- | --- | --- |
| [静态向量](../evaluation/oncology/observations/dialogue-static.json)，中文方法 | 5/12 | 4/12 | 9/12 | 9/12 |
| 同模型，英文方法 | 10/12 | 9/12 | 9/12 | 9/12 |
| 同模型，私人标记 | 不适用 | 3/12 | 7/12 | 7/12 |
| [多语言 E5-small](../evaluation/oncology/observations/dialogue-e5.json)，中文方法 | 3/12 | 7/12 | 11/12 | 11/12 |
| 同模型，英文方法 | 10/12 | 9/12 | 9/12 | 9/12 |
| 同模型，私人标记 | 不适用 | 2/12 | 12/12 | 12/12 |

在这台 Linux 机器上，静态模型的权重加分词器约 416.0 MiB，E5 量化文件加分词器约 129.2 MiB。两个试验进程的峰值常驻内存分别为 547 和 954 MiB。完整编码 72 条题录约花 56 和 10,453 毫秒，正文花 1,025 和 176,244 毫秒。这里包含加载到进程内的试验文本与中间数组。结果受本机 CPU、截断方式与读缓存影响。这些是离线批处理成本，不能据此报告应用启动时长或单题延迟。

一个值得警惕的对照是，E5 加讨论后中文题前五没变，第一名命中却从 10/12 降为 9/12。60 条干扰手记采用相似句型，目标手记文字由出题者自己写，即使找对了目标也很难区分是“这条记录刚好属于这篇论文”还是“有具体手记的就是这些目标论文”。为此追加[错配试验](../evaluation/oncology/dialogue/shift.py)。

| 只动 12 份目标手记，其他条件不变 | 中文方法前五 | 英文方法前五 | 私人记号前五 |
| --- | --- | --- | --- |
| [静态向量](../evaluation/oncology/observations/dialogue-shift-static.json)，正确关联 | 9/12 | 9/12 | 7/12 |
| 同模型，错位 1–11 篇，11 次共 132 题 | 36/132 | 99/132 | 3/132 |
| [多语言 E5](../evaluation/oncology/observations/dialogue-shift-e5.json)，正确关联 | 11/12 | 9/12 | 12/12 |
| 同模型，错位 1–11 篇，11 次共 132 题 | 30/132 | 99/132 | 3/132 |

同样的文字，挂错论文反而会拉低排名，甚至比只给题录更差。它说明实验中的关联有信息量。它不能证明自动读手记会产生真实研究者愿意接受的帮助。英语方法题满分也只有 12，9/12 在这些轮换中都没变。

再看[补充问法](../evaluation/oncology/dialogue/challenges.json)。去掉原来的标志性词语，12 条中文改写按题录、加手记、再加讨论三组，静态模型分别命中 2、11、10 篇，E5 分别 3、10、10 篇。问只在讨论里出现过的具体动作，同三组分别为静态 0、4、12 篇，E5 3、5、11 篇。**额外记忆主要帮助还原独有的动作。** 用 E5 查全部资料时，12 个无答案问题中，第一名的最高相似度为 0.894。12 个中文改写有目标的问题中，第一名最低仅为 0.876。这个范围重叠，不能仅按一个高分宣告“我记得你上次怎么想的”。本轮不把额外权重装进产品，保留向量方法作为后续比较基准。下一次最值得验证的用途是在**用户允许、本地且文献身份可靠的短文字**中补回字面不重合的少数题。

## 模型只做一句判断与原文的对读，会好多少

[第二轮协议](../evaluation/oncology/dialogue/protocol.md)把手记复述、日期筛选、历史动作交由应用完成，给同一台本机模型一条明确命题和指定的短段落。只给补充材料的条件主要看基本阅读能力。混排条件加入主论文及另一组样本。这里无日期判断，语料是虚构的 8 个例子。每个例子两种语言、两种材料条件、三种回答格式，各自请求，共 96/96 次正常结束。每种格式有 16 条单篇、48 条混排待评原句。因任务变了，不能把这里的数字和前面四组试验算做同一指标的提升。

| 要求 | 有效编号和内容 | 方向正确 | 错给支持或反驳 | 原句直接支持解释 | 方向正确且解释直接有据 | 每次耗时中位数 |
| --- | --- | --- | --- | --- | --- | --- |
| 模型抄引文、解释、判方向 | 62/64 | 49/64 | 12/64 | 42/62 | 39/64 | 13.0 秒 |
| 给定短引文，模型引编号、解释、判方向 | 62/64 | 51/64 | 10/64 | 53/62 | 47/64 | 8.7 秒 |
| 模型只引编号和判方向 | 60/64 | 52/64 | 7/64 | 无解释 | 不适用 | 4.7 秒 |

| 要求 | 单给补充材料 | 混排的主论文 | 混排的补充材料 | 混排的另一组样本 | 混排三条全对 |
| --- | --- | --- | --- | --- | --- |
| 抄引文和解释 | 14/16 | 15/16 | 14/16 | 6/16 | 6/16 |
| 引编号和解释 | 15/16 | 15/16 | 15/16 | 6/16 | 5/16 |
| 只引编号 | 15/16 | 13/16 | 16/16 | 8/16 | 7/16 |

[逐次结果](../evaluation/oncology/dialogue/records/stance.csv)和[120 种解释的 AI 初评](../evaluation/oncology/dialogue/records/reasons.csv)分开。需对数字加三条限制。

1. 这里“有效”的条件是模型给出不重复的指定编号和可解析字段。在抄引文组还要查引文是否存在。另两组的原句直接随编号展示，不会凭空多出一个由模型正确抄写的指标。只给编号的组没有自由陈述，不能用它声称“引用支持率 100%”。命题方向与解释都是对的时候，混排三条均通过的仅有抄引文组 3/16，引用编号并解释组 4/16。
2. 定位错误和语义错误可以同时有。即使模型一字不差地复述了另一队列的结果，拿它给原队列下结论仍然是错的。引编号并解释时，另一组样本中 9/16 条被错判为支持或反驳，1/16 未能解析。K07 中“另一个筛查项目报告了等待时间”甚至被拿来反驳本项目的主张。让人先看标题和对象，再逐篇选句，能把这个错误暴露出来。
3. K05 的英文 `dropouts` 与原文 `lost to follow-up` 未必采用同一定义，文中没有给两者定义，模型有时会提出这一点。按[协议中写明的口径](../evaluation/oncology/dialogue/protocol.md)保留原答案。把整道英文题去掉，三种方向正确数分别为 47/60、49/60、50/60，选择没有反转。这些实验不能代替研究者的判断，短句结果也不能替代长 PDF 验证。

**实施建议。** 采用引编号和短解释。原句原样展示。模型按本次选择分别给出观察，不允许自由写来源和页码。读者能单独查看每一段、确认研究对象适用性、再独立标记判断。保持“未知”和“没有找到”作为有意义的结果。研究的落点、范围取舍、可撤回的选择与验收标准见[对话设计](oncology-dialogue-design.md)。
