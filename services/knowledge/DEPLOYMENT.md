# 在 Linux 部署独立知识服务

这份手册供维护团队文库的人使用。个人阅读、术语核对、关系建模、疑问追踪和核查单导出都能在桌面完成。只想用公开数据练习时，打开 **研究档案 → 公共目录 → 从文件导入目录**，选择[样例 JSON](examples/public-trials.sample.json) 即可。

**建议先在空文库验证基本共享。** 下文使用 Python 3.12、PostgreSQL 18 和本机 `127.0.0.1:18765`。这个示例端口避开了桌面 MCP 默认的 `8765`。其他电脑通过 HTTPS 访问 API。数据库、执行进程、模型凭据和目录签名私钥均不分发到桌面。

| 需求 | 部署范围 | 验收信号 |
| --- | --- | --- |
| 签名公共目录 | PostgreSQL、API、单独的发布环境 | 在桌面核对签名、范围与版本后手动启用 |
| 按文库共享论文和试验编号 | 上述数据库和 API、个人令牌。可不发布目录 | 核对共享状态，提交与撤回都有回执 |
| 让图数据库做两跳补查 | 在同一数据库选装 Apache AGE | 有效查询的 `backend` 为 `age`，关系变更后先查普通表 |
| 让团队专家审核模型候选 | 单独的执行账号、进程、获准模型和检查点 | 贡献者可查看处理政策，专家处理后提交者可取回结果 |

## 1. 固定源码和环境

选用与桌面构建相同的 Git 提交。以下在该版本的 `services/knowledge` 目录下操作，独立源码包则进入含 `knowledge/` 和 `requirements.txt` 的目录。示例服务管理器使用 `/opt/oa-knowledge/current` 表示这个目录。先确认下载来源和提交号，再由部署账号建立环境。安装完毕后运行账号只读代码和依赖。

```sh
umask 077
python3.12 -m venv .venv
.venv/bin/python -m pip install -r requirements.txt
.venv/bin/python -m pip check
.venv/bin/python -m knowledge.admin --help
```

`umask 077` 下新建的虚拟环境默认只供安装账号访问。若运行账号不同，由管理员通过专用组或 ACL 让运行账号能穿过上级目录、读取代码与依赖、执行解释器。保留程序目录的写权限给部署账号。凭据和检查点单独设置权限。请直接在最终路径创建虚拟环境，换路径时重建。

只启用共享和目录时装这一份依赖即可。API 使用 `knowledge.api:app`，无须启动模型、图扩展或 OntoCast。设置不同操作系统账号和凭据目录，分开管理、API 和可选的执行进程。下文示例中 `oa-api` 是 Linux 服务账号，`oa_runtime` 是 PostgreSQL 登录角色。

## 2. 准备数据库和连接

由 DBA 在目标集群用 `psql` 连接维护库。下面只用于**首次创建**，同名角色或库已存在时请先核查归属。使用具备创建角色和数据库权限的账号，逐句执行，不要包在事务中。`\password` 会交互式询问密码。

```sql
\set ON_ERROR_STOP on
CREATE ROLE oa_admin LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS;
CREATE ROLE oa_runtime LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS;
CREATE DATABASE oa_knowledge OWNER oa_admin;
REVOKE CONNECT ON DATABASE oa_knowledge FROM PUBLIC;
GRANT CONNECT ON DATABASE oa_knowledge TO oa_admin, oa_runtime;
\password oa_admin
\password oa_runtime
```

