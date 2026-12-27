import { useTranslation } from "react-i18next";
import { impacts } from "@/lib/paper/oncology/knowledge/tracking";
import type { Workspace } from "@/lib/paper/oncology/workspace";
export function useMonitor() {
	return useTranslation("oncology", { keyPrefix: "monitor" }).t;
}

export function Impact({ state, ids }: { state: Workspace; ids: string[] }) {
	const m = useMonitor();
	const rows = impacts(
		state.research?.tracking,
		state.notebook?.questions,
		ids,
	);
	if (!rows.length) return null;
	return (
		<details className="oa-impact">
			<summary>
				{m("affected", {
					n: rows.length,
					m: rows.reduce((n, r) => n + r.passages, 0),
				})}
			</summary>
			<p>{m("affectHint")}</p>
			<ul>
				{rows.map(({ question, passages }) => (
					<li key={question.id}>
						<b>{question.text}</b> · {passages}
						<p>{question.claim}</p>
					</li>
				))}
			</ul>
		</details>
	);
}
