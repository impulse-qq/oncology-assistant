/** Build the offline Chinese launch guide using the tested package screenshots. */
import { existsSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, posix, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { marked } from "marked";

const repo = fileURLToPath(new URL("../", import.meta.url));
if (![4, 5].includes(process.argv.length))
	throw new Error(
		"Usage: node scripts/package-linux-guide.mjs <screens> <guide.html> [<observations-parent>/report.html]",
	);
const screens = resolve(process.argv[2]);
const output = resolve(process.argv[3]);
const report = process.argv[4] ? resolve(process.argv[4]) : null;
if (output === report) throw new Error("Choose distinct output files");
const link = (from, to) =>
	encodeURI(relative(dirname(from), to).split(sep).join("/"));
const reportLink = report ? link(output, report) : "#dialogue";
const dialogueLink = report ? `${reportLink}#dialogue` : reportLink;
const dialogueShots = ["oncology-practice-recall", "oncology-dialogue"];
const exercises = new Map([
	["src-tauri/practice/reading-practice.pdf", "阅读演练.pdf"],
	["src-tauri/practice/scanned-reading.pdf", "扫描演练.pdf"],
	["src-tauri/practice/llm-orion.pdf", "Orion-7B.pdf"],
	["src-tauri/practice/llm-vega.pdf", "Vega-3B.pdf"],
	[
		"docs/public/assets/screenshots/llm-practice-comparison.png",
		"llm-practice-comparison.png",
	],
	["docs/public/assets/semantic-modeling.pdf", "semantic-modeling.pdf"],
	["docs/public/assets/semantic-modeling.ttl", "semantic-modeling.ttl"],
	...["menu", "comparison", "source"].map((name) => [
		`.github/readme/oncology-reader-${name}.png`,
		`oncology-reader-${name}.png`,
	]),
	[
		"services/knowledge/examples/public-trials.sample.json",
		"public-trials.sample.json",
	],
	["services/knowledge/examples/synthetic-unit.json", "synthetic-unit.json"],
]);
for (const [source, name] of exercises) {
	const sample = join(dirname(report ?? output), name);
	const original = readFileSync(join(repo, source));
	if (sample === output || sample === report)
		throw new Error("Use a different path for the HTML document");
	if (existsSync(sample)) {
		if (!readFileSync(sample).equals(original))
			throw new Error(`A different exercise is already present at ${sample}`);
	} else {
		writeFileSync(sample, original, { flag: "wx" });
	}
}
const read = (path) => readFileSync(join(repo, path), "utf8");
const png = (path) =>
	`data:image/png;base64,${readFileSync(path).toString("base64")}`;
const conf = JSON.parse(read("src-tauri/tauri.conf.json"));
const version = conf.version;
const icon = png(join(repo, "src-tauri/icons/128x128.png"));
function localPackages() {
	const options = [
		[
			"Windows 64 位标准版",
			".exe",
			`Oncology-Assistant_${version}_x64-standard-setup.exe`,
		],
		[
			"Windows 64 位离线版",
			".exe",
			`Oncology-Assistant_${version}_x64-setup.exe`,
		],
		["Ubuntu / Debian", ".deb", `Oncology-Assistant_${version}_amd64.deb`],
		[
			"Arch / CachyOS",
			".pkg.tar.zst",
			`oncology-assistant-bin-${version}-1-x86_64.pkg.tar.zst`,
		],
		[
			"Linux 便携版",
			".AppImage",
			`Oncology-Assistant-${version}-x86_64.AppImage`,
		],
	];
	const cards = options.flatMap(([label, type, name]) => {
		const path = join(dirname(output), name);
		const file = statSync(path, { throwIfNoEntry: false });
		if (!file?.isFile()) return [];
		const size = (file.size / 1048576).toFixed(1);
		return [
			`<a download href="${link(output, path)}" title="${name}"><strong>${label}</strong><span>${type} · ${size} MiB</span></a>`,
		];
	});
	if (!cards.length) return "";
	return `<div class="packages">${cards.join("")}</div><p class="hint">只需选一种。文件与本指南在同一目录，可用文件管理器打开，或点上方链接另存一份。</p>`;
}

function evidenceChart() {
	const counts = JSON.parse(
		read("evaluation/oncology/observations/review.json"),
	).desktop;
	const points = [
		["模型给出陈述", counts.raw],
		["在原片段找到引文", counts.located],
		["原句直接支持解读", counts.direct],
		["同时回应所问问题", counts.direct_responsive],
	];
	const bars = points.map(([label, value], i) => {
		if (
			!Number.isInteger(value) ||
			value < 0 ||
			(i === 0 ? value === 0 : value > points[i - 1][1])
		)
			throw new Error("Check citation counts");
		return `<div><span>${label}</span><span class="bar" aria-hidden="true"><span style="width:${(value / counts.raw) * 100}%"></span></span><b>${value} 条</b></div>`;
	});
	return `<figure class="evidence"><figcaption>工作台检索配合统一评测模型，逐条核对后还剩多少？</figcaption>
${bars.join("")}
<p class="hint">每行都满足上一行的条件。分母是同一批 ${counts.raw} 条陈述。定位由程序检查，支持与切题由 AI 初评。此图只统计四路对照中的工作台一组。</p></figure>`;
}

const shot = (filename, label, path = join(screens, `${filename}.png`)) =>
	`<figure id="${filename}"><figcaption id="caption-${filename}">${label}
<a class="zoom" href="#${filename}">放大截图</a>
<a class="shrink" href="#caption-${filename}">适合页面宽度</a></figcaption>
<div class="shot" role="region" aria-label="${label}" tabindex="0"><img src="${png(path)}" alt="${label}"></div></figure>`;
const studies = read("evaluation/oncology/README.md")
	.split("\n## ")
	.slice(1)
	.map((part, index) => {
		const [heading, ...lines] = part.split("\n");
		const id = heading === "知识库对话" ? "dialogue" : `report-${index}`;
		return { id, heading, body: lines.join("\n") };
	});
const dialogue = studies.find((section) => section.id === "dialogue");
if (!dialogue) throw new Error("Missing Library chat evaluation");
const guide = read("ONCOLOGY.md").split("\n## ").slice(1);
// Read only known documentation and examples. Other links point to the
// repository so an offline guide never copies files named in Markdown.
const supplements = new Map([
	["DEPLOYMENT.md", "deployment"],
	["docs/oncology-research-desk.md", "research-desk"],
	["docs/paper-domains.md", "paper-domains"],
	["services/knowledge/DEPLOYMENT.md", "service-deployment"],
	["services/knowledge/README.md", "service-reference"],
]);
const onlineReferences = new Set([
	"RELEASING.md",
	"LINUX-PREVIEW.md",
	"README.md",
	"docs/ROADMAP.md",
	"domains/README.md",
	"docs/oncology-workspace.md",
	"services/knowledge/knowledge/api.py",
	"services/knowledge/knowledge/admin.py",
	"services/knowledge/knowledge/links.py",
	"services/knowledge/knowledge/extractions.py",
]);
const slug = (name) =>
	name
		.toLowerCase()
		.replace(/[^\p{L}\p{N}\s_-]/gu, "")
		.replace(/\s/g, "-");
const manualTargets = new Map(
	guide.map((part, index) => [slug(part.split("\n")[0]), `guide-${index}`]),
);
function guideLink(from, href) {
	const [path, fragment] = href.split("#");
	const file = path ? posix.join(posix.dirname(from), path) : from;
	if (file === "ONCOLOGY.md") {
		const target = fragment ? manualTargets.get(fragment) : "guide-0";
		if (!target) throw new Error(`Unknown manual section: ${href}`);
		return `#${target}`;
	}
	const id = supplements.get(file);
	if (id) return fragment ? `#${id}-${fragment}` : `#${id}`;
	const example = exercises.get(file);
	if (example) return link(output, join(dirname(report ?? output), example));
	if (file === "evaluation/oncology/README.md") return reportLink;
	if (file === "docs/oncology-dialogue-evaluation.md") return dialogueLink;
	if (file === "PREVIEW.md") return "#preview";
	if (!onlineReferences.has(file) || !existsSync(join(repo, file)))
		throw new Error(`Unresolved guide link in ${from}: ${href}`);
	return `https://github.com/impulse-qq/oncology-assistant/blob/main/${file}${fragment ? `#${fragment}` : ""}`;
}
function renderManual(file, source) {
	return marked.parse(source, {
		walkTokens(token) {
			if (token.type === "link" && !token.href.startsWith("https://"))
				token.href = guideLink(file, token.href);
		},
	});
}
const sections = guide.map((part, index) => {
	const [heading, ...lines] = part.split("\n");
	const body = lines
		.join("\n")
		.replace(
			/^!\[([^\]"<>]+)\]\(docs\/public\/assets\/screenshots\/([\w-]+)\.png\)$/gm,
			(original, label, name) =>
				dialogueShots.includes(name)
					? shot(
							name,
							label,
							join(repo, "docs/public/assets/screenshots", `${name}.png`),
						)
					: original,
		);
	const subsections = body.split(/(?=^### )/m);
	const content = subsections
		.map((part) => {
			const rendered = renderManual("ONCOLOGY.md", part);
			if (heading === "安装与首次打开" && !part.startsWith("### ")) {
				return (
					rendered +
					shot(
						"first-welcome-zh",
						"在欢迎页上方切换到简体中文，再开始设置。完成后选一个空文件夹作为练习用知识库。",
					)
				);
			}
			if (part.startsWith("### 先用示例走一遍")) {
				return (
					rendered +
					shot("practice-search", "检索 READ-204。黄色标记是将要保存的原文。") +
					shot("practice-page", "从保存的摘录回到演练材料第 2 页。")
				);
			}
			if (part.startsWith("### 直接保存划词或提问")) {
				return (
					rendered +
					shot("practice-select", "选择一句话，点工具栏中的书本对勾图标。") +
					shot(
						"practice-excerpt",
						"点「本机查词」可切换单词。直接保存原句，或输入问题后先检查材料。",
					)
				);
			}
			if (part.startsWith("### 回看高亮与图表批注")) {
				return (
					rendered +
					shot(
						"practice-marks",
						"在这份演练副本中，第 1 页的文字高亮属于 PDF 批注，第 2 页的摘录属于工作台证据。两处都能点页码回查。",
					)
				);
			}
			if (part.startsWith("### 连接团队文库")) {
				return (
					rendered +
					shot(
						"oncology-team-library",
						"用 PMID 查询同一试验的其他论文。打开资料核对分析对象与人数。",
						join(
							repo,
							"docs/public/assets/screenshots/oncology-team-library.png",
						),
					)
				);
			}
			if (part.startsWith("### 中文问题没搜到怎么办")) {
				return (
					rendered +
					shot(
						"practice-related",
						"试搜「计时」，对照原问题与英文补查找到的段落。",
					)
				);
			}
			if (part.startsWith("### 扫描页怎么读")) {
				return (
					rendered +
					shot(
						"practice-ocr",
						"在一页的扫描演练中勾选「包括已识别的扫描页」，检索 READ-204。点 PDF 页码回到原图核对。",
					)
				);
			}
			if (part.startsWith("### 模型设置与发送范围")) {
				return (
					rendered +
					shot(
						"practice-preview",
						"示例只选了 E2。发送前展开预览，核对编号和原文。图中的模型和地址仅供本机测试，请勿照填。",
					)
				);
			}
			if (part.startsWith("### 逐篇检查有没有漏掉材料")) {
				return (
					rendered +
					shot(
						"practice-materials",
						"在「本地文献」选中两份演练，核对底部的两条题名，再点「医学精读」。",
					) +
					shot(
						"practice-coverage",
						"本例取消了扫描演练的 E4，只剩一篇。点 E4 或「全选」恢复，再核对入选篇数。",
					)
				);
			}
			if (part.startsWith("### 引文能找到")) {
				return (
					rendered +
					shot(
						"practice-findings",
						"模拟答复的第二条误读了人数。引文里每组六人只有五人找到原文，核对后仅勾选第一条。",
					)
				);
			}
			if (part.startsWith("### 用虚构材料试问一次")) {
				return (
					rendered +
					shot(
						"practice-replayed",
						"本机模型返回的示例，分步回放。展开上下文，核对高亮句中的人数及下一句的比较。",
					)
				);
			}
			return rendered;
		})
		.join("");
	const html = index === 0 ? localPackages() + content : content;
	return { heading, id: `guide-${index}`, html };
});
if (!report) {
	// Standalone guides do not ship the report's CSV files.
	sections.push({
		id: dialogue.id,
		heading: "知识库对话评测",
		html: marked.parse(
			dialogue.body.replace(
				/\[([^\]]+)\]\(dialogue\/records\/[^)]+\.csv\)/g,
				"$1",
			),
		),
	});
}
for (const [file, id] of supplements) {
	const [title, ...body] = read(file).split("\n");
	const html = renderManual(file, body.join("\n")).replace(
		/<h([23])>([^<]+)<\/h\1>/g,
		(_, depth, label) => {
			const tag = depth === "2" ? "h3" : "h4";
			return `<${tag} id="${id}-${slug(label)}">${label}</${tag}>`;
		},
	);
	sections.push({ id, heading: title.replace(/^# /, ""), html });
}
const notice = renderManual(
	"PREVIEW.md",
	read("PREVIEW.md").replace(/^# .*\n/, ""),
);
function page({ title, heading, intro, items, other }) {
	const contents = [];
	const sections = items.map((item) => {
		contents.push(`<a href="#${item.id}">${item.heading}</a>`);
		let index = 0;
		const html = item.html.replace(/<h3>([^<]+)<\/h3>/g, (tag, label) => {
			if (item.id === "preview") return tag;
			const id = `${item.id}-step-${++index}`;
			contents.push(`<a class="step" href="#${id}">${label}</a>`);
			return `<h3 id="${id}">${label}</h3>`;
		});
		return `<section id="${item.id}"><h2>${item.heading}</h2>${html}</section>`;
	});
	return `<!DOCTYPE html>
<html lang="zh-Hans"><head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<title>${title} · Oncology Assistant ${version}</title>
<link rel="icon" href="${icon}">
<style>
*{box-sizing:border-box}html{scroll-padding-top:25px}body{margin:0;color:#163042;background:#f6f8f7;font:16px/1.85 system-ui,"Noto Sans CJK SC",sans-serif}a{color:#066b64;text-underline-offset:.2em}
.wrap{max-width:1120px;width:92%;margin:0 auto}
header{background:#0b3340;color:#fff;padding:38px 0 46px;border-bottom:5px solid #1b8a79}
.id{display:flex;align-items:center;gap:16px;font-weight:600;letter-spacing:.3px}.id img{width:48px;height:48px}
.id small{color:#b6e3d9;letter-spacing:.05em;margin-left:auto;font-weight:400}
h1{font-size:clamp(26px,4vw,40px);line-height:1.3;margin:28px 0 10px;font-weight:650}
header p{margin:6px 0;max-width:49em;color:#e0eeef}
main{display:grid;grid-template-columns:210px minmax(0,1fr);gap:50px;padding:38px 0 50px}
aside{min-width:0}nav{position:sticky;top:30px}
@media(min-width:791px){nav{max-height:calc(100vh - 60px);overflow-y:auto;padding-right:8px}}
nav a.step{font-size:14px;padding:3px 4px 3px 14px;border:0;color:#416462}
nav a:focus-visible,.shot:focus-visible{outline:2px solid #017569;outline-offset:-2px}
h3:target{color:#006859;text-decoration:underline;text-underline-offset:5px}
nav a{display:block;text-decoration:none;padding:7px 4px;border-bottom:1px solid #dde6e3}nav a:hover,nav a:focus-visible{text-decoration:underline}
nav h2{font-size:15px;color:#456164;margin-top:0}article{min-width:0;overflow-wrap:anywhere}
section{margin-bottom:38px}h2,h3{line-height:1.5;font-weight:630}h2{font-size:24px}article>section:first-child h2{margin-top:0}
.packages{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(190px,100%),1fr));gap:12px}
@media screen and (min-width:450px) and (max-width:1150px){.packages:has(a:nth-child(4)){grid-template-columns:repeat(2,minmax(0,1fr))}}
.packages a,.evidence{padding:16px 20px;border:1px solid #cadeda;border-radius:10px;background:white}
.packages a{display:flex;flex-direction:column;text-decoration:none}.packages a:hover,.packages a:focus-visible{border-color:#007b6e;background:#eef9f6}
.packages a strong{text-decoration:underline;text-underline-offset:.25em}
.packages a span,.hint{font-size:14px;color:#456164}.hint{margin:9px 0 0}
.evidence figcaption{color:#163042;font-weight:650;font-size:17px;margin-bottom:13px}
.evidence>div{display:grid;grid-template-columns:9em 1fr 3.2em;gap:12px;align-items:center;line-height:1.5;margin:9px 0;font-size:15px}
.evidence b{text-align:right;font-variant-numeric:tabular-nums}.bar,.bar span{display:block;height:12px;border-radius:4px;background:#e7eeec}
.bar span{background:#19857b}.evidence>div:last-of-type .bar span{background:#0b4753}
@media(max-width:500px){.evidence>div{grid-template-columns:1fr auto;gap:4px}.bar{grid-row:2;grid-column:1/-1}}
ol,ul{padding-left:1.4em}li{margin:.65em 0}li::marker{color:#007b6e;font-weight:bold}
code{padding:.1em .3em;color:#06564e;background:#e3efec;border-radius:5px;font-size:.93em}strong{font-weight:650}
pre{overflow:auto;max-width:100%;padding:1em;background:#e3efec;border-radius:8px;line-height:1.5}
pre code{padding:0}nav a.related{font-weight:650;margin-top:10px}
table{border-collapse:collapse;display:block;max-width:100%;overflow:auto;font-size:15px;line-height:1.65}th,td{padding:13px 14px;border:1px solid #dce4e1;text-align:left;vertical-align:top;background:white}
th{background:#e5efeb}th:first-child,td:first-child{min-width:7em}
figure{margin:22px auto}figure img{display:block;width:100%;height:auto}
.shot{max-width:100%;overflow:auto;border:1px solid #c6d4d3;border-radius:8px}
figcaption{color:#4e6466;font-size:14px;margin-bottom:8px}figcaption a{margin-left:.8em}
figure .shrink,figure:target .zoom{display:none}
figure:target .shrink{display:inline}
@media screen{figure:target img{width:auto;min-width:100%}}
@media print{figcaption a{display:none!important}}
#preview{border-top:1px solid #ccc;margin-top:60px;font-size:15px}
details{padding:12px 16px;background:white;border:1px solid #d4e1df;border-radius:8px}summary{cursor:pointer;font-weight:600;color:#087065}
@media(max-width:790px){.wrap{width:90%}main{display:block;padding-top:18px}.id small{display:block;font-size:12px}nav{position:static;margin-bottom:30px}nav a{display:inline-block;margin-right:8px}nav h2{display:none}body{font-size:15px}}
@media screen and (max-width:600px){
header{padding:24px 0 20px}.id{display:grid;grid-template-columns:48px 1fr;gap:0 12px}
.id img{grid-row:1/3}.id small{grid-column:2;margin:0}h1{margin-top:20px}
nav{margin-bottom:20px}nav a.step{display:none}nav a.related{margin-top:0}
.packages{gap:8px}.packages a{padding:11px 14px}
th,td{min-width:6em;padding:10px}
#dialogue thead{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
#dialogue tbody,#dialogue tr,#dialogue td{display:block}
#dialogue tr{margin-bottom:14px}
#dialogue td:first-child{background:#e5efeb;font-weight:600}
#dialogue td+td{border-top:0}
#dialogue td:last-child{color:#425e63}
}
@media print{body{background:white}main{display:block}aside{display:none}header{padding:10px;background:white;color:#173243}header p,.id small{color:inherit}figure,tr{break-inside:avoid}h2,h3{break-after:avoid}}
</style></head>
<body id="start">
<header><div class="wrap">
<div class="id"><img src="${icon}" alt="">Oncology Assistant<small>x86-64 桌面版 · ${version} 预览版</small></div>
<h1>${heading}</h1>
<p>${intro}</p>
<p>仅供文献学习与科研。请核对原始论文，勿用于个体诊疗决策。</p>
</div></header>
<main class="wrap"><aside><nav aria-label="本页目录"><h2>本页目录</h2>
${contents.join("")}
<a class="related" href="${other.href}">${other.label} →</a>
<a href="#start">回到顶部 ↑</a>
</nav></aside><article>
${sections.join("")}
</article></main></body></html>`;
}

writeFileSync(
	output,
	page({
		title: "开始使用",
		heading: "从第一篇论文开始",
		intro:
			"打开本地知识库，用三页演练 PDF 试一次检索和原文回查。写下疑问，再开新对话继续。演练可以离线完成，无需配置模型。安装与团队部署手册可在本页阅读，查看外部资料和仓库源码需要联网。部分旧版示意图中的工作台以弹窗显示，0.2.1 打开本地知识库后直接进入工作台。",
		items: [
			...sections,
			{ id: "preview", heading: "版本与验证说明", html: notice },
		],
		other: {
			href: reportLink,
			label: report ? "查看检索评测" : "查看对话评测",
		},
	}),
);
if (report) {
	const items = studies.map(({ id, heading, body }, index) => ({
		id,
		heading,
		html: (index === 0 ? evidenceChart() : "") + marked.parse(body),
	}));
	writeFileSync(
		report,
		page({
			title: "检索评测",
			heading: "文献发现与库内检索评测",
			intro:
				"分别检查能否发现相关论文、找回对应段落，以及模型引用的原文能否支持解读。所有候选清单和标注仅用于工程验证，未通过独立临床研究者审定。",
			items,
			other: { href: link(report, output), label: "返回使用指南" },
		}),
	);
}
