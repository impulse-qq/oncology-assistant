# 独立知识服务

桌面端默认离线使用研究台。可以单独导入 [公开试验目录样例](examples/public-trials.sample.json)，或连接这个服务获取签名目录、按需分享公开编号、补查团队记录。Python、PostgreSQL 和图扩展都在服务器运行。桌面安装包无需这些依赖。

## 先试本机目录

在研究台的「公共目录」选择样例文件，核对范围和来源后启用。2026-12-27 UTC 快照取自 [ClinicalTrials.gov API v2](https://clinicaltrials.gov/data-api/api) 和 [PubMed](https://pubmed.ncbi.nlm.nih.gov/)。两组检索条件分别为 Breast Cancer、Lung Cancer，筛选已完成、干预性、含 III 期、入组至少 500 人、2015 至 2024 年完成的试验。文件内部有完整查询地址，包含 210 项试验、92 个简称、833 条登记引用和 658 条范围内的 PubMed 索引。没有摘要、论文正文或读者记录。此样例只供验证功能，不能据此断言检索完整、分析人群相同或某药有效。发布方应核实来源、授权、覆盖范围、更新时间和撤销方式。

SHA-256 `2caa1b12aac8a7c5198d8dbb82834bc454b5c203fab1ce34623f8c3499ace569`。将 PMID 25779558 与 28750133 加到同一文库，从一篇补查另一篇。应看到 NCT00667251 的联系。两篇论文的分析人群仍需分别核对。

## 服务部署

以下命令在 `services/knowledge` 运行，已用 Python 3.12 和 PostgreSQL 18 验证。为本服务准备独立数据库和两个不同的登录角色。离线管理账号负责迁移、授权、发布、投影。API 角色 `oa_runtime` 应无超级用户、建库、建角色、继承管理账号或绕过行安全的权限，不能拥有业务表。由管理员在数据库主机创建并通过受保护的凭据文件配置连接，按环境设置 TLS 和访问规则。下例以 libpq 的 `service` 配置名代替密码。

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

投影对单个文库加写锁，在同一事务重建并逐边核对版本和端点。适合试点规模。每次关系变化后可再执行，未重建期间 `sql_lag` 表示直接查表。查询只使用固定模板，返回前重新按普通表的库、状态、角色和版本校验。`sql_fallback` 表示图查询不可用。即使有行安全，AGE 内部表也只应授权给受信进程。停用时去掉 `OA_GRAPH` 并重启 API 即可。禁止将图当作备份恢复来源。
