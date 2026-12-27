import { FileDown } from "lucide-react";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { exportText, readPages } from "@/lib/paper/oncology/api";
import type { Question } from "@/lib/paper/oncology/dialogue/notebook";
import {
	buildReport,
	type ReportOptions,
	reportMarkdown,
} from "@/lib/paper/oncology/knowledge/report";
import { researchOf } from "@/lib/paper/oncology/knowledge/state";
import type { ViewProps } from "./common";
import { useRequest } from "./request";

const defaults: ReportOptions = {
	pages: false,
	ocr: false,
	notes: false,
	history: false,
	quotes: false,
};

export function ReportPanel({ desk, q }: { desk: ViewProps; q: Question }) {
	const { t, i18n } = useTranslation("oncology");
	const { vault, state, shelf, busy } = desk;
	const [options, pick] = useState(defaults);
	const [saved, mark] = useState(false);
	const owner = useMemo(
		() => ({ options, vault, state, shelf, q, lang: i18n.resolvedLanguage }),
		[options, vault, state, shelf, q, i18n.resolvedLanguage],
	);
	const { loading, perform, cancel } = useRequest(owner);
	const [preview, show] = useState<{ owner: typeof owner; text: string }>();
	const text = preview?.owner === owner ? preview.text : undefined;
	async function prepare(signal: AbortSignal) {
		show(undefined);
		mark(false);
		if (!desk.current()) throw Error("Vault changed");
		const result = await buildReport(
			shelf,
			researchOf(state),
			q,
			options,
			(path, ocr) => readPages(vault, path, ocr),
			signal,
		);
		if (!signal.aborted && desk.current())
			show({ owner, text: reportMarkdown(result, t) });
	}
	async function download(signal: AbortSignal) {
		if (!text || !desk.current()) throw Error("Review changed");
		const done = await exportText("evidence-review", "md", text);
		if (!signal.aborted && desk.current()) mark(done);
	}
	return (
		<section className="oa-sheet oa-stack">
			<b>{t("sheet.title")}</b>
			<p>{t("sheet.privacy")}</p>
			<fieldset disabled={busy || loading} className="oa-line">
				{(["pages", "ocr", "quotes", "notes", "history"] as const).map(
					(key) => (
						<label className="oa-line" key={key}>
							<input
								type="checkbox"
								checked={options[key]}
								disabled={key === "ocr" && !options.pages}
								onChange={(e) => {
									const checked = e.target.checked;
									pick({
										...options,
										[key]: checked,
										...(key === "pages" && !checked ? { ocr: false } : {}),
									});
									show(undefined);
									mark(false);
								}}
							/>
							{t(`sheet.${key}`)}
						</label>
					),
				)}
			</fieldset>
			<div className="oa-line">
				<Button
					size="sm"
					disabled={busy}
					variant="outline"
					onClick={() =>
						loading ? cancel() : void perform(prepare, t("sheet.error"))
					}
				>
					{loading ? t("monitor.cancel") : t("sheet.preview")}
				</Button>
				{text && (
					<Button
						size="sm"
						disabled={busy || loading}
						onClick={() => void perform(download, t("sheet.error"))}
					>
						<FileDown size={14} />
						{t("sheet.save")}
					</Button>
				)}
				{text && saved && <small role="status">{t("sheet.saved")}</small>}
			</div>
			{text && (
				<textarea
					aria-label={t("sheet.title")}
					className="agentero-scroll"
					rows={16}
					readOnly
					value={text}
				/>
			)}
		</section>
	);
}
