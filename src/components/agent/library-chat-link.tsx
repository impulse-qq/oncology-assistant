import { BookOpenText } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { useVaultStore } from "@/hooks/use-app-stores";
import { matchesVault } from "@/lib/core/path";
import { isTauri } from "@/lib/platform/tauri";
import { isWorkspaceWindowLabel } from "@/lib/platform/window-label";
import { openOncologyDialogue } from "@/lib/shell/ui-store";
import { isRemoteVaultHandle } from "@/lib/vault/remote/remote-vault";
import { getVaultPath } from "@/lib/vault/store";
import { closeAgentWindow } from "@/lib/workspace/agent/agent-window";

export function LibraryChatLink({
	beforeSuggestions = false,
}: {
	beforeSuggestions?: boolean;
}) {
	const vault = useVaultStore((s) => s.vaultPath);
	const { t } = useTranslation("oncology");
	if (
		!vault ||
		!isTauri() ||
		!isWorkspaceWindowLabel() ||
		isRemoteVaultHandle(vault)
	)
		return null;
	return (
		<>
			<Button
				variant="outline"
				size="sm"
				type="button"
				className="h-auto max-w-full justify-start gap-2.5 whitespace-normal rounded-lg bg-muted/45 px-3 py-2.5 text-left"
				title={t("kb.launchHint")}
				onClick={() => {
					if (!matchesVault(vault, getVaultPath())) return;
					// The paper reader lives in the document dock. An Agent overlay
					// would conceal the PDF when the user follows a citation.
					closeAgentWindow();
					openOncologyDialogue(vault);
				}}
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
