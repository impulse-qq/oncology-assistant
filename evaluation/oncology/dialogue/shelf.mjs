/** Only deterministic research inputs. No Vault or model access. */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { loadCatalog, read } from "../catalog.mjs";

const hash = (input) => createHash("sha256").update(input).digest("hex");
const byKey = (key) => hash(`dialogue-20261227/${key}`);
const article = (key) => key.split(":")[0];

export function shelf(directory) {
	const cases = read(new URL("./transfer.json", import.meta.url));
	const expected = [];
	const catalog = [];
	for (const name of ["development", "holdout"]) {
		const input = loadCatalog(join(directory, `${name}.json`), name);
		catalog.push(...input.catalog);
		const seen = [...input.cases];
		if (name === "development")
			seen.push(...read(new URL("transfer.json", input.root)));
		const used = new Set(
			seen.flatMap((question) => question.targets.map(article)),
		);
		const papers = input.manifest
			.map((paper) => paper.id)
			.filter((id) => !used.has(id))
			.sort((a, b) => byKey(a).localeCompare(byKey(b)));
		expected.push(...papers.slice(0, 6));
	}
	const targets = new Set(catalog.map((passage) => passage.paper));
	if (
		cases.length !== 12 ||
		cases.some(
			(item, i) =>
				!targets.has(item.target) || article(item.target) !== expected[i],
		)
	)
		throw new Error("Unexpected transfer cases");
	const input = readFileSync(join(directory, "shelf.json"));
	if (
		hash(input) !==
		"8f5b2cb34615973585815c6d55a502dee8008a079eca76646999d8854c27c544"
	)
		throw new Error("Different titles or abstracts");
	const decoys = [
		"三点",
		"小树",
		"方格",
		"圆规",
		"皮筋",
		"印章",
		"黄叶",
		"台历",
		"纸船",
		"扇子",
		"铅笔",
		"横线",
		"手表",
		"海星",
		"石头",
	];
	const themes = [
		"综述",
		"问卷",
		"试验",
		"分组",
		"筛查",
		"模型",
		"测量",
		"病例",
	];
	const papers = JSON.parse(input).map((row, index) => {
		const personal = cases.find((item) => article(item.target) === row.id);
		const cue = decoys[index % decoys.length];
		const topic = themes[index % themes.length];
		return {
			...row,
			memo: personal?.memo ?? `我画的${cue}提醒我回头核对${topic}的描述。`,
			next: personal?.next ?? `找出贴有${cue}的${topic}那一页，与同学讨论。`,
		};
	});
	return { catalog, cases, papers };
}
