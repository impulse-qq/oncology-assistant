import { useState } from "react";
import type { PaperRef } from "@/lib/paper/oncology/dialogue/notebook";
import {
	compare,
	reportPairs,
} from "@/lib/paper/oncology/knowledge/comparison";
import type { Relation } from "@/lib/paper/oncology/knowledge/relations";
import { useLinks } from "./common";
import { useMonitor } from "./impact";

function Column({
	side,
	rows,
	current,
	select,
}: {
	side: "first" | "second";
	rows: Relation[];
	current: Relation;
	select: (id: string) => void;
}) {
	const t = useMonitor(),
		l = useLinks();
	return (
		<th scope="col">
			{l(side)}
			{current.from.pmid && <small> · PMID {current.from.pmid}</small>}
			{rows.length === 1 && current.role ? (
				<div>{l(`roles.${current.role}`)}</div>
			) : (
				<select
					aria-label={l(side)}
					value={current.id}
					onChange={(e) => select(e.target.value)}
				>
					{rows.map((r, i) => (
						<option key={r.id} value={r.id}>
							{t("reportNumber", {
								role: r.role && l(`roles.${r.role}`),
								i: i + 1,
							})}
						</option>
					))}
				</select>
			)}
		</th>
	);
}

function Compare({
	study,
	first,
	second,
}: ReturnType<typeof reportPairs>[number]) {
	const t = useMonitor(),
		l = useLinks();
	const [left, pickFirst] = useState(""),
		[right, pickSecond] = useState("");
	const a = first.find((r) => r.id === left) ?? first[0],
		b = second.find((r) => r.id === right) ?? second[0];
	const values = compare(a, b);
	const counts = {
		n: values.filter((v) => v.status === "different").length,
		m: values.filter((v) => v.status === "partial").length,
	};
	return (
		<details className="oa-comparison">
			<summary>
				{t("compare")} · {study} · {t("mismatch", counts)}
			</summary>
			<p>{t("comparisonNote")}</p>
			<table aria-label={t("compare")}>
				<thead>
					<tr>
						<th scope="col">{t("conditions")}</th>
						<Column side="first" current={a} rows={first} select={pickFirst} />
						<Column
							side="second"
							current={b}
							rows={second}
							select={pickSecond}
						/>
					</tr>
				</thead>
				<tbody>
					{values.map((row) => (
						<tr key={row.key} data-result={row.status}>
							<th scope="row">
								{l(`analysisField.${row.key}`)}
								<small>{t(row.status)}</small>
							</th>
							<td>{row.a || t("missingValue")}</td>
							<td>{row.b || t("missingValue")}</td>
						</tr>
					))}
				</tbody>
			</table>
			{[a, b].map((r) => (
				<details key={r.id}>
					<summary>{r.from.title}</summary>
					<p>{r.reason}</p>
					{r.evidence.map((s) => (
						<blockquote key={JSON.stringify(s)}>
							{s.page && `PDF · ${s.page} · `}
							{s.quote}
						</blockquote>
					))}
				</details>
			))}
		</details>
	);
}

export function Comparisons({
	links,
	subject,
	related,
}: {
	links: Relation[];
	subject: PaperRef;
	related: PaperRef;
}) {
	const groups = reportPairs(links, subject, related);
	return (
		<>
			{groups.map((g) => (
				<Compare key={g.study} {...g} />
			))}
		</>
	);
}
