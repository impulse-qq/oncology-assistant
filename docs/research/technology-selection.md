# 肿瘤学文献学习与科研助手选型调研

> 本文记录初选时的判断。后续结果见[评测记录](../../evaluation/oncology/README.md)与[项目路线图](../ROADMAP.md)。

2026-12-26 · 初步选型 · 尚未完成同一文献集的横向实测

## 1. 选型结论

主要目标是持续学习肿瘤学前沿文献，包括发现新论文、读懂英文原文、核对图表和积累笔记。辅助科研推理排在其后，重点是比较研究、发现相反证据，并解释现有材料能支持哪些结论。

**现阶段保留 Agentero 作为精读工作台，优先试用 Local Deep Research 做前沿追踪。** 如果只从本地两个项目中选一个日常使用，选 Agentero。如果准备二次开发，先验证 Local Deep Research 能否独立覆盖主要流程，再决定主仓库。暂缓合并代码和迁移文献库。

| 要做的决定 | 当前首选 | 什么情况会改变选择 |
|---|---|---|
| 日常读论文、翻译、批注和复习 | Agentero | 如果主要时间花在已有海量资料的跨文件问答上，优先试 SAG-Wiki |
| 主动找新研究、按主题生成周报 | Local Deep Research | 如果检索漏掉关键论文，或报告无法追溯原文，保留 PubMed 保存检索作为独立入口 |
| 本地检索与科研推理 | 对照测试 SAG2 和 PaperQA2 | 以关键证据和相反证据的覆盖率、引用准确性、耗时及成本决定 |
| 补充医学数据库 | 按需评估 BioMCP | 现有接口能满足需求时，避免重复接入 |

**关键判断**是把检索能力和整个应用分开评估。SAG2 的模型评分会改变下一轮能找到的材料，值得优先验证。单凭这项能力，还无法判断它能否覆盖新文献发现、全文精读和长期复习。

## 2. 七个开源项目的适用范围

