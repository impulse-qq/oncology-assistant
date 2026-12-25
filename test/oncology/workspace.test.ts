import { describe, expect, it } from "vitest";
import {
	notes,
	prompt,
	rank,
	readingPassages,
	segment,
	verify,
} from "@/lib/paper/oncology/evidence";
import {
	collect,
	type DiscoveryResult,
	digest,
	empty,
	matches,
	normalizeDoi,
	patchPaper,
	shift,
	sourceLink,
	type Topic,
	weekly,
	windowStart,
	workspaceSchema,
} from "@/lib/paper/oncology/workspace";

const t: Topic = { id: "topicA", query: "SYNTHETIC", days: 7, enabled: true };
const day = "2026-11-07";
const s = { ...empty(), topics: [t] };
const paper = {
	pmid: "1234",
	doi: "10.0000/EXAMPLE",
	title: "Synthetic record",
	date: null,
	journal: null,
	summary: "Example abstract text for testing only.",
};
const data: DiscoveryResult = {
	articles: [paper],
	total: 1,
	warnings: [],
	translated: "test",
};
const first = collect(s, t, "2026-11-01", day, data);

describe("local reading workspace", () => {
	it("uses a calendar-day window and catches up", () => {
		expect(shift("2024-03-01", -1)).toBe("2024-02-29");
		expect(windowStart(t, day)).toBe("2026-11-01");
		expect(windowStart({ ...t, last: "2026-10-15" }, day)).toBe("2026-10-15");
		expect(windowStart({ ...t, last: "2024-01-01" }, day)).toBe("2025-11-07");
	});
	it("keeps annotation, review date and original collection date across replays", () => {
		const queued = patchPaper(first, {
			...first.papers[0],
			stage: "queue",
			due: "2026-11-22",
			memo: "手工判断",
		});
		const second = collect(queued, t, day, "2026-11-09", data);
		expect(second.papers).toHaveLength(1);
		expect(second.papers[0]).toEqual(queued.papers[0]);
		expect(second.runs[0].added).toBe(0);
		expect(s.papers).toHaveLength(0);
	});
	it("marks incomplete results, retains per-topic membership and supports round-trip", () => {
		const dup = { ...t, id: "topicB" };
		const next = collect({ ...first, topics: [t, dup] }, dup, day, day, {
			...data,
			total: 125,
		});
		expect(next.papers[0].topics).toEqual(["topicA", "topicB"]);
		expect(digest(next, day, true)).toContain("未完整取回");
		expect(
			workspaceSchema.parse(JSON.parse(JSON.stringify(next))),
		).toMatchObject({ topics: next.topics });
		expect(weekly(next, shift(day, 6))).toHaveLength(1);
		expect(weekly(next, shift(day, 7))).toHaveLength(0);
	});
	it("separates contradictory identifiers and never merges on title alone", () => {
		expect(normalizeDoi("https://doi.org/10.0000/X")).toBe("10.0000/x");
		expect(matches({ doi: "DOI:10.0000/example" }, paper)).toBe(true);
		expect(matches({ doi: paper.doi, pmid: "4567" }, paper)).toBe(false);
		expect(matches({}, {})).toBe(false);
		expect(() =>
			collect(first, t, day, day, {
				...data,
				articles: [{ ...paper, doi: "10.0000/conflict" }],
			}),
		).toThrow();
		const second = collect(first, t, day, day, {
			...data,
			articles: [{ ...paper, pmid: "4567", doi: null }],
		});
		expect(second.papers).toHaveLength(2);
	});
	it("rejects malformed restores, duplicates, unsupported versions and embedded credentials", () => {
		for (const invalid of [
			{ ...first, version: 2 },
			{ ...first, key: "no" },
			{ ...first, papers: [...first.papers, ...first.papers] },
			{ ...first, topics: [{ ...t, last: "2026-02-29" }] },
		])
			expect(workspaceSchema.safeParse(invalid).success).toBe(false);
		expect(sourceLink(first.papers[0])).toBe(
			"https://pubmed.ncbi.nlm.nih.gov/1234/",
		);
	});
	it("does not invent an abstract when only metadata is available", () => {
		const state = collect(s, t, day, day, {
			...data,
			articles: [{ ...paper, summary: null }],
		});
		expect(digest(state, day, true)).toContain("未取得摘要");
		expect(segment("paper", null, "  ")).toEqual([]);
	});
});

describe("local evidence, synthetic examples", () => {
	const a = segment(
		first.papers[0].id,
		2,
		"Biomarker in an illustrative TRIAL-71 cohort.",
	);
	const b = segment(
		"paper2",
		null,
		"TRIAL-71 did not meet the illustrative criterion.",
	);
	it("uses cross-language query terms and one controlled trial hop", () => {
		expect(rank([...a, ...b], "生物标志物", false)).toHaveLength(1);
		const out = rank([...a, ...b], "生物标志物", true);
		expect(out[1]).toMatchObject({ counter: true, expanded: true, page: null });
		expect(rank([...a, ...b], "unrelated", true)).toEqual([]);
	});
	it("caps hits while retaining relevant counterevidence", () => {
		const rows = Array.from({ length: 13 }, (_, i) => ({
			...a[0],
			page: i + 1,
		}));
		const hits = rank([...rows, ...b], "biomarker");
		expect(hits).toHaveLength(10);
		expect(hits.at(-1)?.counter).toBe(true);
	});
	it("splits long text without losing the end", () => {
		const rows = segment(
			"a",
			3,
			"This is synthetic. ".repeat(300) + "last phrase.",
		);
		expect(rows.length).toBeGreaterThan(4);
		expect(rows.at(-1)?.text).toContain("last phrase.");
		expect(rows.every((r) => r.text.length <= 850 && r.page === 3)).toBe(true);
	});
	it("excludes unselected papers, memos, and review state from the AI message", () => {
		const p = { ...first.papers[0], memo: "private text" };
		const hits = readingPassages([...a, ...b], [p], "clinical", "");
		const request = prompt([p], hits, "clinical", "", true);
		expect(request).not.toContain("private text");
		expect(request).not.toContain("did not meet");
		expect(request).toContain("PDF page 2");
	});
	it("rejects invented or misattributed quotes and unstructured responses", () => {
		const hits = rank([...a, ...b], "biomarker");
		const good = {
			claim: "test interpretation",
			source: "E1",
			quote: "Biomarker in an illustrative",
		};
		const result = verify(
			JSON.stringify({
				findings: [
					good,
					{ ...good, source: "E2" },
					{ ...good, quote: "made up quote" },
					{ ...good, source: "E999" },
				],
				gaps: [],
			}),
			hits,
		);
		expect(result.rejected).toBe(3);
		expect(notes(result, first.papers[0], true)).toContain("PDF p.2");
		expect(() => verify("unverified prose", hits)).toThrow();
	});
});
