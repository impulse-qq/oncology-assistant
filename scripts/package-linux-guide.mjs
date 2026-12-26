/** Build the offline Chinese launch guide using the tested package screenshots. */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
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
const link = (from, to) => encodeURI(relative(dirname(from), to));
const reportLink = report ? link(output, report) : "说明与评测/检索评测.md";
const sample = join(dirname(report ?? output), "扫描演练.pdf");
const scan = readFileSync(join(repo, "src-tauri/practice/scanned-reading.pdf"));
if (sample === output || sample === report)
	throw new Error("Use a different path for the HTML document");
if (existsSync(sample)) {
	if (!readFileSync(sample).equals(scan))
		throw new Error("A different scan exercise is already present");
} else {
	writeFileSync(sample, scan, { flag: "wx" });
}
const read = (path) => readFileSync(join(repo, path), "utf8");
const png = (path) =>
	`data:image/png;base64,${readFileSync(path).toString("base64")}`;
const conf = JSON.parse(read("src-tauri/tauri.conf.json"));
const version = conf.version;
const icon = png(join(repo, "src-tauri/icons/128x128.png"));
const shot = (filename, label) =>
	`<figure id="${filename}"><figcaption id="caption-${filename}">${label}
<a class="zoom" href="#${filename}">放大截图</a>
<a class="shrink" href="#caption-${filename}">适合页面宽度</a></figcaption>
<div class="shot" role="region" aria-label="${label}" tabindex="0"><img src="${png(join(screens, `${filename}.png`))}" alt="${label}"></div></figure>`;
const guide = read("ONCOLOGY.md").split("\n## ").slice(1);
const sections = guide.map((part, index) => {
	const [heading, ...lines] = part.split("\n");
	const body = lines
		.join("\n")
		.replace(
			"](src-tauri/practice/scanned-reading.pdf)",
			`](${link(output, sample)})`,
		)
		.replace("[预览记录](PREVIEW.md)", "[版本与验证说明](#preview)");
	const subsections = body.split(/(?=^### )/m);
	const html = subsections
		.map((part) => {
			const rendered = marked.parse(part);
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
	return { heading, id: `guide-${index}`, html };
});
const notice = marked.parse(
	read("PREVIEW.md")
		.replace(/^# .*\n/, "")
		.replaceAll("](ONCOLOGY.md)", "](#guide-0)")
		.replaceAll("](evaluation/oncology/README.md)", `](${reportLink})`),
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
@media print{body{background:white}main{display:block}aside{display:none}header{padding:10px;background:white;color:#173243}header p,.id small{color:inherit}figure,tr{break-inside:avoid}h2,h3{break-after:avoid}}
</style></head>
<body id="start">
<header><div class="wrap">
<div class="id"><img src="${icon}" alt="">Oncology Assistant<small>Linux x86-64 · ${version} 预览版</small></div>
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
			"在文件夹中选择一种安装包，创建知识库，再用随附的三页演练 PDF 试一次检索和原文回查。装好系统依赖后，演练可以离线完成，无需配置模型。",
		items: [
			...sections,
			{ id: "preview", heading: "版本与验证说明", html: notice },
		],
		other: { href: reportLink, label: "查看检索评测" },
	}),
);
if (report) {
	const items = read("evaluation/oncology/README.md")
		.split("\n## ")
		.slice(1)
		.map((part, index) => {
			const [heading, ...lines] = part.split("\n");
			return {
				id: `report-${index}`,
				heading,
				html: marked.parse(lines.join("\n")),
			};
		});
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
