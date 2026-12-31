# Oncology Assistant

The workbench started as a personal tool for studying papers. Pharmaceutical research teams brought a need for traceable evidence across reports. Oncology was the first example. Literature search, notes, source verification and review are shared across disciplines.

**Source version 0.3.1**　Press Enter to queue a follow-up while an external Agent replies. You can edit pending messages or switch to another Agent while the original reply continues. Queued messages are cleared when you quit the app.

**Paper domains since 0.3.0**　Choose **Research → Paper domain** for the current vault. General research, pharmaceutical research, oncology and AI – large language models share the same reader. New vaults start in General research. Previously saved workspaces without a domain keep Oncology. To try the AI module offline, select **AI – large language models → Switch domain**, then go to **Discovery → Add both practice PDFs**. Compare the two fictional papers and check their prompts before interpreting their accuracy scores. See the [domain guide (Chinese)](docs/paper-domains.md) for examples and upgrade behavior.

**[Project principles and roadmap (Chinese)](docs/ROADMAP.md)**　Our goal is enterprise knowledge infrastructure for AI agents, grounded in a domain ontology and original publications. A knowledge graph connects claims, and an evidence trail makes them verifiable.

**The current source keeps the paper and Agent replies side by side.** Check the preview and choose **Send and analyze** to start a new chat in the right sidebar. If you switch back to the preview, choose **Continue in Agent** to return to the open chat without resending the excerpts.

