import { FileDown } from "lucide-react";
import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { exportText } from "@/lib/paper/oncology/api";
import { ontology } from "@/lib/paper/oncology/knowledge/modeling/ontology";
import { researchOf } from "@/lib/paper/oncology/knowledge/state";
import { access, type Panel, useModel } from "./shared";

export function OntologyExport({ panel }: { panel: Panel }) {
	const t = useModel();
	const { desk, ocr, perform } = panel;
	const { state, shelf } = desk;
	const owner = useMemo(() => ({ state, shelf, ocr }), [state, shelf, ocr]);
	const [preview, view] = useState<{
		owner: typeof owner;
		model: Awaited<ReturnType<typeof ontology>>;
		status?: "changed" | "saved";
	}>();
	const result = preview?.owner === owner ? preview : undefined;
	async function prepare(signal: AbortSignal, save: boolean) {
		if (!desk.current()) return;
		const model = await ontology(access(desk, ocr, signal), researchOf(state));
		if (signal.aborted || !desk.current()) return;
		if (!save || result?.model.text !== model.text) {
			view({ owner, model, status: save ? "changed" : undefined });
			return;
		}
		const done = await exportText("reviewed-ontology", "ttl", model.text);
		if (!signal.aborted && desk.current())
			view({ owner, model, status: done ? "saved" : undefined });
	}
	return (
		<details className="oa-connection">
			<summary>{t("ontology.title")}</summary>
			<div className="oa-stack mt-2">
				<p>{t("ontology.scope")}</p>
				<div className="oa-line">
					<Button
						size="sm"
						variant="outline"
						onClick={() =>
							void perform(
								(signal) => prepare(signal, false),
								t("ontology.failed"),
							)
						}
					>
						{t("ontology.preview")}
					</Button>
					{result &&
						(result.model.definitions > 0 || result.model.facts > 0) && (
							<Button
								size="sm"
								onClick={() =>
									void perform(
										(signal) => prepare(signal, true),
										t("ontology.failed"),
									)
								}
							>
								<FileDown />
								{t("ontology.save")}
							</Button>
						)}
				</div>
				{result && (
					<>
						<p role="status">
							{result.status && t(`ontology.${result.status}`)}{" "}
							{t("ontology.count", {
								definitions: result.model.definitions,
								facts: result.model.facts,
								skipped: result.model.skipped,
							})}
						</p>
						{result.model.definitions || result.model.facts ? (
							<pre dir="ltr">{result.model.text}</pre>
						) : (
							<p>{t("ontology.empty")}</p>
						)}
					</>
				)}
			</div>
		</details>
	);
}
