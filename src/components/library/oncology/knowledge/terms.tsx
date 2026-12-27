import { BookOpenText, Plus } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import {
	builtins,
	currentChecks,
	edition,
	fold,
	type PersonalTerm,
	type Sense,
	sameTerm,
	termSchema,
	vocabulary,
} from "@/lib/paper/oncology/knowledge/lexicon";
import {
	addTerm,
	personalTerm,
	researchOf,
	revise,
	withdrawTerm,
} from "@/lib/paper/oncology/knowledge/state";
import type { Workspace } from "@/lib/paper/oncology/workspace";
import { senseName, useTerms } from "../dialogue/terminology";

export type WorkProps = {
	state: Workspace;
	busy: boolean;
	run: (change: (s: Workspace) => Workspace) => Promise<boolean>;
};

const blank = { short: "", zh: "", en: "" };

export function TermLibrary({ state, busy, run }: WorkProps) {
	const t = useTerms();
	const data = researchOf(state);
	const [draft, setDraft] = useState(blank);
	const [problem, setProblem] = useState("");
	const [filter, setFilter] = useState("");
	const [retire, setRetire] = useState<string>();
	const [limit, setLimit] = useState(25);
	const [count, setCount] = useState(10);
	const [history, setHistory] = useState(false);
	const checks = currentChecks(data.checks);
	function matches(s: Sense) {
		return fold([s.short, s.en, s.zh].join(" "))
			.toLowerCase()
			.includes(fold(filter.trim()).toLowerCase());
	}
	const rows: (Sense | PersonalTerm)[] = [
		...data.terms.slice().reverse(),
		...builtins,
	].filter(matches);
	const uses = data.checks
		.filter((r) =>
			r.sense
				? matches(r.sense)
				: r.anchor.short.includes(filter.toUpperCase()),
		)
		.reverse();

	async function create() {
		const labels = { ...draft, short: draft.short.trim().toUpperCase() };
		const valid = termSchema.safeParse({
			...labels,
			id: crypto.randomUUID(),
			created: new Date().toISOString(),
		});
		if (!valid.success) return setProblem(t("invalid"));
		const term = personalTerm(labels);
		if (vocabulary(data.terms).some((s) => sameTerm(s, term)))
			return setProblem(t("duplicate"));
		if (await run((s) => revise(s, (d) => addTerm(d, term)))) {
			setDraft(blank);
			setProblem("");
			setFilter("");
			setHistory(false);
		}
	}

	return (
		<div className="oa-stack">
			<section className="oa-card">
				<h3>
					<BookOpenText size={16} />
					{t("tab")} <small>{edition}</small>
				</h3>
				<p>{t("help")}</p>
				<div className="oa-term-new">
					{(["short", "en", "zh"] as const).map((key) => (
						<label key={key}>
							{t(key)}
							<input
								value={draft[key]}
								maxLength={key === "short" ? 8 : key === "en" ? 160 : 80}
								onChange={(e) => {
									setProblem("");
									setDraft({ ...draft, [key]: e.target.value });
								}}
							/>
						</label>
					))}
					<Button
						disabled={busy || !draft.en.trim() || !draft.short.trim()}
						size="sm"
						onClick={() => void create()}
					>
						<Plus />
						{t("add")}
					</Button>
				</div>
				{problem && <p role="alert">{problem}</p>}
			</section>
			<section className="oa-card">
				<div className="oa-line">
					<Button
						size="sm"
						variant={history ? "outline" : "default"}
						aria-pressed={!history}
						onClick={() => setHistory(false)}
					>
						{t("vocab")} · {rows.length}
					</Button>
					<Button
						size="sm"
						variant={history ? "default" : "outline"}
						aria-pressed={history}
						onClick={() => setHistory(true)}
					>
						{t("history")} · {uses.length}
					</Button>
					<input
						type="search"
						className="flex-1"
						value={filter}
						onChange={(e) => {
							setFilter(e.target.value);
							setLimit(25);
							setCount(10);
						}}
						placeholder={t("filter")}
						aria-label={t("filter")}
					/>
				</div>
				{history ? (
					<div className="oa-stack">
						<p>{t("historyHint")}</p>
						{uses.slice(0, count).map(({ id, anchor: a, sense, at }) => (
							<article className="oa-term" key={id}>
								<div className="oa-line">
									<b>{a.short}</b> {sense ? senseName(sense) : t("cleared")}{" "}
									<time dateTime={at}>{new Date(at).toLocaleString()}</time>
								</div>
								<p>
									{a.ref.title} ·{" "}
									{a.page ? t("page", { page: a.page }) : t("abstract")} ·{" "}
									{t("offset", { n: a.start })}
								</p>
								<div>
									…{a.before}
									<mark>{a.short}</mark>
									{a.after}…
								</div>
							</article>
						))}
						{uses.length > count && (
							<Button
								size="sm"
								variant="outline"
								onClick={() => setCount(count + 10)}
							>
								{t("more")}
							</Button>
						)}
					</div>
				) : (
					<div>
						{rows.slice(0, limit).map((term) => {
							const local = "created" in term;
							const inactive = local && term.withdrawn;
							return (
								<article className="oa-term" key={term.id}>
									<div className="oa-term-row">
										<strong>{term.short}</strong>
										<div>
											{term.en}
											{term.zh && <p>{term.zh}</p>}
										</div>
										<small>
											{t(inactive ? "retired" : local ? "custom" : "builtin")}
										</small>
										{local && !inactive && (
											<Button
												size="sm"
												disabled={busy}
												variant="ghost"
												onClick={() => setRetire(term.id)}
											>
												{t("withdraw")}
											</Button>
										)}
									</div>
									{local && term.origin && (
										<details>
											<summary>
												{t("origin")} · {term.origin.ref.title}
											</summary>
											<p>
												…{term.origin.before}
												<mark>{term.short}</mark>
												{term.origin.after}…
											</p>
										</details>
									)}
									{term.id === retire && (
										<div className="oa-line">
											<p>
												{t("withdrawHint", {
													n: [...checks.values()].filter(
														(c) => c.sense?.id === term.id,
													).length,
												})}
											</p>
											<Button
												variant="outline"
												size="sm"
												onClick={() => setRetire(undefined)}
											>
												{t("cancel")}
											</Button>
											<Button
												disabled={busy}
												size="sm"
												variant="destructive"
												onClick={async () => {
													if (
														await run((s) =>
															revise(s, (d) => withdrawTerm(d, term.id)),
														)
													)
														setRetire(undefined);
												}}
											>
												{t("withdraw")}
											</Button>
										</div>
									)}
								</article>
							);
						})}
						{rows.length > limit && (
							<Button
								size="sm"
								variant="outline"
								onClick={() => setLimit(limit + 25)}
							>
								{t("more")}
							</Button>
						)}
					</div>
				)}
				{!(history ? uses : rows).length && <p>{t("none")}</p>}
			</section>
		</div>
	);
}
