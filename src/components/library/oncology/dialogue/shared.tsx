import {
	createContext,
	type FormEvent,
	type KeyboardEvent,
	useContext,
} from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { useImeGuard } from "@/hooks/use-ime-guard";
import type { ReadingTarget } from "@/lib/paper/oncology/api";
import type { Dialogue } from "@/lib/paper/oncology/dialogue/controller";
import type { LibraryIntent } from "@/lib/paper/oncology/dialogue/library";
import type { PaperRef, Source } from "@/lib/paper/oncology/dialogue/notebook";
import { previewText } from "@/lib/paper/oncology/dialogue/recall";
import type { Session } from "@/lib/paper/oncology/dialogue/session";
import {
	type Article,
	abstractOf,
	catalogDay,
} from "@/lib/paper/oncology/dialogue/shelf";
import type { Service } from "@/lib/paper/oncology/knowledge/sharing";
import type { Workspace } from "@/lib/paper/oncology/workspace";
import type { PaperLibraryRow } from "@/lib/paper/types";
import type { MarkLocation } from "../reader-marks";

export type Props = {
	controller: Dialogue;
	vault: string;
	workspace: Workspace;
	library: PaperLibraryRow[];
	profile: ReadingTarget | null;
	service?: Service;
	modelSources?: (sources: Source[]) => void;
	modelTopic?: (topic: string) => void;
	query?: { intent: LibraryIntent; consume: () => void };
	resume?: { id: string; paper?: PaperRef; consume: () => void };
	today: string;
	zh: boolean;
	busy: boolean;
	settings: () => void;
	libraryTab: () => void;
	openNote: (relative: string) => void;
	open: (ref: PaperRef, page?: number, location?: MarkLocation) => void;
};
type Ui = Props & {
	session: Session;
	leave: (fn: () => void) => void;
	confirmRemove: () => void;
};
export const DialogueContext = createContext<Ui | null>(null);

export function useDialogue() {
	const ui = useContext(DialogueContext);
	if (!ui) throw Error("Missing library chat");
	return ui;
}

export function useLabels() {
	return useTranslation("oncology", { keyPrefix: "kb" }).t;
}

// Enter selects the IME candidate first. Some WebKit versions reset
// isComposing on that keydown and still report key code 229.
export function useSubmit(action: () => void) {
	const { isComposing, compositionProps, isBlockedByIme } = useImeGuard();
	return {
		...compositionProps,
		onKeyDown: (event: KeyboardEvent<HTMLFormElement>) => {
			if (event.key === "Enter" && isBlockedByIme(event))
				event.preventDefault();
		},
		onSubmit: (event: FormEvent<HTMLFormElement>) => {
			event.preventDefault();
			if (!isComposing) action();
		},
	};
}

export function More({
	limit,
	total,
	grow,
}: {
	limit: number;
	total: number;
	grow: () => void;
}) {
	const t = useLabels();
	return total > limit ? (
		<Button type="button" variant="outline" size="sm" onClick={grow}>
			{t("showMore", { n: total - limit })}
		</Button>
	) : null;
}

export function Identity({ article }: { article: Article }) {
	const t = useLabels();
	const { row, ref, paper } = article;
	const published = row?.date || row?.year || paper?.date;
	const added = row?.added_at && catalogDay(row.added_at);
	return (
		<div className="kb-meta">
			<span className="oa-badge">
				{row?.has_pdf
					? "PDF"
					: abstractOf(article)
						? t("abstract")
						: t("metadata")}
			</span>
			{published && <span>{t("published", { day: published })}</span>}
			<span>
				{row
					? added
						? t("added", { day: added })
						: t("noAdded")
					: t("unregistered")}
			</span>
			{ref.pmid ? (
				<span>PMID {ref.pmid}</span>
			) : ref.doi ? (
				<span>DOI {ref.doi}</span>
			) : row ? (
				<span className="truncate" title={row.path}>
					{row.path}
				</span>
			) : null}
		</div>
	);
}

export function Mine({
	article,
	full = false,
	words,
}: {
	article: Article;
	full?: boolean;
	words?: string[];
}) {
	const t = useLabels();
	const { session } = useDialogue();
	const note = article.paper?.memo.trim();
	if (!session.scope.personal) return null;
	if (!note) return article.questions.length ? null : <p>{t("noNote")}</p>;
	const value = <div className="kb-preserve">{note}</div>;
	return (
		<div className="kb-personal">
			<div className="kb-meta">
				<b>{t("memo")}</b>
				{article.lastEdit
					? t("lastEdit", { day: article.lastEdit })
					: t("unknownDate")}
			</div>
			{note.length > (full ? 440 : 170) ? (
				<details>
					<summary>{previewText(note, words, 130)}</summary>
					{value}
				</details>
			) : (
				value
			)}
		</div>
	);
}

export function QueryLine({
	value,
	placeholder,
	onChange,
	submit,
	action,
	empty = false,
	maxLength = 500,
}: {
	value: string;
	placeholder: string;
	onChange: (value: string) => void;
	submit: () => void;
	action: string;
	empty?: boolean;
	maxLength?: number;
}) {
	const { session } = useDialogue();
	const form = useSubmit(submit);
	return (
		<form className="kb-query" {...form}>
			<input
				type="search"
				value={value}
				placeholder={placeholder}
				aria-label={placeholder}
				maxLength={maxLength}
				onChange={(e) => onChange(e.currentTarget.value)}
			/>
			<Button
				type="submit"
				disabled={!!session.pending || (!empty && !value.trim())}
			>
				{action}
			</Button>
		</form>
	);
}
