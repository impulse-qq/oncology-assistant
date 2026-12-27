/** Diagnostic for Chinese personal clues only. Evaluate routing to candidates, never clinical content. */
import { writeFileSync } from "node:fs";
import { shelf } from "./shelf.mjs";

const [input, output] = process.argv.slice(2);
if (!input || !output) throw new Error("Expected directory and output");
const { cases, papers } = shelf(input);

const negatives = [
	"我上次为什么怀疑那篇文章？",
	"还记得我第一次讨论的时候是怎么想的吗？",
	"我在笔记里写了啥来着？",
	"关于上次读的那个，我有哪些判断？",
	"我之前的疑问是什么？",
	"能不能接着查下去？",
	"我那次画了个小鲸鱼，提醒自己什么？",
	"批注里提到的蓝色雨伞在哪一篇？",
	"贴着小提琴的那一页还在吗？",
	"我当时写在冰淇淋贴纸上的提醒是什么？",
	"笔记里的黑色望远镜说了什么？",
	"画着巨型蒲公英的那篇文章呢？",
];

const segmenter = new Intl.Segmenter("zh", { granularity: "word" });
function cues(text, method) {
	const runs = text.match(/[\p{Script=Han}]{2,}/gu) ?? [];
	if (method === "runs") return runs;
	if (method === "words")
		return [...segmenter.segment(text)]
			.map((part) => part.segment)
			.filter((s) => s.length >= 2);
	const pairs = runs.flatMap((run) =>
		Array.from({ length: run.length - 1 }, (_, i) => run.slice(i, i + 2)),
	);
	if (method === "pairs") return pairs;
	if (method === "content") {
		// Conversational pronouns and particles create frequent accidental matches.
		return pairs.filter(
			(pair) =>
				!/[我你他它她这那了的过着吗把给和是在有能没请与要啥么哪呢也就里上]/.test(
					pair,
				) &&
				!/^(?:疑问|讨论|之前|想起|笔记|手记|提醒|原文|文章|论文|答案|作者|自己|为什么|当时|记得|还有|关于|提到|事情|问过|以前|后来|回头)$/.test(
					pair,
				),
		);
	}
	return [...new Set([...pairs, ...cues(text, "words")])];
}

const observations = [];
const methods = ["runs", "words", "pairs", "both", "content"];
const thresholds = [1, 0.2, 0.05];
for (const method of methods) {
	for (const maxFraction of thresholds) {
		function search(question) {
			const scores = new Map();
			for (const cue of new Set(cues(question, method))) {
				const hits = papers.filter(
					(p) => p.memo.includes(cue) || p.next.includes(cue),
				);
				if (hits.length / papers.length > maxFraction) continue;
				const weight = Math.log(1 + papers.length / hits.length);
				for (const p of hits) {
					const score = scores.get(p.id) ?? 0;
					scores.set(p.id, score + weight);
				}
			}
			return [...scores.keys()].sort((a, b) => scores.get(b) - scores.get(a));
		}
		const ranks = cases.map((item) => {
			const found = search(item.personal);
			const rank = found.indexOf(item.target.split(":")[0]);
			return rank === -1 ? null : rank + 1;
		});
		const extra = negatives.map((negative) => search(negative).length);
		observations.push({ method, maxFraction, ranks, extra });
		console.log(
			method,
			maxFraction,
			...[1, 5].map((n) => ranks.filter((r) => r && r <= n).length),
			extra.filter(Boolean).length,
		);
	}
}
writeFileSync(output, `${JSON.stringify(observations, null, 2)}\n`);
