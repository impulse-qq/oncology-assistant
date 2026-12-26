import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { errorText } from "@/lib/core/error";
import {
	type AnnotationRefRect,
	listPaperAnnotationSummaries,
	type PaperAnnotationSummary,
} from "@/lib/pdf/annotation-ref";
import { MAIN_PDF_KEY } from "@/lib/pdf/source-pdf";
import { notifyError } from "@/lib/platform/notify";

export type MarkLocation = string | AnnotationRefRect | null;
type Props = {
	paperPath: string;
	open: (page: number, location: MarkLocation) => void;
};

// Read only while expanded. Reader comments and image regions belong to
// the original paper folder, outside the workbench, exports and model input.
function MarkList({ paperPath, open }: Props) {
	const { t } = useTranslation("oncology");
	const [rows, setRows] = useState<PaperAnnotationSummary[]>();
	const [limit, setLimit] = useState(20);
	useEffect(() => {
		let active = true;
		void listPaperAnnotationSummaries(paperPath, MAIN_PDF_KEY)
			.then((items) => {
				if (active)
					setRows(
						items.filter((m) => Number.isSafeInteger(m.page) && m.page > 0),
					);
			})
			.catch((err) => {
				if (!active) return;
				notifyError(errorText(err));
				setRows([]);
			});
		return () => {
			active = false;
		};
	}, [paperPath]);
	if (!rows?.length)
		return <small role="status">{t(rows ? "noPdfMarks" : "loading")}</small>;
	return (
		<div className="mt-2 grid max-h-72 gap-3 overflow-y-auto pr-1">
			<small>{t("pdfMarksHint")}</small>
			{rows.slice(0, limit).map((mark) => (
				<div
					className="grid gap-1 border-l-2 pl-3"
					key={`${mark.kind}-${mark.id}`}
				>
					<div className="oa-line">
						<Button
							size="sm"
							variant="outline"
							onClick={() =>
								open(mark.page, mark.region ?? (mark.quote || null))
							}
						>
							PDF · {mark.page}
						</Button>
						<small>
							{t(mark.kind === "visual" ? "regionMark" : "textMark")}
						</small>
					</div>
					{mark.comment && (
						<p className="whitespace-pre-wrap select-text">{mark.comment}</p>
					)}
					{mark.quote && (
						<blockquote className="select-text text-muted-foreground">
							{mark.quote}
						</blockquote>
					)}
				</div>
			))}
			{rows.length > limit && (
				<Button
					variant="outline"
					size="sm"
					onClick={() => setLimit(limit + 20)}
				>
					+ {Math.min(20, rows.length - limit)}
				</Button>
			)}
		</div>
	);
}

export function ReaderMarks(props: Props) {
	const { t } = useTranslation("oncology");
	const [expanded, setExpanded] = useState(false);
	return (
		<details
			className="mt-2 text-sm"
			onToggle={(e) => setExpanded(e.currentTarget.open)}
		>
			<summary>{t("pdfMarks")}</summary>
			{expanded && <MarkList {...props} />}
		</details>
	);
}
