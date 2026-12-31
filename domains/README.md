# 维护论文领域

[切换领域与演练](../docs/paper-domains.md) · [入口与工作台数据](../docs/oncology-workspace.md) · [知识基础设施路线图](../docs/ROADMAP.md)

用领域来区分论文里的术语、阅读问题和可审核的关系。文件、题录、原文定位、笔记、复习、授权及审核流程由各领域共用。产品名和历史目录 `oncology`、桌面命令及数据库路径沿用原名，避免改动已有知识库的位置和桌面协议。

## 改哪些文件

| 目录 | 包含的内容 | 继承关系 |
| --- | --- | --- |
| [common](common/) | 方法、数据、任务、指标，通用阅读和综述 | 为其余领域提供基础词汇 |
| [pharmaceutical](pharmaceutical/) | 研究、项目、干预、人群、终点、报告关系和临床阅读 | 加入通用词汇，自行定义临床字段和关系 |
| [oncology](oncology/) | 癌种、疗法、生存终点、HR 等缩写的专科释义和检索例子 | 合并通用与制药词汇，复用临床关系和字段，覆盖部分精读提示及版本 |
| [ai-llm](ai-llm/) | 训练、评测、复现、模型与基准的关系 | 加入通用词汇和通用阅读提示，独立声明字段及关系 |

每个目录的三个 JSON 都由 [domains.ts](../src/lib/paper/domains.ts) 静态导入并校验。修改后需要重新构建应用。备份只能选择已知领域，不能提供自定义正则、提示、脚本或服务地址。

- **`terminology.json`** 管理中英文补查词 `glossary`、双向别名 `aliases`、相关词 `related`、完整名称 `names`、标识符 `identifiers` 和可选的标识符格式 `identifierPatterns`。`senses` 每行依次为稳定键、缩写、中文、英文。`cues` 只为指定释义提供上下文提示。个人词义只在本库当前领域生效。同名有歧义时保留原词，选择释义后再按对应含义补查。
- **`reading.json`** 管理入口示例、周报标题 `digest`、临床工具开关、可用精读模式 `modes` 与关注点 `focus`、取段关键词、比较限制、按显示顺序排列的 `fields` 和可选优先条件 `prefer`。PDF 和摘要共用字段。先匹配字段，再优先取符合条件的原句，未命中优先条件时保留首个线索。CSV 按相同字段导出。新增显示项还要同步[简体中文](../src/i18n/locales/zh-CN/oncology.json)和[英文](../src/i18n/locales/en/oncology.json)的字段名、模板说明、提纲与示例。
- **`ontology.json`** 管理词表版本 `edition`、审核规则版本 `policy`、可审核概念类型 `categories`、关系签名 `relations` 和演练句 `example`。`queryHints` 按顺序测试问题中的关键词，只调整已审核关系的展示顺序。通用科研与大模型使用有向句式，每条 `patterns` 只写一个 `$S` 和一个 `$O`，分别代表原句中连续的主语和宾语名称。临床关系另由[临床规则](../src/lib/paper/oncology/knowledge/modeling/clinical-rules.ts)核对登记号、报告角色和限定条件。

词汇从基础层向专科层依次加入。`names`、`glossary` 的同名键由后层覆盖。精读模式列表、对比字段和本体签名按整组选择，不能把临床关系混入模型论文。以 `Orion-7B was evaluated on MMLU.` 为例，`EVALUATED_ON` 的两端必须分别是 `Model` 与 `Benchmark`。先采纳定义，再从原句抽取和审核关系。不能由同页出现两个名称推断它们有关系。

## 版本、范围与核验

- 调整既有内置词义时更新受影响领域的 `edition`，改变候选定义、关系、判定规则或建模提示时同步更新对应 `policy`。修改共享定义要检查全部继承者。已保存历史继续保留。重查和导出要重新核对有效版本、已采纳定义、关系类型、原文指纹、位置和本次 OCR 授权。
- [工作台状态](../src/lib/paper/oncology/knowledge/state.ts)在 `research.domain` 保存选择，在 `research.archives` 保存未启用领域的术语、核对、抽取、批次、实体合并和本地主题。旧记录缺少领域时按 `oncology` 解释。旧肿瘤建模请求保留原封包和版本。其他领域显式带领域标识。团队抽取端仍使用原肿瘤协议。
- 新增领域要在 [domains.ts](../src/lib/paper/domains.ts) 注册稳定 ID、导入相应 JSON 并声明组合。新增概念类型或模板时同时检查类型枚举、双语文案、[关系核验](../src/lib/paper/oncology/knowledge/modeling/decide.ts)、[阅读入口](../src/components/library/oncology/)。接入新数据源时明确请求内容与触发条件，保留用户确认。添加一个术语或调整现有例子通常只涉及对应 JSON。
- 验收时至少覆盖未标注领域的旧库、多库独立、切换后切回、完整备份、歧义缩写、相近型号、否定与冲突、换稿失效，以及仅本机预览时的联网行为。可按[大模型演练](../docs/paper-domains.md#用两篇大模型论文试一次)检查实物 PDF，再用原有临床例子回归。
