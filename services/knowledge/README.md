# 独立知识服务

桌面端的「研究档案」默认在本机工作。可以单独导入 [公开试验目录样例](examples/public-trials.sample.json)，或连接这个服务获取签名目录、按需分享公开编号、补查团队记录。Python、PostgreSQL 和图扩展都在服务器运行。桌面安装包无需这些依赖。

## 先试本机目录

在「研究档案 → 公共目录」选择样例文件，核对范围和来源后启用。2026-12-27 UTC 快照取自 [ClinicalTrials.gov API v2](https://clinicaltrials.gov/data-api/api) 和 [PubMed](https://pubmed.ncbi.nlm.nih.gov/)。两组检索条件分别为 Breast Cancer、Lung Cancer，筛选已完成、干预性、含 III 期、入组至少 500 人、2015 至 2024 年完成的试验。文件内部有完整查询地址，包含 210 项试验、92 个简称、833 条登记引用和 658 条范围内的 PubMed 索引。没有摘要、论文正文或读者记录。此样例只供验证功能，不能据此断言检索完整、分析人群相同或某药有效。发布方应核实来源、授权、覆盖范围、更新时间和撤销方式。

SHA-256 `2caa1b12aac8a7c5198d8dbb82834bc454b5c203fab1ce34623f8c3499ace569`。将 PMID 25779558 与 28750133 加到同一文库，从一篇补查另一篇。应看到 NCT00667251 的联系。两篇论文的分析人群仍需分别核对。

## 服务部署

以下命令在 `services/knowledge` 运行，独立源码包解压后可在包含本说明和 `requirements.txt` 的目录运行。已用 Python 3.12 和 PostgreSQL 18 验证。为本服务准备独立数据库和两个不同的登录角色。离线管理账号负责迁移、授权、发布、投影。API 角色 `oa_runtime` 应无超级用户、建库、建角色、继承管理账号或绕过行安全的权限，不能拥有业务表。由管理员在数据库主机创建并通过受保护的凭据文件配置连接，按环境设置 TLS 和访问规则。下例以 libpq 的 `service` 配置名代替密码。

```sql
CREATE ROLE oa_runtime LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS;
```

```sh
python3.12 -m venv .venv
. .venv/bin/activate
python -m pip install -r requirements.txt
umask 077
export OA_DATABASE_URL="service=oa_admin"
python -m knowledge.admin init --runtime oa_runtime
python -m knowledge.admin create-library
```

记录返回的文库 UUID，在管理终端设置 `LIBRARY`。每人分别发放访问令牌，命令只输出一次。用安全渠道交付，避免将输出写入构建日志。数据库保存摘要。撤销后该账号后续请求被拒，已经共享的关系仍需另行撤回。

```sh
python -m knowledge.admin grant "$LIBRARY" reader
python -m knowledge.admin grant "$LIBRARY" contributor
python -m knowledge.admin grant "$LIBRARY" expert
# 需要撤销访问时
python -m knowledge.admin revoke "$LIBRARY" "$ACTOR"
```

另开受限的运行终端。只给 API 进程提供运行账号凭据。

```sh
. .venv/bin/activate
export OA_DATABASE_URL="service=oa_runtime"
python -m uvicorn knowledge.api:app --host 127.0.0.1 --port 8765 --no-access-log
```

`GET /healthz` 检查服务与表连接，`graph` 显示配置。仅在本机使用回环 HTTP。跨设备时在前面部署有可信证书的 HTTPS 反向代理，限制来源、请求速率和请求大小，避免记录令牌、请求正文、响应、完整查询和数据库参数。API 只接收有长度的 JSON，正文上限 256 KiB。桌面端输入服务根地址，不带 `/v1`、账号、查询参数或片段。服务禁用时本机仍可阅读、核对和补查。

## 从公开导出文件重建目录

在装好基础依赖的服务端运行。构建命令只读文件，无须数据库连接、模型或签名私钥。以下两个下载只用公开的试验编号和 PMID。先从 [ClinicalTrials.gov 研究记录](https://clinicaltrials.gov/study/NCT00667251) 核对范围，再从 [PubMed 结构化索引](https://pubmed.ncbi.nlm.nih.gov/help/#si) 取第二组映射。示例在新的空目录保存输入，重复执行时请另选输出目录。

```sh
dir=$(mktemp -d)
source_url='https://clinicaltrials.gov/api/v2/studies?format=json&query.id=NCT00667251&fields=NCTId,Acronym,Reference&countTotal=true'
curl -fsS --max-time 60 "$source_url" -o "$dir/registry.json"
curl -fsS --max-time 60 'https://eutils.ncbi.nlm.nih.gov/entrez/eutils/efetch.fcgi?db=pubmed&retmode=xml&id=25779558,28484925,28750133' -o "$dir/pubmed.xml"
python -m knowledge.build_catalog --day "$(date -u +%F)" \
  --registry "$dir/registry.json" "$source_url" --pubmed "$dir/pubmed.xml" \
  --example --list-missing --out "$dir/ma31.json"
```

此例以 2026-12-27 UTC 为准，产生 1 项研究、3 条登记引用、2 条 PubMed 索引。两种来源会独立更新，结果可能变化。摘要中出现的编号、参考文献和其他数据银行不会填到 PubMed 索引列。登记中同一 PMID 的不同角色原样保留。输出显示没有 PMID 的引用数、缺少 XML 的论文数及超出目录范围的索引数。显示零条不能用来断言研究没有后续发表。

- 每个 `--registry JSON PUBLIC_URL` 接受 [API v2](https://clinicaltrials.gov/data-api/api) 返回的一个完整研究集合。允许重复指定。要求 `countTotal=true`，选字段时至少含 `NCTId,Acronym,Reference`。有下一页时请拆成完整的较小检索组。编号相同但来源内容冲突时会停止。
- `--pubmed` 可列出多个 PubmedArticleSet XML。可先省略该参数配合 `--list-missing` 列出需补的 PMID。输入只用已获准的官方导出，每个文件最多 32 MiB，输出为至多 4 MiB 的新文件，已有文件不会被覆盖。
- `--day` 填数据快照的 UTC 日期。`--previous OLD.json` 会比较前一版的研究、引用和索引。核查移除或角色变化的条目、空白字段、源文件和检索范围。查询 URL 和正式简称会公开，不能带私有检索词、账号、凭据或临床资料。原始输入留在受控目录中。
- 演练保留 `--example`。准备正式目录时去掉它，把确认过的文件交给独立的签名发布步骤。本地导入、未再次核验的恢复副本和演练目录只能辅助查找。只有当前已验签的正式版本可以触发登记结果提醒。

## 签名发布

管理员准备 4 MiB 以内的 UTF-8 文件，采用样例结构。正式包使用 `trial-directory/v1`，新内容单独升版。保管好签名私钥，放在 API 主机和版本库以外。发布到这个服务的目录对所有访问者公开，严禁包含私人资料。

```sh
umask 077
openssl genpkey -algorithm EC -pkeyopt ec_paramgen_curve:P-256 -out "$KEY"
python -m knowledge.admin publish examples/public-trials.sample.json \
  --key "$KEY" --release 1 --scope "210 trials, two query cohorts" \
  --license-note "Evaluation sample. Check original sources."
```

密钥只需生成一次，`KEY` 指向一个新的文件。通过独立可信渠道将 `public_key` 交给读者。`GET /v1/catalogs/current` 返回目录原文、清单和签名。客户端验签并核对字节摘要、计数、日期和版本。下次发布可加 `--revoke 旧摘要`，撤销列表累计。停用当前目录不会清空本机已观察到的版本和撤销记录。离线期间无法获知新的撤销。新设备需管理员确认当前版本。密钥更换后在桌面重新输入新公钥。

## 共享、查询和撤回

- `reader` 可读取本库。`contributor` 可发布、撤回自己的关系。`expert` 还可撤回同库成员的关系。每次请求都按库校验令牌和有效角色。成员身份来自令牌。应用按库限定查询，并使用 [PostgreSQL 行安全](https://www.postgresql.org/docs/18/ddl-rowsecurity.html)。数据库凭据仅限受信服务，不能交给终端用户。
- `POST /v1/libraries/{library}/changes` 只接收指定操作。发布使用随机事件和关系 UUID、PMID、NCT、分析角色及预期版本 0。该记录表示成员提供的发现线索。撤回使用同一关系 UUID、新事件和当前版本。不会发送原文、备注、文件名或个人判断。客户端先保存意图再发送，同一事件可安全重试。撤回先到时服务会保留取消记录。
- `GET /v1/libraries/{library}/changes?after=0&limit=200` 顺序读取增量。客户端在本地同一次提交中更新收录状态和游标。恢复旧备份后先核对，仍无回执的条目可明确撤回。退回旧数据库备份会破坏游标和已执行操作的对应关系，恢复应先隔离写入并核对事件历史。
- `POST /v1/libraries/{library}/related` 接收起点 PMID，后续页带 `after` 和 `snapshot`。变更并发时返回 409，请从头查。返回角色、方向、关系 ID 和修订，限定 `discovery_only`。本机再按文库、日期和重复标识过滤。失效、仅背景或未覆盖的信息都不能成为已回答依据。
- 撤回立即停止在线查询使用，增量隐藏撤回记录的公开字段。撤回会留下审计事件和历史行。旧备份、已显示内容、日志和旧图副本需按部署方保留策略另行清理。停服前核对未完成的撤回。维护时先备份，`init` 可以重复执行，迁移文件用摘要检查。回滚先停写、保留新事件，再按适配的代码和数据库版本恢复。

## 启用图数据库

默认用 PostgreSQL 自连接。这类两步查询也可走 [Apache AGE](https://age.apache.org/download/)，使用与数据库大版本匹配的扩展，测试组合为 PG 18 与 AGE 1.7.0。参照[扩展初始化步骤](https://age.apache.org/age-manual/master/intro/setup.html)安装并在专用数据库执行 `CREATE EXTENSION age`。确保运行会话加载 AGE，测试环境在数据库端配置 `session_preload_libraries = 'age'`。重连后在受信管理员终端运行投影，用 `OA_GRAPH=age` 重启 API。

```sh
python -m knowledge.admin project "$LIBRARY" --runtime oa_runtime
```

投影对单个文库加写锁，在同一事务重建并逐边核对版本和端点。非空投影会在提交前更新图表的查询统计信息。全量重建适合试点规模。启用图前可在本机按相同游标核对两种查询的路径、分页和耗时。本版只做同一研究下的两跳补查，普通表已有双向索引，启用图不保证提速。每次关系变化后可再执行，未重建期间 `sql_lag` 表示直接查表。查询只使用固定模板，返回前重新按普通表的库、状态、角色和版本校验。`sql_fallback` 表示图查询不可用。即使有行安全，AGE 内部表也只应授权给受信进程。停用时去掉 `OA_GRAPH` 并重启 API 即可。禁止将图当作备份恢复来源。

## 可选的受控抽取与专家审核

默认关闭。同步公开关系与授权发送原文是独立操作。也可以仅在桌面使用本机规则，或自行预览并直连模型。团队处理需要管理员启用、指定执行账号、配置收件方及留存说明。部署前在本组织核对全文许可、保密范围、个人信息处理和模型合同。不要用真实患者资料试运行。

### 分离账号和进程

先用管理账号重新运行 `init` 应用迁移。在数据库主机为执行进程创建单独的登录账号，权限与 API 登录账号分开。可以给不同文库配置不同登录账号、数据库和进程。

```sql
CREATE ROLE oa_worker LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS;
```

```sh
# 管理终端
export OA_DATABASE_URL="service=oa_admin"
python -m knowledge.admin init --runtime oa_runtime
python -m knowledge.admin worker "$LIBRARY" oa_worker
python -m knowledge.admin ai "$LIBRARY" enable
```

每次执行 `ai enable` 或 `ai disable` 都会更新授权版本，并在同一事务内清除该库原有任务的正文、结果与审核理由。更换供应商、模型或保留策略时，先停发，清点在途任务，再切换。示例的 `MODEL_BASE` 是包含版本路径的 OpenAI 兼容地址，如 `https://models.example.org/v1`。只允许 HTTPS 或本机回环 HTTP。向 API 和执行进程提供完全相同的三项配置，服务将它们与提示、预算、文库和授权版本一起计算摘要。

```sh
export OA_AI_BASE="$MODEL_BASE"
export OA_AI_MODEL="$MODEL_ID"
export OA_AI_RETENTION_NOTE="$APPROVED_PROVIDER_NOTICE"
```

API 仍以上述 `oa_runtime` 账号启动，不需要模型凭据。单独准备执行环境。执行进程只需要访问数据库和批准的模型地址。避免让数据库、检查点、密钥或应用日志出现在公共目录，限制出站地址。可用 `--once` 试跑一个排队步骤。

```sh
python3.12 -m venv .worker
. .worker/bin/activate
python -m pip install -r requirements-worker.txt
umask 077
export OA_DATABASE_URL="service=oa_worker"
export OA_AI_KEY_FILE="$MODEL_SECRET_PATH"
python -m knowledge.worker "$LIBRARY" --checkpoints "$PRIVATE_DIR/review.sqlite"
```

`OA_AI_KEY_FILE` 只给执行进程，文件内容是模型令牌，回环测试模型无需令牌时可省略。不要开启请求正文记录、外部跟踪、模型缓存或自动重试。每个文库用一个受保护的检查点文件。检查点仅用于 [LangGraph 审核中断与恢复](https://docs.langchain.com/oss/python/langgraph/interrupts)，内容只含文库、任务和版本指针及框架元数据。数据库负责记账。模型发送独立于可重放节点。若检查点缺失，待终审记录可从 PostgreSQL 重建审核步骤。数据库恢复需先核对服务商账单与已发送事件，避免重复调用。

### 操作与故障处理

1. 贡献者或专家在桌面输入本次团队连接。到「建模与审核」选择最多四段、任务类型和「服务端抽取」。读取政策、核对接收方和完整输入，分别允许本次共享与模型发送。抽取包包含片段、文档代号、获准使用的定义及版本。题名、路径和疑问不会单独上传。原文自身可能含有敏感信息。
2. 以 `/v1/libraries/{library}/extractions` 为根。`GET /policy` 读取当前设置，`POST` 提交，`GET` 分页读状态，`GET /{job}` 读详情。只有提交者和同库专家可见该任务。每位成员每库滚动 24 小时最多提交 20 次。输入相同的活动任务去重。每个任务最多一次应用层请求，模型接收系统消息与用户消息，输出上限 6,144 token。额度指请求和输出上限，实际费用以供应商为准。
3. 任务保留发送名额后才出网。执行中断超过五分钟且未收到结果的任务进入 `uncertain`。超时、异常状态、截断、未知字段、缺失片段或名称类型错误不会自动补发。先对照服务商记录，再决定是否手动停止、关闭本机尝试和提交新任务。关闭本机尝试不会停止服务器任务。
4. 同库专家在「团队任务」主动读取列表与详情，按每个候选填写意见。`POST /{job}/reviews` 重新检查角色、任务版本、内容摘要、候选和许可。被拦截或待补证的条目只能退回。执行进程恢复后再次核对并完成审核。提交者主动取回时按当前原文及定义重新检查，审核意见和本人判断分开保存。该操作不会发布团队事实。
5. `POST /{job}/stop` 停止并清除服务内的片段、候选和意见，保留任务号、摘要、调用标记、事件及时间。先到的停止请求会阻止后到的同编号提交。已发给模型的内容无法收回，读者已保存的本机副本与备份按各自策略管理。任务自提交起 24 小时后停止提供正文。执行进程会清理到期行，停机期间由管理员在受信环境执行下列清理。管理员还可撤销成员或移除执行账号。撤销提交者时清理其任务，撤销专家时清理尚未完成终审的相关任务。

```sh
# 管理终端，按需执行
python -m knowledge.admin purge-expired
python -m knowledge.admin ai "$LIBRARY" disable
python -m knowledge.admin worker "$LIBRARY" oa_worker --remove
```

清理逻辑针对在线表。数据库备份、WAL、模型平台、已查看资料和本机备份各有独立生命周期。不保留检查点内的正文也无法代替对这些存储的权限和保留期管理。

### 让桌面、API 和执行进程使用同一版规则

当前版本为 `oa-research/4`。执行进程会在获准的选段内复核候选边界，避免采纳被截短的单词和研究编号。桌面端还会对照所选文字前后的原文。服务提供的处理政策和输入摘要会绑定版本。升级前先暂停新提交，在原环境处理已发送、待审核与状态未知的任务。让需要保留个人记录的提交者先取回结果，检查待撤回和留存策略。停写后备份数据库，按文库保护检查点。先更新管理脚本与数据表，再一起更新 API、执行进程和桌面端。检查基础共享、图投影版本和抽取政策都符合预期，再开放新任务。

策略或模型配置改变后，旧任务可能不再出现在当前列表中，待执行任务会重新核对许可。不要通过回滚检查点重发。先核对事件与模型服务记录，必要时按任务号清理。桌面端旧规则下的审核可回看，原候选需按当前规则重新提议。更新规则不会自动在新模型上重跑以前的材料。

## 可选的离线对照

[虚构的单片段案例](examples/synthetic-unit.json)包含工作台格式的词表、片段和五条有意混入错误的候选。用第三个独立环境运行，API 和工作进程均无需安装此项。

```sh
python3.12 -m venv .venv-lab
.venv-lab/bin/python -m pip install -r requirements-lab.txt
.venv-lab/bin/python -m study_lab.replay examples/synthetic-unit.json
```

支持 Linux 下的 Python 3.12，允许回环通信。建议使用禁止外网的临时环境，限用获准的评测材料。工具不会读取服务配置、调用付费端点或写入知识库。结果包含符号、偏移和摘要，仍应视为研究数据。不要向公众暴露 [OntoCast HTTP 接口](https://growgraph.github.io/ontocast/reference/http_api/)。

- `directGate` 用服务端规则检查原候选。进程另把同一组主谓宾、类型与标签转为 Turtle，在独立临时目录固定 OntoCast 0.9.4 的词表、SHACL 约束、单元和一次本机模拟响应。禁用合并、推理、缓存和额外评议。
- 读取处理前后的目录及该版本的完整定义，检查单元完成度、校验覆盖和修复记录。用支持 RDF 三元组项的解析器保留每个来源，核对文本摘要、块号和完整图，另对显式类型执行 SHACL。仅接受单个有界 `facts` 单元。无候选返回 `empty`。丢失来源、修改类型或验证失败以非零状态退出。
- 原句及分析字段单独保留。还原主谓宾后按原记录逐处关联，再次执行同一服务端校验，见 `afterRDFGate`。偏移从片段起点计 UTF-16 单元，含起点、不含终点。示例中三条待专家核查，CX-002 因原文明示排除而拒绝，项目终止因缺少直接依据搁置。通过 SHACL 仍可能与原文相反。
- `/process_unit` 本次没有给出内置的版本读取回执，结果标注 `unitVersionReceipt: false`。`observedCatalog` 只证明两次独立读取一致。只做回放，不能据此发布结果或判断真实模型的准确率、成本和节省的工时。更换依赖版本前须重新核对接口行为。
