/**
 * Anchors Quick Chat and the sidebar send to the host context resolver.
 * The host writes the minimum evidence and decides whether this session may
 * expand it. These surfaces no longer paste paper paths or quotes into the prompt.
 */
import { isPlazaMentionPath } from "@/lib/agent/plaza-mention";
import { isVaultSelection } from "@/lib/agent/selection-source-kind";
import type { SelectionContext } from "@/lib/agent/selection-store";
import { isValidVaultEntryName, joinVaultPath } from "@/lib/vault/path";

export type ContextSurface = "quick_chat" | "sidebar";

export type ContextAnchorKind = "selection" | "paper" | "mention";

export type ContextAnchor = {
	kind: ContextAnchorKind;
	paperPath?: string;
	filePath?: string;
	page?: number;
	section?: string;
	quote?: string;
	comment?: string;
	lineFrom?: number;
	lineTo?: number;
	before?: string;
	after?: string;
	translation?: string;
	annotation?: number;
	source?: number;
	passive?: boolean;
};

export type ContextRequest = {
	surface: ContextSurface;
	question: string;
	anchors: ContextAnchor[];
	mode?: "read_only";
};

/** PDF quote anchors and their Locate Source action share the same file. */
export function attachmentPdfPath(
	paperPath?: string,
	sourcePdfKey?: string,
): string | undefined {
	if (!paperPath || !sourcePdfKey?.startsWith("attachments/")) return;
	if (
		!/\.pdf$/i.test(sourcePdfKey) ||
		!sourcePdfKey.split("/").every(isValidVaultEntryName)
	)
		return;
	return /\.pdf$/i.test(paperPath)
		? paperPath
		: joinVaultPath(paperPath, sourcePdfKey);
}

function selectionAnchor(
	selection: SelectionContext,
	annotation?: number,
): ContextAnchor {
	return {
		kind: "selection",
		filePath:
			selection.origin === "pdf"
				? (attachmentPdfPath(selection.sourcePath, selection.sourcePdfKey) ??
					selection.sourcePath)
				: selection.sourcePath,
		page: selection.page,
		section: selection.context?.heading,
		quote: selection.text,
		comment: selection.comment,
		lineFrom: selection.lineFrom,
		lineTo: selection.lineTo,
		before: selection.context?.before,
		after: selection.context?.after,
		translation: selection.context?.translation,
		annotation,
	};
}

/** Vault text Quick Chat. Web and plaza items are not vault sources. */
export function textAskContextRequest(
	thread: { anchor: { quote?: string } },
	filePath: string,
): ContextRequest {
	return {
		surface: "quick_chat",
		question: "",
		mode: "read_only",
		anchors: [
			{
				kind: "selection",
				filePath,
				quote: thread.anchor.quote,
			},
		],
	};
}

/**
 * Sidebar turn. The caller passes selection annotation numbers; this module
 * does not plan them, so the request stays outside the annotation import cycle.
 * @ mentions and the focused file are source anchors. Plaza mentions stay on
 * the prompt path.
 */
export function sidebarContextRequest(input: {
	contextPaths: string[];
	selections: SelectionContext[];
	selectionAnnotations?: ReadonlyMap<string, number>;
	/** Inline `@` mention path → `[Source N]` ordinal. */
	sourceNumbers?: ReadonlyMap<string, number>;
	/** Passively auto-attached open file (not explicitly `@`-mentioned). */
	passiveFilePath?: string | null;
}): ContextRequest | null {
	const anchors: ContextAnchor[] = input.selections
		.filter(isVaultSelection)
		.map((selection) =>
			selectionAnchor(selection, input.selectionAnnotations?.get(selection.id)),
		);
	const seenMentionPaths = new Set<string>();
	const numberedVaultMentions = [...(input.sourceNumbers?.entries() ?? [])]
		.filter(([path]) => path.trim() && !isPlazaMentionPath(path))
		.sort((a, b) => a[1] - b[1]);
	for (const [path, source] of numberedVaultMentions) {
		const trimmed = path.trim();
		if (!trimmed || seenMentionPaths.has(trimmed)) continue;
		seenMentionPaths.add(trimmed);
		anchors.push({ kind: "mention", filePath: trimmed, source });
	}
	const passivePath = input.passiveFilePath?.trim() || null;
	for (const path of input.contextPaths) {
		const trimmed = path.trim();
		if (
			!trimmed ||
			isPlazaMentionPath(trimmed) ||
			seenMentionPaths.has(trimmed)
		)
			continue;
		seenMentionPaths.add(trimmed);
		anchors.push({
			kind: "mention",
			filePath: trimmed,
			...(passivePath && trimmed === passivePath ? { passive: true } : {}),
		});
	}
	if (!anchors.length) return null;
	return {
		surface: "sidebar",
		question: "",
		mode: "read_only",
		anchors,
	};
}
