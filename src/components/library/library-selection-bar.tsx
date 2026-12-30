/**
 * Floating batch-action pill for the library table. Rises in while rows are
 * selected and sinks out once the selection clears; overlays the bottom of the
 * view (no layout shift, so a marquee drag never moves rows under the pointer).
 */
import {
	Circle,
	CircleCheck,
	Copy,
	Ellipsis,
	FolderInput,
	MessageSquarePlus,
	Quote,
	ScanText,
	Trash2,
	X,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { useReadingActions } from "@/components/library/oncology/reading-actions";
import {
	FloatingPill,
	PILL_SURFACE,
	PillDivider,
	PillLabel,
} from "@/components/shared/pill";
import { SelectionPill } from "@/components/shared/selection-pill";
import { Button } from "@/components/ui/button";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { ReadingAction } from "@/lib/paper/oncology/reader";

export function LibrarySelectionBar({
	count,
	itemCount = count,
	onAddToChat,
	onReadingAction,
	onMarkRead,
	onMarkUnread,
	onExportCitations,
	onCopy,
	onMove,
	onReanalyzeLayout,
	onDelete,
	onClear,
}: {
	count: number;
	/** Total selected cards/rows (keeps bar visible when selecting empty folders). */
	itemCount?: number;
	onAddToChat: () => void;
	onReadingAction?: (action: ReadingAction) => void;
	onMarkRead?: () => void;
	onMarkUnread?: () => void;
	/** Open the export panel scoped to the selected papers. */
	onExportCitations?: () => void;
	onCopy?: () => void;
	onMove?: () => void;
	onReanalyzeLayout?: () => void;
	onDelete: () => void;
	onClear: () => void;
}) {
	const { t } = useTranslation("sidebar");
	const { t: oa } = useTranslation("oncology");
	const { primary, menu, limit } = useReadingActions(count);
	const countLabel =
		count > 0
			? t("papersLibrary.selection.count", { count })
			: t("papersLibrary.selection.countItems", { count: itemCount });
	const deleteLabel =
		count > 0
			? t("papersLibrary.selection.delete", { count })
			: t("papersLibrary.selection.deleteItems", { count: itemCount });
	const actions = [
		{
			id: "add-to-chat",
			label: t("fileTree.addToChat"),
			icon: <MessageSquarePlus className="size-3.5" />,
			onSelect: onAddToChat,
		},
		...(onExportCitations
			? [
					{
						id: "export-citations",
						label: t("papersLibrary.exportCitations"),
						icon: <Quote className="size-3.5" />,
						onSelect: onExportCitations,
					},
				]
			: []),
		...(onCopy
			? [
					{
						id: "copy",
						label: t("papersLibrary.copy.action"),
						icon: <Copy className="size-3.5" />,
						onSelect: onCopy,
					},
				]
			: []),
		...(onMove
			? [
					{
						id: "move",
						label: t("papersLibrary.move.action"),
						icon: <FolderInput className="size-3.5" />,
						onSelect: onMove,
					},
				]
			: []),
		...(onReanalyzeLayout
			? [
					{
						id: "reanalyze-layout",
						label: t("papersLibrary.rowReanalyzeLayout"),
						icon: <ScanText className="size-3.5" />,
						onSelect: onReanalyzeLayout,
					},
				]
			: []),
		{
			id: "delete",
			label: deleteLabel,
			icon: <Trash2 className="size-3.5" />,
			onSelect: onDelete,
			destructive: true,
		},
	];
	if (onMarkRead) {
		actions.splice(1, 0, {
			id: "mark-read",
			label: t("papersLibrary.selection.markRead"),
			icon: <CircleCheck className="size-3.5" />,
			onSelect: onMarkRead,
		});
	}
	if (onMarkUnread) {
		actions.splice(onMarkRead ? 2 : 1, 0, {
			id: "mark-unread",
			label: t("papersLibrary.selection.markUnread"),
			icon: <Circle className="size-3.5" />,
			onSelect: onMarkUnread,
		});
	}
	// Mounted at count 0 too: the pill needs its lane to sink out.
	return (
		<FloatingPill
			show={count > 0 || itemCount > 0}
			className="@container bottom-4 z-(--z-header) px-2"
		>
			{onReadingAction && count > 0 ? (
				<div
					role="toolbar"
					aria-label={countLabel}
					data-slot="selection-pill"
					className={`${PILL_SURFACE} pointer-events-auto py-1 pl-2 pr-1`}
				>
					<PillLabel
						aria-live="polite"
						className="mr-1 whitespace-nowrap tabular-nums"
					>
						<span className="hidden @[18rem]:inline">{countLabel}</span>
						<span className="@[18rem]:hidden">{count}</span>
					</PillLabel>
					<PillDivider className="mr-0.5" />
					{limit ? (
						<span
							className="max-w-28 truncate px-1 text-xs text-muted-foreground @[25rem]:max-w-60"
							title={limit}
						>
							{limit}
						</span>
					) : (
						primary.map(({ action, label, Icon }, index) => (
							<Button
								key={action}
								type="button"
								variant={index === 0 ? "default" : "ghost"}
								size="sm"
								className="h-7 rounded-full px-1.5 @[24rem]:px-2"
								title={label}
								aria-label={label}
								onClick={() => onReadingAction(action)}
							>
								<Icon className="size-3.5" />
								<span
									className={
										index === 0
											? "hidden @[18rem]:inline"
											: "hidden @[31rem]:inline"
									}
								>
									{label}
								</span>
							</Button>
						))
					)}
					<DropdownMenu>
						<DropdownMenuTrigger asChild>
							<Button
								type="button"
								variant="ghost"
								size="icon-sm"
								className="rounded-full"
								aria-label={oa("reader.more")}
								title={oa("reader.more")}
							>
								<Ellipsis />
							</Button>
						</DropdownMenuTrigger>
						<DropdownMenuContent side="top" align="end" className="w-max">
							{menu
								.filter(
									(item) =>
										limit ||
										!primary.some(({ action }) => action === item.action),
								)
								.map(({ action, label, Icon }) => (
									<DropdownMenuItem
										key={action}
										onSelect={() => onReadingAction(action)}
									>
										<Icon />
										{label}
									</DropdownMenuItem>
								))}
							{actions.map(({ id, label, icon, onSelect, destructive }) => (
								<DropdownMenuItem
									key={id}
									onSelect={onSelect}
									variant={destructive ? "destructive" : "default"}
								>
									{icon}
									{label}
								</DropdownMenuItem>
							))}
						</DropdownMenuContent>
					</DropdownMenu>
					<Button
						type="button"
						variant="ghost"
						size="icon-sm"
						className="rounded-full"
						aria-label={t("papersLibrary.selection.clear")}
						onClick={onClear}
					>
						<X />
					</Button>
				</div>
			) : (
				<SelectionPill
					countLabel={countLabel}
					ariaLabel={countLabel}
					actions={actions}
					onDismiss={onClear}
					dismissLabel={t("papersLibrary.selection.clear")}
					dismissIcon={<X className="size-3.5" />}
				/>
			)}
		</FloatingPill>
	);
}
