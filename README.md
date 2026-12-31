# Oncology Assistant · 论文学习与研究工作台

从个人读论文开始，查原文、写笔记、对比结果，再回到上一次的疑问。制药企业的研究需求推动了试验关联、证据复核和团队协作。肿瘤药物是首个业务案例。不同学科共用阅读器、文献库与证据审核流程。

**源码 v0.3.1 · 排队追问**　外部 Agent 回答时按 Enter 可以排队追问，切换 Agent 后原回答继续。见[编辑追问与核对引用](ONCOLOGY.md#在外部-agent-对话中追问和引用材料)。

**从 v0.3.0 起 · 论文领域**　在左侧 **研究工具 → 论文领域** 为当前知识库选择通用科研、制药研究、肿瘤学或人工智能－大语言模型。见[领域选择、迁移与演练](docs/paper-domains.md)。新工作台默认通用科研，未标注领域的旧工作台沿用肿瘤学。已发布安装包的入口以对应版本手册为准。

**[项目原则与路线图](docs/ROADMAP.md)**　以领域本体为基础，以原始文献为依据，以知识图谱组织关联，以证据体系保障可信度，构建面向 AI Agent 的企业级知识基础设施。

**从 v0.2.9 起 · 对照论文继续追问**　用已有 Agent 精读或提问时，核对预览后点 **确认发送并分析**。对话会在右侧的 **阅读助手** 旁新开一个标签页，论文保留在原来的位置。切回预览后，点 **回到 Agent 继续追问** 可返回仍打开的对话，不会重复发送材料。

**[桌面安装与团队部署](DEPLOYMENT.md)** · [v0.2.6 发布说明](https://github.com/impulse-qq/oncology-assistant/releases/tag/v0.2.6) · [独立知识服务](services/knowledge/DEPLOYMENT.md) · [实测与局限](docs/oncology-dialogue-evaluation.md)

个人使用只需下载对应系统的一个安装包，无需登录 GitHub 或部署服务器。请先[核对文件](DEPLOYMENT.md#选择安装包)。

**升级前**，用 **备份工作台** 导出完整 JSON，退出应用后复制整个知识库，包括隐藏的 `.agentero` 目录。使用 v0.2.2 及以上版本时，重新打开应用，进入 **设置 → 关于**，点 **检查更新 → 安装并重启**。

## [下载 Windows 64 位安装包（v0.2.6 · .exe · 408.2 MiB）](https://github.com/impulse-qq/oncology-assistant/releases/download/v0.2.6/Oncology-Assistant_0.2.6_x64-setup.exe)

点击上方链接，双击下载的 `.exe`，选择简体中文或英文，在开始菜单打开 **Oncology Assistant**。安装包内含 WebView2 离线安装程序，无需命令行或另装 Agent。此预览版尚无 Windows 代码签名，系统可能提示未知发布者。

[Windows 64 位标准版（123.0 MiB）](https://github.com/impulse-qq/oncology-assistant/releases/download/v0.2.6/Oncology-Assistant_0.2.6_x64-standard-setup.exe) 与上方离线版任选一个。缺少 WebView2 时，标准版需联网安装。

**Linux 64 位（v0.2.6）**　[Ubuntu / Debian (.deb)](https://github.com/impulse-qq/oncology-assistant/releases/download/v0.2.6/Oncology-Assistant_0.2.6_amd64.deb) · [AppImage](https://github.com/impulse-qq/oncology-assistant/releases/download/v0.2.6/Oncology-Assistant-0.2.6-x86_64.AppImage) · [Arch / CachyOS](https://github.com/impulse-qq/oncology-assistant/releases/download/v0.2.6/oncology-assistant-bin-0.2.6-1-x86_64.pkg.tar.zst)

[最新版本](https://github.com/impulse-qq/oncology-assistant/releases/latest) · [v0.2.6 校验清单](https://github.com/impulse-qq/oncology-assistant/releases/download/v0.2.6/SHA256SUMS) · [安装说明](ONCOLOGY.md) · [English](README.en.md)

基于 [Agentero](https://github.com/poco-ai/Agentero) 的独立桌面分支，面向文献学习和科研。打开本地知识库后即可在阅读器中操作。在论文库中按住 Ctrl 逐篇选择，或按住 Shift 连选。选中 2–4 篇后，右键点 **研究对比**。点表格里的页码，右侧 **阅读助手** 会显示原句。定位到 PDF 后，仍可就这组论文检索、精读或提问。

第一次可从左侧 **研究工具 → ··· → 本地文献** 添加演练 PDF。在论文库右键这篇论文，选 **证据检索**，输入 `READ-204`，保存高亮句，再从摘录回到第 2 页。整个过程可离线完成，无需密钥。

要试读大模型论文，切到 **人工智能－大语言模型**，在 **前沿追踪** 点 **添加两篇大模型演练 PDF**。在论文库选中这两篇虚构论文，右键点 **研究对比**。从原句查清两次 MMLU 评测的提示条件，再判断分数能否直接比较。

![两份虚构的阅读演练资料并排对比，右侧阅读助手显示第二篇第 2 页的原句。](.github/readme/oncology-reader-comparison.png)

[查看多选右键菜单](.github/readme/oncology-reader-menu.png) · [查看定位到 PDF 原文的效果](.github/readme/oncology-reader-source.png) · [v0.2.5 工作台演练截图](.github/readme/oncology-practice.png)

**[安装与首次使用](ONCOLOGY.md)** · [测试记录与发布范围](PREVIEW.md) · [检索评测](evaluation/oncology/README.md) · [双平台发布](RELEASING.md) · [开发与本地打包](LINUX-PREVIEW.md) · [上游许可](LICENSE)

## 在阅读器中做研究

在论文库、文件树或论文标签上右键操作。选 1–4 篇即可检索和精读，无需先加入待读。选择论文后也能用底部操作栏。左侧 **研究工具** 提供追踪、待读、复习、研究档案、本周简报和知识库对话。**···** 中还有本地文献、备份工作台和使用说明。

侧栏会固定这次操作的论文。切换标签时可主动改用当前论文或新的选择。**全库** 可查找本库其他资料。精读会先在本机预览材料，确认后才会发送给模型。**添加到 Agent** 只把论文附在输入框中，发送前请检查附件及所选 Agent 的权限。

| 功能 | 用途与结果 |
| --- | --- |
| 前沿追踪 | 检索或订阅 PubMed，核对每批取回情况，合并重复题录 |
| 待读 | 管理阅读清单，写笔记、安排复习，标为已读后移出清单 |
| 知识库对话 | 查手记和已存疑问，对照原文和后来入库的论文。可逐段核查，也可勾选原句、预览并确认后问 AI |
| 研究档案 | 从疑问继续阅读，核对词义与论文关系，审核候选，检查新资料、更正与撤回，导出核查单 |
| 本地文献 | 导入 PDF、查看本地题录，将已有文件与追踪记录关联 |
| 复习 | 查看今天到期和逾期的论文，完成后清除复习日并标为已读 |
| 研究对比 | 并排查看 2–4 篇的原文、摘要线索、笔记和摘录，核对共同提及的 NCT 注册号 |
| 证据检索 | 在所选论文中离线查找原句，保存证据并回到来源核对 |
| 精读本文 / 跨篇精读 | 本机预览材料，按需确认发送给模型，逐条核查并保存解读 |
| 本周简报 | 汇总最近七天首次收录的论文，导出含笔记和证据的 Markdown |
| 备份工作台 | 导出或恢复工作台数据。PDF 和阅读器批注需另备份整个知识库 |
| 使用说明 | 按任务跳转到对应菜单，用演练 PDF 练习检索和回查 |

**从 v0.2.7 起**，点右上角齿轮，进入 **设置 → 阅读助手**，可选择复用 Agent 或自定义 API。升级时沿用已保存的直连配置。没有可用模型时，点预览中的 **配置模型** 即可进入同一页面。详见[模型设置与发送范围](ONCOLOGY.md#模型设置与发送范围)。v0.2.6 安装包仍使用 **研究工具 → ··· → 设置与备份**。

需要团队共享时，单独部署 [PostgreSQL 和知识服务](services/knowledge/DEPLOYMENT.md)。[Apache AGE 图查询](services/knowledge/README.md#启用图数据库)和[团队抽取](services/knowledge/README.md#可选的受控抽取与专家审核)按需启用。升级前导出**完整工作台 JSON**，退出后复制整个知识库。研究档案使用 v3 备份，旧版无法读取。详见[备份与恢复](ONCOLOGY.md#备份迁移与恢复)。

详见[阅读器中的研究工具与业务逻辑](docs/oncology-workspace.md)，包括论文去重、复习规则、模型发送范围和离线演练。

## 项目来源与设计借鉴

Oncology Assistant 在 **Agentero** 的代码基础上开发。我们还对照了三个项目，分别研究如何追踪新论文、查找跨文献证据和核对回答中的引用。v0.1.5 使用内置检索，安装包未集成这三个项目的引擎。

| 项目 | 借鉴的做法 | 在应用中如何使用 |
| --- | --- | --- |
| [Agentero](https://github.com/poco-ai/Agentero) | 把论文库、PDF 阅读器、批注和笔记放在同一个本地知识库中 | 精读时保存带页码的摘录，复习时从摘录跳回原文 |
| [Local Deep Research](https://github.com/LearningCircuit/local-deep-research) | 按主题持续检索，定期汇总新论文 | 订阅 PubMed 检索式，去重后查看周报。保留原检索式和每批完整结果，方便核查遗漏 |
| [SAG-Wiki](https://github.com/Zleap-AI/SAG-Wiki)（SAG2） | 跨文件查找证据，按需扩大检索范围 | 在多篇论文中先查原词，再用相关词补查，切换两组结果寻找反例 |
| [PaperQA](https://github.com/Future-House/paper-qa) | 将文献问答中的引用与原文上下文对应起来 | 提问前预览选中的原文片段，核对回答时回到 PDF 对照上下文 |

评测方法还参考了 [SAG-Benchmark](https://github.com/Zleap-AI/SAG-Benchmark)。[检索评测记录](evaluation/oncology/README.md)说明了各方案的表现和局限。选型时也调研过 [BioMCP](https://github.com/genomoncology/biomcp)、[ScholarQA](https://github.com/allenai/ai2-scholarqa-lib) 和 [PubMed RAG](https://github.com/google/pubmed-rag)，当前版本未集成这三项工具。

## 升级与上游说明

升级前请导出工作台数据，关闭应用，备份整个知识库。下方折叠区域内的下载链接、账号和更新说明属于原版 Agentero。

<details>
<summary>展开原版 Agentero 说明</summary>

<p align="center">
  <img src=".github/readme/hero.webp" alt="Agentero · 为研究者与 AI Agent 打造的一站式科研工作台" width="100%" />
</p>

<p align="center">
  为研究者与 AI Agent 打造的一站式科研工作台。论文、笔记和稿件都保存在本地。
</p>

<p align="center">
  <a href="https://github.com/poco-ai/agentero/releases"><b>下载桌面版</b></a> ·
  <a href="https://agentero.app/">官网</a> ·
  <a href="https://docs.agentero.app/">使用文档</a> ·
  <a href="README.en.md">English</a>
</p>

<p align="center">
  <a href="https://github.com/poco-ai/agentero/releases"><img alt="Release" src="https://img.shields.io/github/v/release/poco-ai/agentero?include_prereleases&color=3867ce"></a>
  <a href="LICENSE"><img alt="MIT License" src="https://img.shields.io/github/license/poco-ai/agentero"></a>
  <a href="https://github.com/poco-ai/agentero/stargazers"><img alt="GitHub stars" src="https://img.shields.io/github/stars/poco-ai/agentero?style=flat&color=e3b341"></a>
</p>

## 从一个问题到一篇论文

比如，**同一张图切成 196 个图块，为什么 MAE 预训练时可以只把 49 个送进编码器？**

### 找到相关论文，和 Agent 对照阅读

从 arXiv 每日推荐 或引用图谱发现论文，也可以导入 Zotero 文献库。用 `@` 把 [ViT](https://arxiv.org/abs/2010.11929) 和 [MAE](https://arxiv.org/abs/2111.06377) 放进同一条消息，请 Agent 对照两篇论文的图 1，找出掩码标记在哪一步加入。

![左侧是文献库，中间是 MAE 原文，右侧是引用 ViT 和 MAE 的 Agent 提问草稿](.github/readme/workspace.webp)

### 划词翻译，给原文做批注

选中一段看译文，高亮关键句，把判断写在页边。这里，MAE 遮住了 75% 的图块，编码器只处理剩下的 49 个。

![MAE 第 2 页，左侧是选区译文，右侧是黄色高亮和页边批注](.github/readme/reading.webp)

<details>
<summary>查看 PDF 与 Markdown 笔记分屏</summary>

把图表和批注嵌进笔记，点击批注就能回到原文核对。

![论文原图与研究笔记并排显示](.github/readme/notes.webp)

</details>

### 把结果写进论文

从会议模板开始写 LaTeX，直接从文献库插入引用，边改源码边看编译后的 PDF。把审阅意见发给 Agent 讨论，连接 GitHub 后还可以比较和恢复稿件版本。

![LaTeX 源码与编译后的论文预览](.github/readme/writing.webp)

## 接入你的工具

- **Agent 与自动化**　通过 [ACP](https://docs.agentero.app/usage/agents/) 接入 Claude Code、Codex 或 OpenCode。用 Skills 复用研究方法，用 [MCP](https://docs.agentero.app/usage/advanced/mcp/) 连接外部客户端，用 [CLI](https://docs.agentero.app/usage/advanced/cli/) 批量处理文献。
- **本地文件与同步**　PDF、Markdown、LaTeX 文件可直接打开，文献元数据存放在 `.agentero/catalog.sqlite`。支持 BibTeX / BibLaTeX 导出，用当前账号、对象存储、WebDAV 或 Git 同步并单向发布镜像备份，也可以通过 SSH 打开远程知识库。

使用外部 Agent 或在线服务时，所选资料会交给相应服务处理，具体取决于你的配置。

## 快速开始

[下载 macOS、Windows 或 Linux 桌面版](https://github.com/poco-ai/agentero/releases) · [安装指南](https://docs.agentero.app/usage/getting-started/install/) · [导入第一篇论文](https://docs.agentero.app/usage/getting-started/first-paper/) · [参与贡献](CONTRIBUTING.md)

<details>
<summary>Homebrew 安装与其他集成</summary>

```bash
brew tap poco-ai/agentero
brew install --cask agentero  # macOS
brew install agentero         # 可选的命令行工具
```

- **DeepSeek Harness (dsh) 插件**：在 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) 中也能直接使用 Agentero 的文献库、笔记与 PDF 阅读器。执行 `dsh plugin --profile web add @poco-ai/agentero-dsh` 安装，详见 [agentero-dsh-plugin](https://github.com/poco-ai/agentero-dsh-plugin)。

</details>

<details>
<summary>Linux 白屏或界面卡顿</summary>

如果你的界面一片空白，或者滚动、输入明显卡顿，可能是 WebKitGTK 的渲染降级。请先检查环境里有没有下面这两个变量：

```bash
grep -rn "WEBKIT_\|GDK_BACKEND" ~/.zshrc ~/.bashrc ~/.profile /etc/environment 2>/dev/null
grep -rn "WEBKIT_" ~/.local/share/applications/ 2>/dev/null
```

如果有，把 `WEBKIT_DISABLE_DMABUF_RENDERER=1` 换成下面的设置即可（它保留硬件加速，只绕开出问题的缓冲区通道）：

```bash
export WEBKIT_DMABUF_RENDERER_FORCE_SHM=1
```

从桌面图标启动时，`.zshrc` 不会生效，需要同步修改启动器：

```ini
Exec=env WEBKIT_DMABUF_RENDERER_FORCE_SHM=1 /usr/bin/agentero %U
```

> 这两个变量在 WebKitGTK 2.52+ 上会让硬件合成和线程化滚动一起失效，导致整个窗口退回 CPU 重绘，CPU 占用会持续偏高。

</details>

## 致谢与社区

* 感谢 [LinuxDo](https://linux.do/) 与 [ModelScope 魔搭社区](https://modelscope.cn/) 成员在项目早期测试阶段提供的建议与反馈。
* 感谢 [AtomGit](https://gitcode.com/poco-ai/Agentero) 提供的国内镜像支持。

<details>
<summary>加入微信用户群</summary>

<p align="center">
  <img src="docs/public/assets/community-qr.png" alt="Agentero 用户群二维码" width="240" />
  <br/>
  <sub>扫码加入微信群：使用心得、问题反馈与版本预告。二维码 7 天内有效，过期请在 <a href="https://github.com/poco-ai/Agentero/issues">Issue</a> 留言。</sub>
</p>
</details>

如果 Agentero 对你的日常学术研究有所帮助，欢迎在 GitHub 上为本项目点亮一个 **⭐ Star**。

感谢所有贡献者！

![contributors img Made with contrib.rocks](https://contrib.rocks/image?repo=poco-ai/Agentero)

<details>
<summary>Star History</summary>

[![Star History Chart](https://api.star-history.com/chart?repos=poco-ai/agentero&type=date&legend=top-left&sealed_token=dKsoXrNYkG3u-nEL3OLp0_aTrlN-GjDpvVEVJvC3xjH13q3viEwwkkB5m6LYT3iKu6LZXtZpQAXalvBwaFQdYgVTjTA1Dzp6NGe_BUQXA1cMt57wNdrYvA)](https://www.star-history.com/?type=date&repos=poco-ai%2Fagentero)

</details>

## 开源许可证

本项目基于 [MIT License](LICENSE) 协议开源。

</details>
