import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import type { Passage } from "@/lib/paper/oncology/evidence";
import type { Paper } from "@/lib/paper/oncology/workspace";

/** Show all selected papers, including those with no matching passage. */
export function PassagePicker({
	papers,
	passages,
	omitted,
	toggle,
}: {
	papers: Paper[];
	passages: Passage[];
	omitted: string[];
	toggle: (id: string) => void;
}) {
	const { t } = useTranslation("oncology");
	function options(items: Passage[]) {
		return (
			<div className="oa-line">
				{items.map((s) => (
					<Button
						key={s.id}
						variant={omitted.includes(s.id) ? "outline" : "default"}
						size="sm"
						aria-pressed={!omitted.includes(s.id)}
						title={s.text.slice(0, 180)}
						onClick={() => toggle(s.id)}
					>
						{s.id}
					</Button>
				))}
			</div>
		);
	}
	if (papers.length === 1) return options(passages);
	return papers.map((paper) => {
		const items = passages.filter((s) => s.paper === paper.id);
		const count = items.filter((s) => !omitted.includes(s.id)).length;
		return (
			<fieldset
				className="oa-paper-passages"
				data-partial={count === 0}
				key={paper.id}
			>
				<legend>
					<strong>
						{count
							? t("selectedPassages", { chosen: count, total: items.length })
							: t(items.length ? "paperDeselected" : "paperNoMatches")}
					</strong>{" "}
					{paper.title}
				</legend>
				{items.length > 0 && options(items)}
			</fieldset>
		);
	});
}