本例数据库与 API 同机，数据库监听回环地址。由 DBA 限制 `pg_hba.conf` 中允许的库、角色、来源和认证方式，例如本机 SCRAM。数据库在其他主机时，按实际域名和受信 CA 配置 [TLS 身份校验](https://www.postgresql.org/docs/18/libpq-ssl.html)，使用 `sslmode=verify-full`。禁止让终端用户直连数据库。应用层令牌和行安全策略依赖受信 API 进程。

为每个账号分别提供 [libpq 服务文件](https://www.postgresql.org/docs/18/libpq-pgservice.html)和[密码文件](https://www.postgresql.org/docs/18/libpq-pgpass.html)。每个文件只有所属账号可以读，凭据目录用 `0700`，文件用 `0600`。以下示例只给 API。将以下内容保存为 `pg_service.conf`。

```ini
[oa_runtime]
host=127.0.0.1
port=5432
dbname=oa_knowledge
user=oa_runtime
```

`pgpass` 对应一行。用实际值替换占位文字，密码中的 `:` 和 `\` 按 libpq 规则转义。不要把密码写进 shell 历史、Git、工单或日志。

```text
127.0.0.1:5432:oa_knowledge:oa_runtime:<运行账号密码>
```

管理终端在自己的私有目录准备同样两份文件，将节名、用户名和密码改为 `oa_admin`。下文的 `/etc/oa-knowledge/admin` 和 `/etc/oa-knowledge/api` 必须分别授权。连接前用 `psql` 核对目的地。

```sh
# 管理终端
export PGSERVICEFILE=/etc/oa-knowledge/admin/pg_service.conf
export PGPASSFILE=/etc/oa-knowledge/admin/pgpass
export OA_DATABASE_URL='service=oa_admin'
psql -X "$OA_DATABASE_URL" -c 'SELECT current_database(),current_user'
.venv/bin/python -m knowledge.admin init --runtime oa_runtime
```

预期为 `oa_knowledge` 和 `oa_admin`。`init` 建立 `oa` 模式，应用迁移并授权。成功时输出 `{}`，可重复运行。旧迁移摘要不同会中止，先核对代码与备份，保留已应用的迁移原件。发布签名目录可以跳过下一节。

## 3. 创建文库与个人令牌

```sh
# 管理终端，每个新团队文库只执行一次
.venv/bin/python -m knowledge.admin create-library
```

把返回的 `library` 字段填入下方变量，保留引号。只为实际需要的人执行对应的 `grant`。每次调用都会新建成员，输出该文库的 `library`、成员 `actor` 和一次性显示的 `token`。在受保护的交互终端执行，分别交付令牌并记录成员与 `actor` 的对应关系。

```sh
export LIBRARY='<返回的文库 UUID>'
.venv/bin/python -m knowledge.admin grant "$LIBRARY" reader
.venv/bin/python -m knowledge.admin grant "$LIBRARY" contributor
.venv/bin/python -m knowledge.admin grant "$LIBRARY" expert
```

读者可查询，贡献者可共享及撤回自己的关系，专家还可撤回同库成员关系、审阅团队任务。**撤销账号会清除受影响任务的内容**，不会自动撤回已经共享的关系。需要撤权时，核对文库、成员、在途任务后执行 `.venv/bin/python -m knowledge.admin revoke "$LIBRARY" "$ACTOR"`。令牌泄露时立即撤权，按需重新发放。

## 4. 启动并验收 API

```sh
# API 终端，使用 oa-api 操作系统账号
export PGSERVICEFILE=/etc/oa-knowledge/api/pg_service.conf
export PGPASSFILE=/etc/oa-knowledge/api/pgpass
export OA_DATABASE_URL='service=oa_runtime'
export OA_GRAPH=sql
.venv/bin/python -B -c 'import knowledge.api as api'
psql -X "$OA_DATABASE_URL" -c 'SELECT current_database(),current_user'
.venv/bin/python -m uvicorn knowledge.api:app --host 127.0.0.1 --port 18765 \
  --no-access-log --no-proxy-headers
```

导入 API 应正常退出且没有报错。先核对数据库为 `oa_knowledge`、账号为 `oa_runtime`。若出现权限错误，先用本节的运行账号核对目录、虚拟环境和连接文件。在同机另一终端检查，`LIBRARY` 取第 3 节的文库 UUID。后两条故意不带令牌。

```sh
root=http://127.0.0.1:18765
curl --noproxy '*' -fsS "$root/healthz"
curl --noproxy '*' -sS -o /dev/null -w '%{http_code}\n' "$root/v1/catalogs/current"
curl --noproxy '*' -sS -o /dev/null -w '%{http_code}\n' "$root/v1/libraries/$LIBRARY/changes"
```

1. 健康检查应返回 `{"ok":true,"graph":"sql"}`。它会读目录表，无法证明成员授权、图投影或模型可用。
2. 尚未发布目录时第二条为 `404`，按[签名发布](README.md#签名发布)发布后为 `200`。所有能访问该路径的人均能读取完整目录。请只发布允许公开的数据。
3. 有效 UUID 但无令牌时第三条应为 `401`。在同机桌面 **研究档案 → 知识服务** 输入服务根地址、团队文库 ID 和个人访问令牌，点 **核对共享状态**。全新空文库应显示版本 0。跨设备访问先完成下一节。
4. 用练习文库的贡献者账号预览并确认共享一条已核对的 PMID 与 NCT 关系，在另一账号核对状态。查两跳路径时，需要两篇不同 PMID 分别关联同一项试验，目标文章也应在读者本机库中。用读者账号查到后，贡献者撤回一条，再从头查询。待远端确认后，撤回的路径应消失。

**分开核对两种版本。** 在全新练习文库中，依次发布两条不同关系，再撤回其中一条。读者每次点 **核对共享状态** 应依次看到团队版本 1、2、3。独立发布的签名目录有自己的版本号，不随这三次操作改变。点 **清除连接** 后应看到地址和凭据输入框清空。已启用的目录仍在本机，需另到 **公共目录** 点 **停用目录**。清除连接不会撤回已共享的关系。

## 5. 持续运行与 HTTPS

前台验收成功后先停止该前台进程，避免占用同一端口。下面是可选的 systemd 单元 `/etc/systemd/system/oa-knowledge.service`。预先创建无特权的 `oa-api` 用户和组。确认它能读取 API 的连接文件、程序和虚拟环境，不能读取管理、签名或模型凭据。

```ini
[Unit]
Description=Oncology Assistant knowledge API
After=network.target

[Service]
User=oa-api
Group=oa-api
WorkingDirectory=/opt/oa-knowledge/current
Environment=PGSERVICEFILE=/etc/oa-knowledge/api/pg_service.conf
Environment=PGPASSFILE=/etc/oa-knowledge/api/pgpass
Environment=OA_DATABASE_URL=service=oa_runtime
Environment=OA_GRAPH=sql
Environment=PYTHONDONTWRITEBYTECODE=1
ExecStart=/opt/oa-knowledge/current/.venv/bin/python -m uvicorn knowledge.api:app --host 127.0.0.1 --port 18765 --no-access-log --no-proxy-headers
Restart=on-failure
RestartSec=5
UMask=0077
NoNewPrivileges=true
PrivateTmp=true
ProtectSystem=strict
ProtectHome=true

[Install]
WantedBy=multi-user.target
```

由主机维护人员执行 `systemd-analyze verify /etc/systemd/system/oa-knowledge.service`，然后 `systemctl daemon-reload` 和 `systemctl enable --now oa-knowledge.service`。用 `systemctl status oa-knowledge.service` 和本机 `/healthz` 检查。修改单元后先重载再重启。将程序放在主目录会受 `ProtectHome` 限制。

**跨设备只提供可信 HTTPS。** 下面是放在 Nginx `http` 块内的配置示例。替换域名、证书和允许访问的网段。只允许来自团队网络的流量，按接入方式调整频率与地址限制。仅向客户端转发 `/v1/`，健康检查留在主机。不要启用外部请求追踪或缓存。

```nginx
limit_req_zone $binary_remote_addr zone=oa_api:10m rate=10r/s;
server {
    listen 443 ssl;
    server_name knowledge.example.org;
    ssl_certificate     /etc/oa-knowledge/tls/fullchain.pem;
    ssl_certificate_key /etc/oa-knowledge/tls/private.key;
    access_log off;
    location /v1/ {
        allow 192.0.2.0/24;
        deny all;
        limit_req zone=oa_api burst=20 nodelay;
        limit_req_status 429;
        client_max_body_size 256k;
        client_body_buffer_size 256k;
        proxy_pass http://127.0.0.1:18765;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header Authorization $http_authorization;
        proxy_set_header Connection "";
        proxy_request_buffering on;
        proxy_next_upstream off;
        proxy_cache off;
        proxy_max_temp_file_size 0;
    }
    location / { return 404; }
}
```

执行 `nginx -t`，验证通过后让维护人员重载。核对[转发行为](https://nginx.org/en/docs/http/ngx_http_proxy_module.html)和[请求大小](https://nginx.org/en/docs/http/ngx_http_core_module.html#client_max_body_size)。错误日志也可能含路径和查询参数，限制其访问与留存。用团队网络内的客户端重做第 4 节的无令牌和带令牌检查。请求应直接到最终地址，桌面不会跟随重定向。**服务根地址填 `https://knowledge.example.org`，不带 `/v1`**。桌面会自己追加路径。跨设备不能填写服务器的 `127.0.0.1`。

## 6. 按需加图数据库或团队抽取

- **图数据库。** 参照[启用图数据库](README.md#启用图数据库)。由 DBA 建扩展、配置会话加载、重连并执行投影。启用前后按同一文库版本比较查询结果。只有应用实际的关联查询返回 `backend=age` 才证明本次走了图。`sql_lag` 和 `sql_fallback` 都会读取 PostgreSQL 普通表。关系变化后按文库重建。需要停用时将 API 的 `OA_GRAPH` 改回 `sql` 并重启，保留普通表。
- **团队抽取。** 参照[受控抽取与专家审核](README.md#可选的受控抽取与专家审核)。为执行进程创建单独的 `oa_worker` 登录、连接文件和私有检查点目录。若按第 2 节限制了数据库连接，务必另授 `CONNECT`。API 和执行进程保持同一版代码、相同的三项模型政策配置。只有执行进程读取 `OA_AI_KEY_FILE`。用无待办的练习库试运行 `--once`，再让贡献者核对接收方和预算。`--once` 会处理已有任务，可能触发真实调用。
- **暂停维护。** 先限制新写入、等待在途操作结束，再停执行进程和 API。`ai enable` 和 `ai disable` 都会改变授权版本、清除任务内容。临时停机只需停止进程。

## 7. 备份、恢复演练与升级

备份应覆盖业务表、权限配置和独立保管的密钥。使用隔离、受保护的备份位置，限制数据库、WAL、备份、事件和模型端记录的留存。下面是 PostgreSQL 18 **业务数据的逻辑备份**。`oa_admin` 拥有 `oa` 下的业务表。停写并记录各库版本、发布版本和未完成任务，检查备份文件，另按机构要求保留整库恢复能力。

```sh
# 管理终端，使用第 2 节的连接环境
umask 077
backup=$(mktemp -d)
psql -X 'service=oa_admin' -c 'SELECT id,head,projected,allow_ai FROM oa.libraries'
pg_dump --dbname=service=oa_admin --schema=oa --format=custom --no-privileges \
  --file="$backup/oa.dump"
pg_restore --list "$backup/oa.dump"
```

将备份转存到受保护的持久位置。此文件含令牌摘要、成员、关系、目录、事件以及可能尚未清除的任务内容。它不含数据库角色、登录凭据、图投影、签名私钥、模型凭据、检查点文件或桌面资料。另存角色授权清单和服务配置。按文库备份已正常停止的执行进程的检查点目录。

**恢复只在隔离的新库演练。** 由 DBA 用 `template0` 建空库，属主为 `oa_admin`，按第 2 节限制连接。在管理账号的服务文件和密码文件中为新库设置 `restore_admin`，核实其 `dbname` 与正式库不同。先建所需登录角色，保持 API 和执行进程关闭。只从可信备份恢复。

```sh
export OA_DATABASE_URL='service=restore_admin'
psql -X "$OA_DATABASE_URL" -c 'SELECT current_database(),current_user'
# 人工确认上一行显示隔离的新库后继续
pg_restore --dbname="$OA_DATABASE_URL" --single-transaction --exit-on-error \
  --no-owner --no-privileges "$backup/oa.dump"
.venv/bin/python -m knowledge.admin init --runtime oa_runtime
psql -X "$OA_DATABASE_URL" -c 'SELECT id,head,projected,allow_ai FROM oa.libraries'
```

对照 [pg_dump](https://www.postgresql.org/docs/18/app-pgdump.html) 与 [pg_restore](https://www.postgresql.org/docs/18/app-pgrestore.html) 的作用范围。恢复后按顺序检查。

1. 比对文库和事件版本、成员撤权、目录签名与撤销清单、待处理的共享撤回。回滚到旧数据可能恢复已经撤销的权限或任务，先核实并补齐缺失事件。不要重置桌面游标来掩盖差异。
2. 先用指向恢复库的独立 API 连接和 `OA_GRAPH=sql` 做只读核查。备份中的 `projected` 数值可能仍等于 `head`，图本身未备份。启用 AGE 前在新库重新建扩展并逐库重建投影。
3. 对照原授权清单核实 `oa.workers`，对允许的账号按文库重新执行 `knowledge.admin worker` 以恢复表授权。核对已调用模型的事件、账单和 `uncertain` 任务，清理到期内容。仅在排除重发风险后重新开放抽取。
4. 正式升级先在副本跑迁移与验收，停写后保留升级前代码、数据库和检查点。一起更新桌面、API、执行进程和[规则版本](README.md#让桌面api-和执行进程使用同一版规则)。遇到异常先停止新写入，保留升级后的事件与回执，核实数据版本再回退。在线操作无法用桌面备份撤销。

## 常见症状

| 看到的现象 | 先检查什么 |
| --- | --- |
| 服务无法启动或本机连不上 | 核对工作目录、Python 环境、端口占用和服务运行账号。桌面 MCP 通常使用 `8765` |
| `/healthz` 报 503 | 用 API 账号核对服务文件、密码文件权限、数据库连接和 `init --runtime` 授权。外部代理示例未暴露健康路径 |
| 目录为 404，或根路径返回 404 | 先确认是否已发布目录。使用最终根地址，桌面会追加 `/v1`。本服务没有网页首页或 Swagger 控制台 |
| 401 或 403 | 核对个人令牌、文库 UUID、访问来源、成员角色及模型政策。获取签名目录只需根地址与可信公钥 |
| 409 或状态落后 | 分页期间可能有写入，从头查。恢复过数据库时核对事件和回执，勿直接重发 |
| 413、415 或 422 | POST 要有 Content-Length，至多 256 KiB，内容类型为 `application/json`。检查代理转发、请求字段、版本与分页参数 |
| 看到图已配置但仍查普通表 | 区分空库、投影落后和扩展异常。用真实关联请求检查后端，再核对扩展、权限、投影和服务日志 |
| 看不到模型政策或任务一直等待 | 确认是贡献者或专家，核对指定文库、执行账号、政策变量、授权版本和进程状态。已发送但结果不明时先查原记录 |
