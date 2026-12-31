import {
	BookMarked,
	BookOpenCheck,
	CalendarClock,
	ChevronDown,
	ChevronRight,
	CircleHelp,
	DatabaseBackup,
	FileText,
	Library,
	MessagesSquare,
	MoreHorizontal,
	Network,
	Radio,
} from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useWorkspaceStore } from "@/hooks/use-app-stores";
import type { ResearchPage } from "@/lib/paper/oncology/reader";
import { RESEARCH_PATH } from "@/lib/workspace/reading-paths";
import { DomainPicker, type DomainPickerProps } from "./domain-picker";

const shortcuts = {
	discover: Radio,
	queue: BookMarked,
	review: CalendarClock,
	research: Network,
	digest: FileText,
};
const extra = { library: Library, backup: DatabaseBackup, guide: CircleHelp };
const pages = { ...shortcuts, ...extra };
type Counts = Partial<Record<ResearchPage, number>>;
type Go = (page: ResearchPage | "dialogue") => void;
function PageMenu({ items, go }: { items: Partial<typeof pages>; go: Go }) {
	const { t } = useTranslation("oncology");
	return (
		<DropdownMenuContent className="w-max" align="start">
			{(Object.keys(items) as ResearchPage[]).map((page) => {
				const Icon = pages[page];
				return (
					<DropdownMenuItem key={page} onSelect={() => go(page)}>
						<Icon />
						{t(page)}
					</DropdownMenuItem>
				);
			})}
		</DropdownMenuContent>
	);
}

export function ReadingNavigation({
	page,
	counts,
	go,
	issue,
	picker,
}: {
	picker?: DomainPickerProps;
	page: ResearchPage;
	counts: Counts;
	go: Go;
	issue: boolean;
}) {
	const { t } = useTranslation("oncology");
	const [expanded, setExpanded] = useState(true);
	const active = useWorkspaceStore((s) => s.activeTabId === RESEARCH_PATH);
	return (
		<nav className="oa-nav agentero-scroll" aria-label={t("reader.research")}>
			<div className="flex items-center gap-1">
				<button
					type="button"
					className="oa-nav-label"
					onClick={() => setExpanded(!expanded)}
					aria-expanded={expanded}
				>
					{expanded ? <ChevronDown /> : <ChevronRight />}
					{t("reader.research")}
					{issue ? (
						<strong>!</strong>
					) : !expanded && counts.review ? (
						<small>{counts.review}</small>
					) : null}
				</button>
				<DropdownMenu>
					<DropdownMenuTrigger asChild>
						<Button
							size="icon-xs"
							variant="ghost"
							title={t("reader.more")}
							aria-label={t("reader.more")}
						>
							<MoreHorizontal />
						</Button>
					</DropdownMenuTrigger>
					<PageMenu items={extra} go={go} />
				</DropdownMenu>
			</div>
			{expanded && (
				<>
					{picker && <DomainPicker {...picker} />}
					{(Object.keys(shortcuts) as (keyof typeof shortcuts)[]).map((key) => {
						const Icon = shortcuts[key];
						return (
							<button
								key={key}
								type="button"
								className="oa-nav-link"
								aria-current={active && page === key ? "page" : undefined}
								onClick={() => go(key)}
							>
								<Icon />
								<span>{t(key)}</span>
								{counts[key] ? <small>{counts[key]}</small> : null}
							</button>
						);
					})}
					<button
						type="button"
						className="oa-nav-link"
						onClick={() => go("dialogue")}
					>
						<MessagesSquare />
						{t("dialogue")}
					</button>
				</>
			)}
		</nav>
	);
}

export function ResearchHeader({ page, go }: { page: ResearchPage; go: Go }) {
	const { t } = useTranslation("oncology");
	const Icon = pages[page];
	return (
		<div className="oa-head">
			<DropdownMenu>
				<DropdownMenuTrigger asChild>
					<Button size="sm" variant="ghost">
						<Icon />
						{t(page)}
						<ChevronDown />
					</Button>
				</DropdownMenuTrigger>
				<PageMenu items={pages} go={go} />
			</DropdownMenu>
			<div className="oa-line">
				<Button
					size="icon-sm"
					variant="ghost"
					title={t("library")}
					aria-label={t("library")}
					onClick={() => go("library")}
				>
					<BookOpenCheck />
				</Button>
				<Button
					size="icon-sm"
					variant="ghost"
					title={t("guide")}
					aria-label={t("guide")}
					onClick={() => go("guide")}
				>
					<CircleHelp />
				</Button>
				<Button
					size="icon-sm"
					variant="ghost"
					title={t("backup")}
					aria-label={t("backup")}
					onClick={() => go("backup")}
				>
					<DatabaseBackup />
				</Button>
			</div>
		</div>
	);
}