| 项目与许可 | 已核对的能力 | 选型时要注意 |
|---|---|---|
| [Agentero](https://github.com/poco-ai/Agentero) · MIT | 论文库、Zotero 导入、PDF 翻译批注、精读笔记、多论文对照、外部 Agent | 有生物医学检索入口。内置每日推荐侧重 arXiv，医学专题追踪需另行验证 |
| [SAG-Wiki](https://github.com/Zleap-AI/SAG-Wiki) · MIT | 本地全文索引、模型评分、多跳检索、原文定位、RSS 和定时简报 | 本地版本未发现专用 PubMed 检索实现。中文问题检索英文论文的首轮召回值得测试 |
| [Local Deep Research](https://github.com/LearningCircuit/local-deep-research) · MIT | Agent 选择搜索引擎并调整检索，支持 PubMed、本地资料库、专题订阅和带引用报告 | 对前沿发现的覆盖较完整。需要核对每周结果的完整性、全文使用情况和阅读体验 |
| [PaperQA2](https://github.com/Future-House/paper-qa) · Apache-2.0 | Agent 迭代搜索论文，按问题提取、评分和重排证据，再生成引用回答 | 以 Python 库为主。接入个人文献库、订阅和阅读界面有工程成本 |
| [BioMCP](https://github.com/genomoncology/biomcp) · MIT | 通过 CLI 和 MCP 查询 PubMed、ClinicalTrials.gov、ClinVar、openFDA 等来源 | 适合按 PMID 或试验注册号补查记录。数据库接入本身无法判断研究质量 |
| [Ai2 ScholarQA](https://github.com/allenai/ai2-scholarqa-lib) · Apache-2.0 | 全文和关键词召回、交叉编码器重排、逐篇选择原文、按提纲综合引用 | 适合作为跨论文综述的实现参考，接入前需确认数据源和模型依赖 |
| [Google PubMed RAG](https://github.com/google/pubmed-rag) · Apache-2.0 | 使用 BigQuery 与 Gemini 检索分析 PMC 开放获取全文 | 依赖云服务，开放全文集合覆盖范围小于 PubMed 题录范围 |

许可列记录各代码仓库声明。模型服务、数据库和论文全文各有自己的使用条件。

## 3. 模型到底参与了哪一步

以“为什么同一肿瘤标志物的预后研究得出了相反结论”为例。系统需要先找到结论不同的原始研究，再回到方法和结果，比较人群、检测阈值、终点和随访时间。只找到主题相近的综述，无法完成这项任务。

| 系统 | 检索过程中的决策 | 对这个问题的价值与风险 |
|---|---|---|
| Agentero | 内置本地证据搜索按词项匹配计分。外部 Agent 可组织多次工具调用 | 方便指定论文后核对原文。能否主动补查反例取决于 Agent 和工具使用方式 |
| SAG2 | BM25 先召回候选，决策模型评估片段的证据价值，本地算法从高分片段提取扩展词，继续跨文件检索 | 能沿着试验名或缩写找到未包含原问题词汇的材料。第一轮没找到有效线索时，后续扩展也可能偏离 |
| PaperQA2 | Agent 可以改写查询、继续找论文，模型结合问题对片段做摘要和评分 | 适合观察不同论文各自提供了什么证据。需抽查摘要是否遗漏限制条件 |
| Local Deep Research | 在 LangGraph Agent 策略下，模型决定搜索方向、使用的检索源及何时综合 | 适合从开放问题出发发现未知论文。需防止在只获得单方面材料时过早停止 |

### 本地源码核对

- Agentero 的 [生物医学检索范围](https://github.com/poco-ai/Agentero/blob/bbd017fb74911d36c0332e57856c1c6944460c1b/crates/agentero-core/src/features/paper/scholar_api/search.rs#L85) 包括 PubMed、Semantic Scholar 和 Crossref。[PubMed 实现](https://github.com/poco-ai/Agentero/blob/bbd017fb74911d36c0332e57856c1c6944460c1b/crates/agentero-core/src/features/paper/scholar_api/sources/pubmed.rs#L63) 支持检索和 PMID 查询。[本地证据搜索](https://github.com/poco-ai/Agentero/blob/bbd017fb74911d36c0332e57856c1c6944460c1b/crates/agentero-core/src/features/evidence/search.rs#L79) 则处理库内文本。两条路径应分开评价。
- SAG2 的 [评分与扩展起点选择](https://github.com/Zleap-AI/SAG-Wiki/blob/5fdc636170182e32e8de796d242f710c92a0f34d/core/src/retrieval.rs#L544) 和 [扩展词提取](https://github.com/Zleap-AI/SAG-Wiki/blob/5fdc636170182e32e8de796d242f710c92a0f34d/core/src/retrieval.rs#L61) 说明了模型如何影响下一轮召回。按[默认设置](https://github.com/Zleap-AI/SAG-Wiki/blob/5fdc636170182e32e8de796d242f710c92a0f34d/docs-site/content/docs/search-settings.mdx)，问答每轮最多新增 50 个候选，选取 10 个扩展起点，初次检索后最多再扩展一轮，最终返回 10 个片段。桌面深入搜索每轮候选上限为 100。
- [Local Deep Research 的 PubMed 实现](https://github.com/LearningCircuit/local-deep-research/blob/main/src/local_deep_research/web_search_engines/engines/search_engine_pubmed.py) 包含模型生成检索式、查询简化、摘要获取和可选的 PMC 全文获取。结果中出现 PMID 只能证明找到了记录，核对全文时仍需确认实际读取范围。

### 公开评测能说明什么

[SAG 官方评测](https://github.com/Zleap-AI/SAG-Benchmark)包含 MuSiQue、HotpotQA、2WikiMultiHopQA 等多跳任务。项目还报告了企业文档检索结果。这些数据支持进一步验证多跳检索，无法直接给出肿瘤学文献的漏检率。

[PaperQA2 论文第一版](https://arxiv.org/html/2409.13740v1)报告的 LitQA2 实验中，系统作答时的正确率为 85.2%，按全部问题计算的正确率为 66.0%。两者分母不同。该评测更接近科学文献问答，但没有证明当前开源版本在中文肿瘤学问题上的表现。

Local Deep Research 展示的 SimpleQA 成绩衡量通用事实问答。各项目使用的数据集、模型和指标不同，因此本次没有把公开分数换算成综合排名。

## 4. 建议的第一轮验证

下面是建议的试验设计，尚未执行。先比较各自擅长的任务，避免把在线检索范围和库内推理能力混在一起。

### A. 前沿追踪

选择一个具体癌种和研究主题，固定检索日期与前 30 天的时间窗口。保存 PubMed 检索式、日期字段和 PMID 列表，人工标记必读论文。用同一主题测试 Local Deep Research 和 Agentero 的在线检索。另用 [PubMed 官方 RSS](https://pubmed.ncbi.nlm.nih.gov/help/#create-an-rss-feed-for-a-search) 配合 SAG-Wiki 订阅，作为固定检索式的对照。

检查每周结果中找到了多少必读论文、出现多少重复记录、能否回到真实来源，以及报告有没有把只读到摘要的内容写成全文结论。对系统额外找到的论文单独复核，避免把基准检索式遗漏的材料误判为错误。

### B. 库内证据检索与推理

建议先选 30–50 篇可合法使用的英文全文，覆盖原始研究、综述、阴性结果和同一研究的多次发表。准备 12 个问题，每类 3 个，预先标记关键论文和原文段落。

| 题型 | 示例 |
|---|---|
| 单篇核对 | 论文的主要终点是什么？结果表和摘要是否使用同一分析人群？ |
| 跨篇对比 | 两篇研究的入组标准和随访时间有哪些差异？这些差异限制了哪些比较？ |
| 反面证据 | 哪些原始研究没有支持综述中的观点？请列出原文及适用人群。 |
| 证据不足 | 当前资料能否区分相关性和因果关系？哪些问题无法回答？ |

让 SAG2、PaperQA2 和 Agentero 使用同一份资料，关闭额外联网搜索。尽可能统一回答模型和输出预算，记录各系统的检索模型、解析器、参数与实际费用。每题分别使用中文和英文提问，以估计跨语言损失。

**额外做一次对照**：将 SAG2 的扩展轮数从 1 改为 0，保持决策模型不变，比较多跳扩展的增益。若要单独测量决策模型的价值，再用同一批首轮候选比较 BM25 原始排序与决策模型重排。仅关闭扩展仍会调用评分模型。

| 指标 | 记录方法 |
|---|---|
| 关键证据召回率 | 前 10 条结果覆盖的已标注关键证据数 ÷ 已标注关键证据总数 |
| 反面证据召回率 | 在有反例的问题中，单独计算前 10 条对反面证据的覆盖率 |
| 引用准确率 | 原文确实支持对应陈述的引用数 ÷ 已核查引用总数，同时记录缺少引用的关键陈述 |
| 证据边界 | 检查能否区分摘要与全文、独立研究与重复报道、作者解释与模型推断 |
| 使用成本 | 记录单题耗时、模型费用、人工回到原文核查所需时间 |

### C. 实际阅读体验

用相同的三篇论文完成英文划词、查看图表、批注、跨论文比较和一周后找回原文。记录能否从笔记直接返回对应页或段落，以及需要手工复制几次。这个环节决定日常工作台是否好用。

## 5. 如何根据结果做决定

- 如果 Local Deep Research 能稳定发现必读研究，且引用核查成本可接受，优先用于前沿追踪。若阅读体验也满足要求，再考虑作为主应用。
- 如果 SAG2 明显提高反面证据覆盖率，优先通过其 [MCP 接口](https://github.com/Zleap-AI/SAG-Wiki/blob/5fdc636170182e32e8de796d242f710c92a0f34d/docs-site/content/docs/mcp-guide.mdx)试接现有工作流，再评估是否值得移植代码。
- 如果 PaperQA2 在相同语料下更能保留研究限制、减少错误引用，优先将它用于跨论文问答。
- 如果几个方案的证据表现接近，保留最便于精读、核查和维护的组合，减少重复索引及多套笔记之间的同步。

## 调研范围

本地源码快照为 Agentero `bbd017fb7` 和 SAG-Wiki `5fdc636`。Agentero 远程同步未成功，相关代码结论以本地快照为准。其他项目依据上文链接的公开仓库、部分源码和作者论文整理。未部署这些系统，未验证跨项目接口兼容性，也未对真实肿瘤学语料进行横向测试。
