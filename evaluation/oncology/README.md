# Oncology Assistant · 文献发现与库内检索评测

本目录用于研究和回归检查。桌面用户无需安装 Python、模型、MCP 或这些对照工具。所有候选、题目和评价均用于工程验证，未通过独立临床研究者审定。

## 决策与范围

本版先使用集成的 PubMed 追踪和本地检索。对外部检索引擎的评估标准是反例召回至少提升 10 个百分点，引用支持率不下降。需要独立复测安装成本和响应速度后才能纳入应用。
<!-- DECISION -->

## PubMed 发现

测试窗口为 2026-11-26 至 2026-12-25，按 EDAT 取连续 30 个完整日期。主题为 `"breast cancer" AND "quality of life" AND fatigue`。独立 ESearch 将日期写入检索式，桌面 Rust 入口使用相同日期的 `datetype=edat`、`mindate`、`maxdate` 参数。对照包含 LDR 的 PubMed 引擎、MCP 搜索及另一项独立报告测试。MCP 列出 36 种引擎，其中包含 PubMed。固定式对照关闭额外摘要生成和外部全文检索。

独立查询命中 26 个不同 PMID。在题名和摘要层面回顾性筛选，选择明确说明是随机比较性干预研究或其二次分析，并涉及疲乏和生活质量的 5 篇作为**候选核查清单**。PMID 为 [43190804](https://pubmed.ncbi.nlm.nih.gov/43190804/)、[43153227](https://pubmed.ncbi.nlm.nih.gov/43153227/)、[43152387](https://pubmed.ncbi.nlm.nih.gov/43152387/)、[43113798](https://pubmed.ncbi.nlm.nih.gov/43113798/)、[43097960](https://pubmed.ncbi.nlm.nih.gov/43097960/)。本清单由 AI 助手依据这批结果筛选，存在事后选择偏差，不能用来宣称达到人工必读召回率目标。

| 入口 | 前 10 条与默认 ESearch 前 10 条重合 | 前 10 条覆盖候选 | 上限 100 时返回 | 全部结果覆盖候选 |
| --- | --- | --- | --- | --- |
| NCBI 默认顺序 | 10/10 | 1/5 | 26 | 5/5 |
| 旧版桌面默认顺序 | 10/10 | 1/5 | 26 | 5/5 |
| 0.1.2 桌面按相关性排序，首次 | 3/10 | 5/5 | 26 | 5/5 |
| 0.1.2 桌面按相关性排序，复测 | 4/10 | 4/5 | 26 | 5/5 |
| LDR PubMed 引擎 | 3/10 | 5/5 | 26 | 5/5 |
| LDR MCP search | 4/10 | 5/5 | 26 | 5/5 |

这些固定查询在上限 100 时各自与独立基准同集，重复和范围外记录均为 0。产品返回 26 份摘要，无检索警告。桌面前 10 条取自整批前缀，LDR 分别实发上限 10 和 100 的请求。相关性排序可能随时间和参数变化。全量收录相同时，首页重合率低仅表示顺序有差异。产品采纳了相关性排序，并保留 EDAT 窗口、完整性警告和按批次回看的功能。应用记录结果 ID 和当前题录，没有留存 NCBI 原始 XML。

两次桌面查询的 26 份题录逐项核对相同，前十只有 8 篇重合。候选 PMID 43190804 从第 6 位落到第 14 位。复核时请查看完整批次，并保存当时的标识和顺序。现有观测不能证明某种排序能稳定达到 90% 目标。

[检索快照](observations/discovery.json) 包含检索式、检索转换、PMID、抽样清单、MCP 引擎数及请求轨迹。使用题录、摘要和全文时应分别核对 [NCBI 数据使用声明](https://www.ncbi.nlm.nih.gov/home/about/policies/) 与各文献的授权。

### 近期论文与题名查找

用 ESearch 重新请求 4 个完整周和前面剩余 2 天的记录，按同一入库日期字段分段。五段并集与 30 天快照的 PMID 一致，段内和段间重复数均为 0。初次运行遇到一次 TLS 连接中断，完成重试后才统计。表中最后两列是将整月排名与各时间段求交，不能解释为连续订阅四周的表现。[分段记录](observations/windows.json)保留检索式、日期、翻译、标识与各入口重合数。

| 日期，首尾均含 | 论文数 | 其中的候选核查篇数 | 首次桌面前十所含篇数 | 再次桌面前十所含篇数 |
| --- | --- | --- | --- | --- |
| 11 月 26 日至 27 日 | 5 | 1 | 3 | 3 |
| 11 月 28 日至 12 月 4 日 | 6 | 1 | 2 | 1 |
| 12 月 5 日至 11 日 | 9 | 2 | 3 | 4 |
| 12 月 12 日至 18 日 | 4 | 1 | 2 | 1 |
| 12 月 19 日至 25 日 | 2 | 0 | 0 | 1 |

最后一周没有候选核查条目，无法单独计算该周的候选召回率。追踪最近文献时应同时查看完整批次。用 `python evaluation/oncology/window_control.py` 可离线复算分组。在线重测时先将对应的 discovery.json 放入新的私有目录，把目录路径和 `--fetch` 传给脚本。

独立运行原版 Agentero 0.21.0 随包的题名搜索，采用 `paper search` 的 `biomedical` 范围。原样传入上面的完整检索式，上限 10 的两次运行和上限 50 的一次运行都返回空列表。上限 100 被参数校验拒绝。改用 PMID 43152387 的完整题名，能找回来自 PubMed 的同一 DOI。见[原版对照记录](observations/upstream.json)。

这条路径会[聚合 PubMed、Semantic Scholar 与 Crossref](https://github.com/poco-ai/Agentero/blob/bbd017fb74911d36c0332e57856c1c6944460c1b/crates/agentero-core/src/features/paper/scholar_api/search.rs#L85)，[PubMed 题名请求上限为 5](https://github.com/poco-ai/Agentero/blob/bbd017fb74911d36c0332e57856c1c6944460c1b/crates/agentero-core/src/features/paper/scholar_api/sources/pubmed.rs#L56)，合并后[按题名相似度过滤](https://github.com/poco-ai/Agentero/blob/bbd017fb74911d36c0332e57856c1c6944460c1b/crates/agentero-core/src/features/paper/scholar_api/search.rs#L361)。原版输出没有逐源失败信息。不能由候选列表为空推断 PubMed 返回零条或所有来源请求都成功。工作台保留按题名找文献的入口，主题追踪单独走 PubMed。

生成式报告和 RSS 对照另行统计。当前检索表仅反映固定请求的返回值。
<!-- REPORT -->

## 检索语料与口径

在 Europe PMC 以标题或摘要中的 “quality of life” 和 “breast cancer” 检索，使用开放获取、含 PDF、首发日期在 2025-01-01 至 2026-08-30 及许可条件筛选。以 [PMC](https://pmc.ncbi.nlm.nih.gov/) 的 JATS 正文为准，逐篇验证 XML 中声明的 [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) 许可、PMCID、PMID、正文段数与 SHA-256。样本不代表全部肿瘤学文献。仓库仅保留标识、许可、校验值、标注与统计，不分发论文全文或模型生成的研究解读。

- [开发集](corpus.json) 有 39 篇、1,907 段，[题目](cases.json) 覆盖单篇核对、跨篇对比、反例与资料不足各 3 题。中英文各问一次。R10–R12 检查缺失的具体标识。
- [第二批](holdout/corpus.json) 有 33 篇、1,731 段，与开发集的文章不重叠。[第二批题目](holdout/cases.json) 提前固定相同题型数量，H10–H12 改用语料缺失的具名量表。看到首轮表现后加入名称缺失检查，复测结果仅作为回归数据。
- 计数单位为正文中各节直接子段落，折叠空白后长度超过 80 字符，从 1 开始计数。标注形式为 `PMCID:段落号`，不是 PDF 页码。英文正文只包含这批段落，未包含所有表格、图像或补充文件。
- Recall@10 的分母为每种语言 12 个目标段。3 道单篇题各 1 段、3 道对比题各 2 段、3 道反例题各 1 段。前十条中命中同一目标只计一次。资料不足题另计是否无候选、是否不产生陈述。命中标注段不等于找到了段中每个关键信息。
- 文档库评测给所有引擎相同的完整语料；实际桌面工作流由用户先选择 1–4 篇，再在选定材料中搜索。测试隔离了检索算法，不覆盖 PDF 抽取、图表识别或端到端 UI 耗时。桌面程序的 PDF 回查另行测试。

| 产品检索阶段 | 中文 Recall@10 | 英文 Recall@10 | 反例中文 / 英文 | 资料不足时无候选中文 / 英文 |
| --- | --- | --- | --- | --- |
| 开发集，早期算法 615feb4f2 | 6/12 | 10/12 | 1/3、3/3 | 1/3、0/3 |
| 开发集，当前算法 | 12/12 | 12/12 | 3/3、3/3 | 3/3、3/3 |
| 第二批，首次测量 | 11/12 | 12/12 | 3/3、3/3 | 0/3、0/3 |
| 第二批，名称检查后复测 | 11/12 | 12/12 | 3/3、3/3 | 3/3、3/3 |

第二批中文 H06 未找回 `PMC13117978:11`。本地词表和关键词不能覆盖所有改写。两批中开启一次按标识扩展均未贡献额外入选段落。无候选是对具体标识的保护，不能外推到因果推断、队列重叠或所有形式的证据不足。

### 同一个问题换个问法

对第二批 9 道有目标的题，另写[日常问法](holdout/rephrased.json)，保留原目标段并在运行前固定。选 4 篇的对照预先包含目标论文，再以 PMCID 排序补足 4 篇。结果只反映已知目标在前十条的位置。它高估了用户能提前选对论文的概率。

| 0.1.2 离线检索 | 中文原题 | 中文改写 | 英文原题 | 英文改写 |
| --- | --- | --- | --- | --- |
| 全部 33 篇 | 11/12 | 0/12 | 12/12 | 5/12 |
| 预先选好 4 篇 | 10/12 | 2/12 | 12/12 | 7/12 |

改写可能省略原来的限定条件或引入歧义，不能把这些结果理解为对所有口语问题的估计。建议先选定论文，使用原文的量表名、结局名称和试验编号等具体线索。参见[逐题排名](observations/wording.json)和[三篇 PDF 回查记录](observations/reader.json)。

## 四路对照

共用的回答协议采用本机 llama.cpp b13712，模型为 Qwen3-4B-Instruct-2507 的 unsloth Q4_K_M 量化，模型文件 SHA-256 为 `3605803b982cb64aead44f6c1b2ae36e3acdb41d8e46c8a94c6533bc4c67e597`。服务仅监听回环，单并发，8,192 上下文，Q8 KV，3 个 CPU 线程。统一回答请求温度 0、种子 7、输出上限 640 token。相同的结构化提示要求一条陈述对应一处连续引文。无候选时直接记录缺证，不调用回答模型。评测入口模拟受控材料下的回答，提示和模型能力与桌面用户的自选服务可能不同。

1. 桌面直接调用与工作台同一套 `segment`、`missingNamedTerms` 和 `rank`。关闭扩展作为主对照。文本片段最多 850 字符，默认至多 10 条。
2. [SAG-Benchmark bb7f827](https://github.com/Zleap-AI/SAG-Benchmark/tree/bb7f82751ba1576219f9d9ebd021128603d130c3) 的 `search_sag2` 各跑零轮和一轮。每个原始段落作为文档，候选 12，种子 3，扩展词上限 8。两组均独立执行首轮评分。用本机模型给候选打 0–10 分代替原决策服务，保持候选池、扩展、保留和多样性逻辑。结果不代表原服务或 SAG-Wiki 默认模式。
3. [PaperQA c692d0d](https://github.com/Future-House/paper-qa/tree/c692d0dfeac4a0296599f7fe21a253a58b7ac12a) 调用 `Docs.aadd` 和 `aget_evidence`，使用本地 sparse 向量、850 字符切块、80 字符重叠、跳过摘要。导入 39 篇得到 1,629 块。240 条候选均可唯一映射到原始正文。每块重叠至少 80 字符的段才计入目标，可覆盖多个段。为保证复现，十条上下文按文献 ID 和块名排序，仅比较前十覆盖。另保存原生 `aquery` 的提示，在释放索引进程后执行推理，再核对提示一致性并回放原生格式化流程。该附加结果与统一回答协议分开。
4. [LDR d628610](https://github.com/LearningCircuit/local-deep-research/tree/d62861065d665d726bfeb35ea4c6cd9225e64654) 仅用于发现测试，不进入上述四路。原版 Agentero 作为上游代码基线，产品对照使用 fork 中的工作台检索逻辑。

以下为评测方法。统一回答的生成、截断、拒答和逐条支持情况仍在核验，暂不用于判断引擎优劣。自动定位只能验证指定原句出现在片段中，无法证明陈述正确。
<!-- SCORES -->

## 如何复核

[逐题检索](observations/retrieval.csv) 和 [分组统计](observations/metrics.json) 保留段落号和时长。表内 `[n,d]` 代表命中数和分母。PaperQA 同一候选覆盖多个段落时在一格内用加号连接，空格分隔候选。所有时间均为毫秒。没有调用付费模型接口。电费、机器折旧和研究人员审阅成本未计入。

开发者可在源代码根目录运行 `python evaluation/oncology/audit_observations.py`，从公开的标识、排名与分类离线重算指标。此检查可发现计数或汇总不一致，无法复核原始引文或替代读者判断。

如需重新检索，请在独立目录中串行执行下列步骤，保留不同实验独立的输出目录。对照脚本不读取个人知识库。获取开放正文需要网络，模型评测使用事先配置好的回环服务。

```bash
python evaluation/oncology/prepare.py "$WORK/dev.json"
python evaluation/oncology/prepare.py "$WORK/test.json" --split holdout
node --experimental-strip-types evaluation/oncology/retrieve.mjs "$WORK/dev.json" "$WORK/development-guarded.json"
node --experimental-strip-types evaluation/oncology/retrieve.mjs "$WORK/test.json" "$WORK/holdout-guarded.json" holdout
python evaluation/oncology/score.py "$WORK" "$WORK/out" --desktop-only
```

本次整理与统计使用系统 Python 3.14，第三方对照使用独立的 Python 3.12 环境。桌面检索评测使用 Node.js 26 和项目锁定的 JS 依赖。[环境快照](observations/environment.json) 列出上游提交、实际导入的入口文件校验值和评测环境中安装的包版本。在线正文发生修订时校验会阻止静默替换，可用 `--xml` 指定获准使用的原始 JATS 文件。早期算法、调优中间版及第二批首轮的历史输出只在有相应快照时计入。

使用上面锁定的上游源码并分别创建 Python 环境。将 `SAG` 指向 SAG-Benchmark 仓库下的 `sag2` 子目录，使用其 pyproject 声明的依赖。PaperQA 使用 sparse 所需的基础依赖，LDR 使用 MCP、PubMed 和 OpenAI 兼容提供商所需依赖。根据阶段切换解释器。使用的服务地址为 `http://127.0.0.1:19651/v1`，模型别名为 `oa-eval`。确保仅调用本机服务。启动推理前先结束构建和索引。记录默认可从已经完成的请求继续，改动模型或协议时请另建记录目录。

```bash
mkdir -p "$WORK/results"
export PYTHONHASHSEED=7
python evaluation/oncology/paperqa_control.py "$WORK/dev.json" "$WORK/results"
python evaluation/oncology/controls.py sag "$WORK/dev.json" "$WORK/results" --sag-scripts "$SAG/scripts"
python evaluation/oncology/answer.py "$WORK/results" "$WORK/development-guarded.json"
python evaluation/oncology/answer.py "$WORK/results" "$WORK/development-guarded.json" --engine native
python evaluation/oncology/paperqa_control.py "$WORK/dev.json" "$WORK/results" --replay
python evaluation/oncology/score.py "$WORK" "$WORK/out" --native
```

发现测试用 `discovery.py reference`、`direct` 和 `report` 三个入口，每个入口后指定独立 JSON 输出路径。前两个不使用生成模型。独立基准与检索轨迹在快照中可直接核查。产品原始题录来自同一 Rust 搜索函数的固定日期测试，保存在评测机，未将摘要打包。不同日期再次运行时应记录新时间戳，重新评估清单和检索结果。

### 逐条复核

为独立阅读者准备的本机复核页可直接在浏览器打开。它将题录顺序打散，所有必读判断完成且没有待定项后才显示前十覆盖数。读者可打开 PubMed 核对来源。引用卡按内容合并，标注界面隐藏引擎和排名，逐条区分原句支持、上下文支持、部分支持和不支持，另标是否回应问题。复核页不自动保存，使用「保存进度」下载 JSON 文件，之后可载入继续。全部引用卡完成后可导出分类 CSV，展开分组统计看各入口的结果。分组信息在本机文件中，隐藏界面信息只能减少判断偏差，不能保证双盲。

维护者可用以下命令生成单独的本机文件。评测目录需要含固定主题题录的 `product.json`。省略 `--xml` 时只准备必读筛选。提供经校验的开发集 JATS 后可加入引用复核，需先运行完整评分。文件包含获准使用的原文片段和模型输出，保存在私有目录中，勿放入发行包。

```bash
python evaluation/oncology/assessment.py "$WORK" "$WORK/private/复核.html" --xml "$WORK"/pmc-xml/*.xml
```

运行 `python evaluation/oncology/review.py "$WORK"` 可在私有工作目录生成 `review-packet.json` 和 `review-blank.csv`。前者含问题、陈述、引文、对应片段和段落号，隐藏检索引擎及排名。相同卡片只需核查一次，汇总时按实际出现次数还原。未定位引文单列 `unlocated`，不给支持分。切勿将这份私有复核包作为分发物。

只在正确人群、时间、研究类型、比较对象与数值关系都成立时判为支持。标签 `direct` 表示引文本身足以支持陈述，`context` 表示还需要所给片段的其他文字，`partial` 表示只有一部分有依据，`unsupported` 表示未获支持或与原文矛盾。另用 `responsive` 的 `yes` 或 `no` 标明与题意是否相符。资料缺口单独标记 `gap` 或 `assertion`，后者表示含无引文的实质性陈述，两者的 `responsive` 留空。用下面的命令汇总一份独立标注。

```bash
python evaluation/oncology/review.py "$WORK" --labels "$WORK/review-filled.csv" --public "$WORK/review-out"
```
