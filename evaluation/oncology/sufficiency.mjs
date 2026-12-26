/** Developer-only, loopback check of the actual reading prompt and citation filter. */
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
	compactOmissions,
	missingNamedTerms,
	prompt,
	readingPassages,
	segment,
	verify,
} from "../../src/lib/paper/oncology/evidence.ts";
import {
	sharedTrials,
	trialNumbers,
} from "../../src/lib/paper/oncology/trials.ts";

const [action, root, name] = process.argv.slice(2);
const read = (p) => JSON.parse(readFileSync(p, "utf8"));
const save = (p, value) =>
	writeFileSync(p, JSON.stringify(value), { flag: "wx", mode: 0o600 });
if (!root || !["original", "guided", "focused", "answerable"].includes(name)) {
	throw new Error("Expected prepare|run, working directory, experiment name");
}
const directory = join(root, name);
const path = join(directory, "requests.json");
const cases = read(new URL("sufficiency.json", import.meta.url)).filter(
	(task) => Boolean(task.answerable) === (name === "answerable"),
);
const sha = (s) => createHash("sha256").update(s).digest("hex");

function prepare() {
	const docs = read(join(root, "input.json"));
	const backend = readFileSync(
		new URL(
			"../../crates/agentero-core/src/features/oncology/model.rs",
			import.meta.url,
		),
		"utf8",
	);
	const system = backend.match(
		/"role":\s*"system",\s*"content":\s*"([^"]+)"/,
	)?.[1];
	if (!system?.startsWith("Assist with scholarly"))
		throw new Error("Check system prompt");
	const requests = [];
	for (const task of cases) {
		const papers = task.papers.map((id) => docs[id]);
		const sources = papers.flatMap((p) =>
			task.material === "abstract"
				? segment(p.id, null, p.summary)
				: p.pages.flatMap((s) => segment(p.id, s.page, s.text)),
		);
		if (task.id === "B5") {
			const checks = new Map(
				papers.map((p) => [p.id, trialNumbers(p.pages, p.summary, true)]),
			);
			if (!sharedTrials(checks).has("NCT00639210"))
				throw new Error("Check registrations");
		}
		for (const language of ["zh", "en"]) {
			const question = task[language];
			if (missingNamedTerms(sources, question).length)
				throw new Error("Identifier missing");
			const candidates = readingPassages(sources, papers, "question", question);
			const omit = compactOmissions(candidates);
			const chosen = candidates.filter((s) => !omit.includes(s.id));
			if (papers.some((p) => !chosen.some((s) => s.paper === p.id))) {
				throw new Error(`Missing paper in ${task.id}-${language}`);
			}
			let content = prompt(
				papers,
				chosen,
				"question",
				question,
				language === "zh",
			);
			if (name === "original" || name === "guided") {
				// Replay the two historical controls with identical selected sources.
				const lines = content.split("\n");
				if (lines.length !== 8 || !lines[3].startsWith("Check the population,"))
					throw new Error("Unexpected reading prompt");
				const intro = `${lines[0].split(". ")[0]}. Answer the question and look for conflicting observations. Distinguish interpretation from reported evidence.`;
				const guidance = [
					"Separate planned outcomes and sample size assumptions from observed results. An association alone does not establish causality. A non-significant difference does not establish equivalence. A common registration is a reason to check participant overlap, not proof of identical or independent samples.",
					"Respect each source's location. Never reconstruct unseen figures or tables from an abstract. If the question asks for a conclusion or number that cannot be established, leave findings empty and name the missing evidence in gaps. Do not put factual claims or estimates in gaps.",
				];
				content = [
					intro,
					...lines.slice(1, 3),
					...(name === "guided" ? guidance : []),
					...lines.slice(5),
				].join("\n");
			}
			if (Array.from(content).length > 48000)
				throw new Error("Message too long");
			const body = JSON.stringify({
				model: "oa-eval",
				stream: false,
				messages: [
					{ role: "system", content: system },
					{ role: "user", content },
				],
			});
			const id = `${task.id}-${language}`;
			requests.push({ id, chosen, body });
			console.log(
				id,
				candidates.length,
				"→",
				chosen.map((s) => s.page ?? "abstract"),
				content.length,
			);
		}
	}
	mkdirSync(directory, { recursive: true, mode: 0o700 });
	save(path, requests);
}

async function answer({ id, chosen, body }) {
	const target = join(directory, `${id}.json`);
	const request = sha(body);
	if (existsSync(target)) {
		if (read(target).request !== request)
			throw new Error(`Different input for ${id}`);
		return;
	}
	const start = performance.now();
	let status = "ok";
	let content = "";
	let result;
	let usage;
	try {
		const response = await fetch("http://127.0.0.1:19651/v1/chat/completions", {
			method: "POST",
			body,
			redirect: "error",
			signal: AbortSignal.timeout(120000),
			headers: { "content-type": "application/json" },
		});
		if (!response.ok) throw new Error(`HTTP ${response.status}`);
		const data = await response.text();
		if (Buffer.byteLength(data) > 2 * 1024 * 1024)
			throw new Error("Oversized response");
		const payload = JSON.parse(data);
		usage = payload.usage;
		const choice = payload.choices[0];
		content = choice.message.content;
		if (choice.finish_reason === "length") status = "truncated";
		else {
			try {
				result = verify(content, chosen);
			} catch {
				status = "format";
			}
		}
	} catch (e) {
		if (e.name !== "TimeoutError") throw e;
		status = "timeout";
	}
	const elapsed = Math.round(performance.now() - start);
	save(target, {
		id,
		request,
		materials: sha(JSON.stringify(chosen)),
		status,
		content,
		result,
		usage,
		elapsed,
	});
	console.log(
		id,
		status,
		result?.accepted.length,
		result?.rejected,
		result?.gaps.length,
		elapsed,
	);
}

if (action === "prepare") prepare();
else if (action === "run") {
	for (const row of read(path)) await answer(row);
} else throw new Error("Expected prepare or run");