[Installation and deployment (Chinese)](DEPLOYMENT.md) · [v0.2.6 release notes](https://github.com/impulse-qq/oncology-assistant/releases/tag/v0.2.6) · [Optional knowledge service (Chinese)](services/knowledge/DEPLOYMENT.md)

Choose one installer for your system. Public downloads require no GitHub account. Compare the file’s SHA-256 with the v0.2.6 checksums below before installing.

**Before upgrading**, choose **Back up workspace** to export the full JSON file. Close the app and copy the entire vault, including the hidden `.agentero` folder. On v0.2.2 or later, reopen the app and go to **Settings → About → Check for updates → Install and restart**.

## [Download for Windows x64 (v0.2.6 · .exe · 408.2 MiB)](https://github.com/impulse-qq/oncology-assistant/releases/download/v0.2.6/Oncology-Assistant_0.2.6_x64-setup.exe)

Double-click the installer, choose English or Simplified Chinese and open **Oncology Assistant** from the Start menu. The installer includes the offline WebView2 installer. This preview has no Windows code signature, so Windows may show an unknown publisher warning.

The smaller [Windows x64 standard installer (123.0 MiB)](https://github.com/impulse-qq/oncology-assistant/releases/download/v0.2.6/Oncology-Assistant_0.2.6_x64-standard-setup.exe) downloads WebView2 if needed. Choose either Windows installer.

**Linux x86-64 (v0.2.6)**　[Ubuntu / Debian (.deb)](https://github.com/impulse-qq/oncology-assistant/releases/download/v0.2.6/Oncology-Assistant_0.2.6_amd64.deb) · [AppImage](https://github.com/impulse-qq/oncology-assistant/releases/download/v0.2.6/Oncology-Assistant-0.2.6-x86_64.AppImage) · [Arch / CachyOS](https://github.com/impulse-qq/oncology-assistant/releases/download/v0.2.6/oncology-assistant-bin-0.2.6-1-x86_64.pkg.tar.zst)

[Latest release](https://github.com/impulse-qq/oncology-assistant/releases/latest) · [v0.2.6 checksums](https://github.com/impulse-qq/oncology-assistant/releases/download/v0.2.6/SHA256SUMS) · [简体中文](README.md)

A desktop fork of [Agentero](https://github.com/poco-ai/Agentero) for oncology literature study. Local vaults open in the reader. Right-click one to four papers in the library to search **Evidence** or read closely. Hold Ctrl to select individual papers or Shift to select a range. With two to four selected, right-click and choose **Comparison** to see them side by side. Click a page number to inspect the quote in the **Reading assistant** and open the PDF. The selected papers stay pinned as you switch tabs. **Add to Agent** attaches them to a draft for you to check before sending.

For a first run, choose a new vault and open **Research → ··· → Local papers → Add practice PDF**. Right-click the example in the library, choose **Evidence**, search for `READ-204`, save the matching sentence and open page 2 from the saved entry. Reading, local search, notes and reviews work offline.

The [selection menu](.github/readme/oncology-reader-menu.png), [comparison table](.github/readme/oncology-reader-comparison.png) and [highlighted PDF source](.github/readme/oncology-reader-source.png) show the current Chinese interface with two fictional reading exercises.

Starting with v0.2.7, open **Settings → Reading assistant** from the gear menu to use your Agent or choose a **Custom API**. The app keeps your saved API settings on upgrade. If no model is available, choose **Configure model** in the preview to open the same settings. Use **Research → ··· → Back up workspace** for backup and restore. The v0.2.6 installer groups the model settings and backup tools together.

## Try Library chat offline

1. In **Reading queue**, open **Reading notes** on the practice paper. Save a note such as `Blue clip — check how many readers found the paragraph`. Library chat works even if you deselect the paper.
2. In **Library chat**, search for `Blue clip` with **Find locally**. Click **Choose paper**, then enter `READ-204` and select **Continue locally**. Click **PDF p. 2** to check the passage about the five readers in each group. Click **Use excerpt** in the right sidebar.
3. Click **Save for next time** at the bottom or **Save for later** near the top. Enter a question such as `How many readers in each group found the paragraph?` and a **Next step** such as `Pencil — check the time limit`. Click **Confirm save**.
4. Start a **New chat**, search for `Pencil` and click **Resume** next to your saved question. Open **Review or ask AI**, scroll to **Selected text** and click **PDF p. 2**. Look for the one-minute limit above the highlighted passage.

![A search for Pencil matches the saved next step. Resume opens the question with its source. The reading note came from v0.1.5, so its edit date is unknown.](.github/readme/oncology-library-chat-en.png)

You can keep up to eight passages with a question. Asking AI is optional. Select up to four passages, review the destination, instructions, question, titles and excerpts, then **Confirm and send once**. Notes, saved questions and previous replies stay out of the request unless you copy their contents into your prompt. External Agents have separate permissions. [Read the evaluation and its limitations (Chinese)](docs/oncology-dialogue-evaluation.md).

## Follow a question in Research desk

With a passage selected in **Library chat**, save a question and choose **Track new material and corrections for this question**. Open **Research desk** to resume reading, check the original page and export an evidence review sheet. Recheck the PDF explicitly if you need to confirm that the source still matches. Model suggestions require review.

Personal research works offline. Teams can host a Python API and PostgreSQL separately. Apache AGE and the extraction worker are optional. In **Research desk → Knowledge service**, enter the service base URL without `/v1`. To check shared links, enter your team library ID and personal token, then click **Check sharing status**. Sending excerpts for team review requires separate approval.

## Upgrading from v0.1.5

Export the workspace JSON, close the app and copy the entire vault directory before upgrading. Keep your API key separate. On the same computer, open your original vault at the same path. Older notes remain searchable and may show **Edit date unknown**. If you move to a different path or device, restore the JSON in the destination vault. Restoring replaces the target workspace. With research records, **Back up workspace** creates a full v3 backup. Older clients cannot import v3. **Export v1/v2 copy** omits research records. A v1 copy also omits saved questions and note edit dates. Test on a separate copy first. Back up the team service independently.

[Chinese guide](ONCOLOGY.md) · [Release checks](PREVIEW.md) · [Evaluation](evaluation/oncology/README.md) · [Release workflow](RELEASING.md) · [Linux build notes](LINUX-PREVIEW.md)

Download links in the archived section below refer to the original application.

<details>
<summary>Original Agentero documentation</summary>

<p align="center">
  <img src=".github/readme/hero.webp" alt="Agentero — An all-in-one research workspace for humans and AI agents" width="100%" />
</p>

<p align="center">
  Read papers, compare evidence, and write with your favorite agent. Keep your research files on your own machine.
</p>

<p align="center">
  <a href="https://github.com/poco-ai/agentero/releases"><b>Download</b></a> ·
  <a href="https://agentero.app/">Website</a> ·
  <a href="https://docs.agentero.app/">Docs</a> ·
  <a href="README.md">中文</a>
</p>

<p align="center">
  <a href="https://github.com/poco-ai/agentero/releases"><img alt="Release" src="https://img.shields.io/github/v/release/poco-ai/agentero?include_prereleases&color=3867ce"></a>
  <a href="LICENSE"><img alt="MIT License" src="https://img.shields.io/github/license/poco-ai/agentero"></a>
  <a href="https://github.com/poco-ai/agentero/stargazers"><img alt="GitHub stars" src="https://img.shields.io/github/stars/poco-ai/agentero?style=flat&color=e3b341"></a>
</p>

## From a question to a paper

**For the same image, why might a ViT encoder see 196 patches while an MAE encoder sees only 49 during pretraining?**

### Find papers and compare them with your agent

Discover papers through daily arXiv recommendations and citation graphs, or import your Zotero library. Mention [ViT](https://arxiv.org/abs/2010.11929) and [MAE](https://arxiv.org/abs/2111.06377) with `@` in the same prompt. Ask your agent to compare Figure 1 in each paper and identify where mask tokens enter the model.

![The paper library, the MAE paper, and an agent prompt referencing ViT and MAE](.github/readme/workspace.webp)

### Read and annotate the original

Select a passage to translate it, highlight the evidence, and leave a comment in the margin. Here, MAE masks 75% of the patches and sends only the visible 49 to the encoder.

![A translated passage, a yellow highlight, and a margin note on page 2 of the MAE paper](.github/readme/reading.webp)

<details>
<summary>See the PDF alongside Markdown notes</summary>

Embed figures and annotations in your notes. Click an annotation to return to the original passage.

![A paper alongside notes comparing the two encoders](.github/readme/notes.webp)

</details>

### Write up the results

Start with a conference template, cite papers from your library, and preview the compiled PDF beside your LaTeX source. Discuss review comments with your agent and connect GitHub to compare or restore drafts.

![LaTeX source and compiled manuscript side by side](.github/readme/writing.webp)

## Bring your own tools

- **Agents and automation** — Connect Claude Code, Codex, or OpenCode via [ACP](https://docs.agentero.app/usage/agents/). Reuse workflows with Skills, connect external clients through [MCP](https://docs.agentero.app/usage/advanced/mcp/), and batch-process papers with the [CLI](https://docs.agentero.app/usage/advanced/cli/).
- **Local files and sync** — Open PDF, Markdown, and LaTeX files directly. Paper metadata lives in `.agentero/catalog.sqlite`. Export BibTeX or BibLaTeX, sync through your account, object storage, WebDAV or Git with one-way mirror backups, or open a remote vault over SSH.

External agents and online services process the materials you share according to your configuration.

## Get started

[Download for macOS, Windows, or Linux](https://github.com/poco-ai/agentero/releases) · [Installation](https://docs.agentero.app/usage/getting-started/install/) · [Your first paper](https://docs.agentero.app/usage/getting-started/first-paper/) · [Contribute](CONTRIBUTING.md)

<details>
<summary>Homebrew and other integrations</summary>

```bash
brew tap poco-ai/agentero
brew install --cask agentero  # macOS
brew install agentero         # optional CLI
```

- **DeepSeek Harness (dsh) plugin**: use the Agentero library, notes, and PDF reader directly inside [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness). Install with `dsh plugin --profile web add @poco-ai/agentero-dsh`; see [agentero-dsh-plugin](https://github.com/poco-ai/agentero-dsh-plugin).

</details>

<details>
<summary>Linux troubleshooting</summary>

If the window stays blank, or scrolling and typing feel laggy, WebKitGTK may be running without hardware acceleration. Check whether these variables are set:

```bash
grep -rn "WEBKIT_\|GDK_BACKEND" ~/.zshrc ~/.bashrc ~/.profile /etc/environment 2>/dev/null
grep -rn "WEBKIT_" ~/.local/share/applications/ 2>/dev/null
```

If so, replace `WEBKIT_DISABLE_DMABUF_RENDERER=1` with the following, which keeps hardware compositing and only bypasses the failing buffer path:

```bash
export WEBKIT_DMABUF_RENDERER_FORCE_SHM=1
```

When launching from a desktop icon, `.zshrc` has no effect; update the launcher as well:

```ini
Exec=env WEBKIT_DMABUF_RENDERER_FORCE_SHM=1 /usr/bin/agentero %U
```

> On WebKitGTK 2.52+ these variables disable hardware compositing and threaded scrolling together, forcing full-window CPU repaints and sustained high CPU usage.

</details>

## Acknowledgements & Community

* Thanks to the [LinuxDo](https://linux.do/) and [ModelScope](https://modelscope.cn/) communities for their suggestions and feedback during early testing.
* Thanks to [AtomGit](https://gitcode.com/poco-ai/Agentero) for hosting the domestic mirror.

<details>
<summary>Join the WeChat group</summary>

<p align="center">
  <img src="docs/public/assets/community-qr.png" alt="Agentero WeChat group QR code" width="240" />
  <br/>
  <sub>Scan to join the WeChat user group (Chinese-speaking) for tips, feedback, and release news. The QR code is valid for 7 days; if it has expired, leave a note in the <a href="https://github.com/poco-ai/Agentero/issues">Issues</a>.</sub>
</p>
</details>

If Agentero helps your daily research, please consider giving the project a **⭐ Star** on GitHub.

Thanks to all contributors!

![contributors img Made with contrib.rocks](https://contrib.rocks/image?repo=poco-ai/Agentero)

<details>
<summary>Star History</summary>

[![Star History Chart](https://api.star-history.com/chart?repos=poco-ai/agentero&type=date&legend=top-left&sealed_token=dKsoXrNYkG3u-nEL3OLp0_aTrlN-GjDpvVEVJvC3xjH13q3viEwwkkB5m6LYT3iKu6LZXtZpQAXalvBwaFQdYgVTjTA1Dzp6NGe_BUQXA1cMt57wNdrYvA)](https://www.star-history.com/?type=date&repos=poco-ai%2Fagentero)

</details>

## License

This project is licensed under the [MIT License](LICENSE).

</details>
