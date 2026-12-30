import {
	ArrowUp,
	BookOpenText,
	LibraryBig,
	Network,
	ShieldCheck,
} from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useLocalLibrary } from "@/components/agent/hooks/use-local-library";
import { useReadingTarget } from "@/components/library/oncology/reading-actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useAgentSessionScope } from "@/hooks/use-agent-scope";
import { useImeGuard } from "@/hooks/use-ime-guard";
import { matchesVault } from "@/lib/core/path";
import { requestReading } from "@/lib/paper/library-store";
import type { ReadingQuery } from "@/lib/paper/oncology/reader";
import { getVaultPath } from "@/lib/vault/store";
import { closeAgentWindow } from "@/lib/workspace/agent/agent-window";
import { AGENT_COMPOSER_INPUT_ATTR } from "@/lib/workspace/agent/composer-focus";

function openLocal(vault: string, query?: ReadingQuery) {
	if (!matchesVault(vault, getVaultPath())) return;
	// The Agent overlay would conceal the PDF when following a citation.
	closeAgentWindow();
	requestReading({ kind: "dialogue", vault, query });
}

export function LibraryHome({
	vault,
	external,
}: {
	vault: string;
	external: () => void;
}) {
	const { t } = useTranslation("oncology", { keyPrefix: "kb.overview" });
	const { scopeId } = useAgentSessionScope();
	const target = useReadingTarget();
	const { t: reading } = useTranslation("oncology");
	const [value, setValue] = useState("");
	const { compositionProps, isComposing, isBlockedByIme } = useImeGuard();
	const query = value.trim();
	return (
		<section
			className="agentero-scroll flex h-full min-w-0 flex-col overflow-auto bg-sidebar px-4 py-5"
			aria-label={t("home")}
			data-agent-panel
		>
			<div className="mx-auto flex w-full max-w-xl flex-1 flex-col gap-4">
				<div className="flex flex-wrap items-center justify-between gap-2">
					<h2 className="flex items-center gap-2 text-sm font-medium">
						<BookOpenText size={17} />
						{t("home")}
					</h2>
					<span className="flex items-center gap-1 text-xs text-muted-foreground">
						<ShieldCheck size={14} />
						{t("local")}
					</span>
				</div>
				<p className="text-sm text-muted-foreground">{t("description")}</p>
				<form
					className="flex items-center gap-2"
					onSubmit={(event) => {
						event.preventDefault();
						if (query && !isComposing) openLocal(vault, { input: query });
					}}
				>
					<Input
						{...{ [AGENT_COMPOSER_INPUT_ATTR]: scopeId ?? "" }}
						type="search"
						aria-label={t("question")}
						placeholder={t("question")}
						maxLength={500}
						value={value}
						onChange={(event) => setValue(event.currentTarget.value)}
						{...compositionProps}
						onKeyDown={(event) => {
							if (event.key === "Enter" && isBlockedByIme(event))
								event.preventDefault();
						}}
					/>
					<Button
						type="submit"
						size="icon"
						disabled={!query}
						aria-label={t("ask")}
					>
						<ArrowUp />
					</Button>
				</form>
				{target && (
					<div className="flex flex-col gap-2 border-b pb-3">
						{target.kind === "paper" && (
							<span className="truncate text-xs text-muted-foreground">
								{target.title}
							</span>
						)}
						<Button
							variant="outline"
							className="justify-start"
							onClick={() => {
								if (!matchesVault(vault, getVaultPath())) return;
								requestReading({
									kind: "papers",
									vault,
									refs: target.refs,
									action: "question",
									query: query || undefined,
								});
							}}
						>
							<BookOpenText />
							{target.refs.length === 1
								? reading("reader.askOne")
								: reading("reader.askGroup", { count: target.refs.length })}
						</Button>
					</div>
				)}
				<div className="flex flex-col gap-2">
					<Button
						variant="outline"
						className="justify-start"
						onClick={() =>
							openLocal(vault, { action: "overview", input: t("prompt") })
						}
					>
						<LibraryBig />
						{t("prompt")}
					</Button>
					<Button
						variant="outline"
						className="justify-start"
						onClick={() => openLocal(vault, { action: "model", input: query })}
					>
						<Network />
						{t("model")}
					</Button>
					<Button
						variant="ghost"
						className="justify-start"
						onClick={() => openLocal(vault)}
					>
						<BookOpenText />
						{t("open")}
					</Button>
				</div>
				<div className="mt-auto border-t pt-3">
					<Button variant="ghost" size="sm" onClick={external}>
						{t("external")}
					</Button>
				</div>
			</div>
		</section>
	);
}

export function LibraryChatLink({
	beforeSuggestions = false,
}: {
	beforeSuggestions?: boolean;
}) {
	const vault = useLocalLibrary();
	const { t } = useTranslation("oncology");
	if (!vault) return null;
	return (
		<>
			<Button
				variant="outline"
				size="sm"
				type="button"
				className="h-auto max-w-full justify-start gap-2.5 whitespace-normal rounded-lg bg-muted/45 px-3 py-2.5 text-left"
				title={t("kb.launchHint")}
				onClick={() => openLocal(vault)}
			>
				<BookOpenText size={16} />
				<span className="flex min-w-0 flex-col gap-1">
					<span className="font-medium">{t("dialogue")}</span>
					<span className="font-normal text-muted-foreground text-xs">
						{t("kb.launch")}
					</span>
				</span>
			</Button>
			{beforeSuggestions && (
				<div className="mt-2 text-muted-foreground text-xs">
					{t("kb.agentChoices")}
				</div>
			)}
		</>
	);
}
