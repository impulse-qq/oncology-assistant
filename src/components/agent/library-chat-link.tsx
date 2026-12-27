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

export function LibraryChatLink() {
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
		<Button
			variant="outline"
			size="sm"
			type="button"
			className="h-auto max-w-full whitespace-normal rounded-lg px-3 py-2.5 text-left"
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
			{t("kb.launch")}
		</Button>
	);
}
