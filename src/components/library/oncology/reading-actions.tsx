import {
	BookMarked,
	BookOpenCheck,
	ChevronDown,
	Library,
	MessageCircleQuestion,
	Search,
	Table2,
} from "lucide-react";
import { useCallback, useMemo } from "react";
import { useTranslation } from "react-i18next";
import { useLocalLibrary } from "@/components/agent/hooks/use-local-library";
import { Button } from "@/components/ui/button";
import type {
	ContextMenuItem,
	ContextMenuSeparator,
} from "@/components/ui/context-menu";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	type DropdownMenuSeparator,
	DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useLibraryStore, useWorkspaceStore } from "@/hooks/use-app-stores";
import { matchesVault } from "@/lib/core/path";
import { requestReading } from "@/lib/paper/library-store";
import {
	libraryRef,
	READING_LIMIT,
	type ReadingAction,
} from "@/lib/paper/oncology/reader";
import type { PaperMetadata } from "@/lib/paper/types";
import { getVaultPath } from "@/lib/vault/store";

/** A suggestion only. Changing the focused tab must not change an open
 * question, results or a model preview in the side dock. */
export function useReadingTarget() {
	const tab = useWorkspaceStore((s) =>
		s.tabs.find((item) => item.id === s.activeTabId),
	);
	const selection = useLibraryStore((s) => s.readingSelection);
	const comparison = useLibraryStore((s) => s.readingComparison);
	if (tab?.kind === "library" && selection?.length)
		return { kind: "selection" as const, refs: selection };
	if (tab?.kind === "comparison" && comparison.length)
		return { kind: "comparison" as const, refs: comparison };
	if (tab?.kind === "paper" && tab.paperMeta?.path)
		return {
			kind: "paper" as const,
			refs: [libraryRef(tab.paperMeta)],
			title: tab.paperMeta.title,
		};
	return null;
}

export function usePaperReading() {
	const vault = useLocalLibrary();
	const run = useCallback(
		(action: ReadingAction, rows: PaperMetadata[], query?: string) => {
			if (!vault || !matchesVault(vault, getVaultPath())) return;
			if (action === "dialogue")
				return requestReading({ kind: "dialogue", vault });
			if (!rows.length) return;
			requestReading({
				kind: "papers",
				vault,
				action,
				refs: rows.map(libraryRef),
				query,
			});
		},
		[vault],
	);
	return vault ? run : undefined;
}

export function useReadingActions(count: number) {
	const { t } = useTranslation("oncology");
	return useMemo(() => {
		const compare = {
			action: "comparison",
			label: t("comparison"),
			Icon: Table2,
		} as const;
		const read = {
			action: "analysis",
			label: count === 1 ? t("reader.read") : t("reader.readGroup"),
			Icon: BookOpenCheck,
		} as const;
		const search = {
			action: "evidence",
			label: t("evidence"),
			Icon: Search,
		} as const;
		const ask = {
			action: "question",
			label: count === 1 ? t("reader.askOne") : t("reader.askGroup", { count }),
			Icon: MessageCircleQuestion,
		} as const;
		const all = {
			action: "dialogue",
			label: t("reader.askAll"),
			Icon: Library,
		} as const;
		const queue = {
			action: "enqueue",
			label: t("enqueue"),
			Icon: BookMarked,
		} as const;
		return {
			primary: count === 1 ? [read, search, ask] : [compare, search, read],
			menu:
				count > READING_LIMIT
					? [all]
					: count === 1
						? [read, search, ask, queue]
						: [compare, search, read, ask],
			limit: count > READING_LIMIT ? t("max") : null,
		};
	}, [t, count]);
}

export function ReadingMenuItems({
	count,
	run,
	Item,
	Separator,
}: {
	count: number;
	run: (action: ReadingAction) => void;
	Item: typeof ContextMenuItem | typeof DropdownMenuItem;
	Separator?: typeof ContextMenuSeparator | typeof DropdownMenuSeparator;
}) {
	const { menu, limit } = useReadingActions(count);
	return (
		<>
			{limit && <Item disabled>{limit}</Item>}
			{menu.map(({ action, label, Icon }) => (
				<Item key={action} onSelect={() => run(action)}>
					<Icon className="size-3.5" />
					{label}
				</Item>
			))}
			{Separator && <Separator />}
		</>
	);
}

export function PaperReadingMenu({ paper }: { paper: PaperMetadata }) {
	const { t } = useTranslation("oncology");
	const run = usePaperReading();
	if (!run) return null;
	return (
		<DropdownMenu>
			<DropdownMenuTrigger asChild>
				<Button
					variant="ghost"
					size="sm"
					className="h-7 gap-1 px-2 text-xs"
					aria-label={t("reader.assistant")}
				>
					<BookOpenCheck />
					{t("reader.assistant")}
					<ChevronDown />
				</Button>
			</DropdownMenuTrigger>
			<DropdownMenuContent align="end" className="w-max">
				<ReadingMenuItems
					count={1}
					Item={DropdownMenuItem}
					run={(action) => run(action, [paper])}
				/>
			</DropdownMenuContent>
		</DropdownMenu>
	);
}
