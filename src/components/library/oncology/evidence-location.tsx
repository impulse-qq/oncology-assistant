import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import type { Evidence } from "@/lib/paper/oncology/workspace";
import type { PaperLibraryRow } from "@/lib/paper/types";

/** A stored page belongs to the file that supplied the excerpt. */
export function EvidenceLocation({
	entry,
	row,
	open,
}: {
	entry: Evidence;
	row: PaperLibraryRow | undefined;
	open: (page: number, quote: string) => void;
}) {
	const { t } = useTranslation("oncology");
	const { page, libraryId, quote } = entry;
	if (!page) return <span className="oa-badge">{t("abstract")}</span>;
	const available = row?.has_pdf && (!libraryId || row.id === libraryId);
	return (
		<>
			<Button
				size="sm"
				variant="outline"
				disabled={!available}
				onClick={() => open(page, quote)}
			>
				PDF · {page}
			</Button>
			{entry.ocr && <small title={t("ocrHint")}>OCR</small>}
			{!available && <small>{t("missingPdf")}</small>}
		</>
	);
}
