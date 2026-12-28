# 部署 Oncology Assistant 研究工作台

**个人使用只需安装一个桌面包。** 在本地知识库中可以读 PDF、核对中英文术语、记录研究关系、审核本机规则提出的候选、跟踪疑问和导出核查单。无需安装 Python、PostgreSQL、图数据库、模型或 NVIDIA 服务。需要多人协作时再部署独立服务。

| 你要做的事 | 准备什么 | 从哪里开始 |
| --- | --- | --- |
| 阅读、提取关系、跟踪证据 | Windows 或 Linux x86-64 桌面包 | [选择安装包](#选择安装包) |
| 用公开试验编号补查文献 | 桌面包和[示例目录](services/knowledge/examples/public-trials.sample.json) | [离线验收](#离线验收) |
| 团队共享编号或分发签名目录 | 独立的 Python API 与 PostgreSQL | [团队部署](#团队部署) |
| 在服务器上查询图关系 | 在知识数据库中选装 Apache AGE | [启用图数据库](services/knowledge/README.md#启用图数据库) |
| 让模型提出候选 | 个人可直连模型。团队审核另配执行进程、授权和模型服务 | [区分服务地址和凭据](#区分服务地址和凭据) |
| 从源码构建安装包 | GitHub Actions 或本地开发环境 | [双平台打包](RELEASING.md) · [Linux 构建](LINUX-PREVIEW.md) |

## 选择安装包

- **公开下载**　打开 [v0.2.1 发布页](https://github.com/impulse-qq/oncology-assistant/releases/tag/v0.2.1)，下载一个适合本机的安装包和 [SHA256SUMS](https://github.com/impulse-qq/oncology-assistant/releases/download/v0.2.1/SHA256SUMS)，放进同一个新目录。无需登录 GitHub。这个版本包含知识库对话和研究档案。
- **试用构建**　登录 GitHub，打开维护者提供的 [Desktop release 运行记录](https://github.com/impulse-qq/oncology-assistant/actions/workflows/release.yml)。核对分支、提交号和运行结果。下载本平台的 `installers-windows-x64` 或 `installers-linux-x64`，再取同次的 `release-metadata`。先解压 ZIP，从中选择一个安装包和 `SHA256SUMS` 放入新目录。运行产物保留 7 天。[下载权限与步骤](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/download-workflow-artifacts)
- **版本识别**　在 **设置 → 关于** 核对桌面版本。先前的试用包也可能显示 0.2.1。公开发布会重新构建，即使提交相同，也请分别保留每次构建的安装包和校验清单。

| 环境 | 选一个文件 | 运行条件 |
| --- | --- | --- |
| Windows x64 | `*_x64-setup.exe` | 为当前用户安装，内含 WebView2 离线安装器。预览包未做 Windows 代码签名 |
| Debian 12 / Ubuntu 24.04 x86-64 | `*_amd64.deb` | 用系统软件安装器打开，补齐所需桌面库 |
| Arch / CachyOS x86-64 | `*-x86_64.pkg.tar.zst` | 用系统软件包管理器安装本地包 |
| Linux x86-64 便携使用 | `*-x86_64.AppImage` | glibc 2.36 或更新、GTK 3、WebKitGTK 4.1、libsecret 和字体。常规挂载需要 FUSE |

**先校验，再安装。** 校验清单应来自可信仓库的同一标签或同一次运行。摘要只能核对文件内容。来源不明、文件名找不到或校验失败时，停止安装。

Windows 在上述新目录打开 PowerShell，用以下两条命令对照同名文件的 SHA-256。字母大小写不影响结果。

```powershell
Get-FileHash -Algorithm SHA256 -Path .\*_x64-setup.exe
Select-String -Path .\SHA256SUMS -Pattern '_x64-setup\.exe$'
```

Linux 在只放所选安装包和清单的新目录运行以下命令。看到**所选文件名**并校验通过后再继续。

```sh
sha256sum --check --strict --ignore-missing SHA256SUMS
```

AppImage 先允许执行。系统无法挂载 FUSE 时，可在安装包所在目录试用临时解压模式。它仍使用当前用户的配置和工作台数据库，试用时请先退出其他版本并选择新建的练习库。

```sh
chmod u+x ./*.AppImage
./*.AppImage --appimage-extract-and-run
```

## 离线验收

1. 启动应用，选择简体中文，新建一个**空的本地知识库**。侧栏应有 **知识库对话** 和 **研究档案**。保持自动翻译、同步和模型服务关闭。
2. 在 **本地文献** 点 **添加演练 PDF**，将三页演练加入待读。在 **知识库对话** 搜 `READ-204`，点 **就这篇**。再次输入 `READ-204`，点 **本机继续 → PDF 第 2 页**。高亮段落中应有 `Five of six readers`。
3. 从阅读器侧栏回到工作台，点 **选用这段 → 留到下次**。疑问写「限时是否影响找回原段？」，下一步写「核对 Methods 的限时」。点 **设为今天** 记录疑问日期，勾选 **跟踪这条疑问的新资料与更正**，点 **确认保存**。
4. 关闭重开。在 **研究档案 → 研究关联** 找到已跟踪的疑问。点 **接着读** 可继续核查。回到 **研究档案 → 疑问追踪**，点 **重读本页相关 PDF**。核对提示是否变为「已请求重读本页相关 PDF」。若另测扫描件，先勾选 **检查 PDF 时允许使用已有 OCR**，再点重读并对照图像。
5. 在 **研究关联** 找到同一条疑问，点 **核查单**，勾选 **重读相关 PDF**，再点 **核对并预览**。上面选用的原句应能定位到第 2 页。点 **保存 Markdown**，打开文件核对疑问、页码和文本指纹。
6. 可选练习。另存[公开试验样例](services/knowledge/examples/public-trials.sample.json)的原始 JSON。在 **研究档案 → 公共目录 → 从文件导入目录** 核对 210 项试验、833 条登记引用和 658 条 PubMed 索引，再决定是否启用。该文件不随桌面安装包分发，也不含论文。演练目录只供查找线索。

演练通过即可开始个人研究。[阅读与核查手册](docs/oncology-research-desk.md)给出术语歧义、跨论文判断、建模、撤回与核查单的完整例子。能搜到中文、打开页面却只看到英文时，检查原 PDF 是否嵌入字体以及本机是否有可用的中文字体。

## 团队部署

**服务器管理员**按[独立知识服务部署与恢复](services/knowledge/DEPLOYMENT.md)准备 Linux 主机。先用 PostgreSQL 普通表完成授权和查询，再决定是否打开图查询和团队抽取。工作流只构建桌面安装包，管理员应从同一提交取服务源码。已检出该提交的仓库可在根目录执行以下命令。将源码包、仓库根目录的 `LICENSE`、提交号和文件摘要一起交给管理员。

```sh
commit=$(git rev-parse HEAD)
archive="oa-knowledge-$commit.tar.gz"
git archive --format=tar.gz --prefix=oa-knowledge/ --output="$archive" "$commit:services/knowledge"
sha256sum "$archive"
```

**团队成员**在 **研究档案 → 知识服务** 填管理员提供的地址。下载目录时核对发布公钥和范围。查询关系时另填团队文库 ID 和个人令牌，点 **核对共享状态**。这些连接内容仅在当前窗口与文库使用。换库、换地址或恢复后先核对待处理的共享和撤回。**清除连接** 会清空地址、公钥、文库 ID 和令牌，已启用的目录仍可在本机使用。要停止用它补查，请在 **研究档案 → 公共目录** 点 **停用目录**。

### 区分服务地址和凭据

| 入口 | 填写内容 | 发送范围 |
| --- | --- | --- |
| 知识服务 → 获取签名目录 | 根地址，如 `https://knowledge.example.org`，以及管理员独立提供的 SPKI Base64 公钥 | 下载公开目录并在本机匹配，不提交本机论文清单 |
| 知识服务 → 团队关系 | 同一根地址、文库 UUID、个人访问令牌 | 主动查询或共享公开标识、分析类型和必要的事件标识。共享关系不包含私人手记和原文 |
| 设置与备份 → 模型服务 | 兼容 Chat Completions 的地址，如 `https://models.example.org/v1`，以及模型名和所需密钥 | 按操作预览并确认后发送。先看本次是否包含问题、题名、片段或定义 |
| 建模与审核 → 服务端抽取 | 已授权的团队连接。模型密钥只放在服务器执行进程 | 需另行授权服务与模型读取本次片段和定义，同库专家可以审核 |

知识服务根地址**不加 `/v1`**。只有服务与应用同机时才用 `http://127.0.0.1:18765`。数据库密码和签名私钥不填入桌面。离线阅读无需任何密钥。模型输入可能被服务商保留并计费，请核对授权，不发送可识别患者的资料。

## 升级与恢复

1. 导出 **设置与备份 → 备份工作台** 的完整明文 JSON，受保护地保存。默认文件名只精确到日期，同一天多次备份请分目录或另存文件名。退出应用后另行复制整个知识库，保留隐藏的 `.agentero`、PDF、批注和笔记。两者缺一不可。
2. 同一设备、账号、原目录升级后先打开原库核对记录。换设备或路径时在副本验证恢复。**恢复会替换目标工作台**，请先备份目标库。恢复后订阅暂停，核对来源、页码和共享状态后按需恢复订阅。
3. 有研究档案时完整格式为 **v3**。兼容副本省略研究档案，v1 还省略疑问和笔记修改日期。旧版无法读取 v3。不要交替用新旧程序写同一文库。[如何选择备份格式](ONCOLOGY.md#备份迁移与恢复)
4. 团队服务另备份数据库、配置、授权和检查点。桌面恢复无法撤回共享或已发送的模型请求。按[服务端恢复步骤](services/knowledge/DEPLOYMENT.md#7-备份恢复演练与升级)核对事件、凭据、任务和投影后再开放写入。
