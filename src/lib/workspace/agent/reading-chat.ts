import {
	agentScopeFor,
	isReadingScope,
} from "@/lib/agent/agent-scope-registry";
import type { ConfirmedReading } from "@/lib/agent/agent-session-store";
import { matchesVault } from "@/lib/core/path";
import {
	currentVaultSession,
	getVaultPath,
	vaultLoadGeneration,
} from "@/lib/vault/store";
import {
	openOrActivateSidebarTarget,
	sidebarAgentTargets,
} from "@/lib/workspace/sidebar-tabs";
import { getTabs } from "@/lib/workspace/store";
import { createViewId } from "@/lib/workspace/tabs/model";
import { focusAgentComposer } from "./composer-focus";

function sidebarChat(scopeId: string) {
	return sidebarAgentTargets().find((target) => target.scopeId === scopeId);
}

/** A user may move the tab between docks while the first turn is starting. */
export function readingChatActive(reading: ConfirmedReading): boolean {
	if (
		!matchesVault(getVaultPath(), reading.vault) ||
		vaultLoadGeneration() !== reading.vaultGeneration ||
		!isReadingScope(reading.scopeId)
	)
		return false;
	return (
		!!sidebarChat(reading.scopeId) ||
		getTabs().some(
			(tab) => tab.kind === "agent" && tab.agentScopeId === reading.scopeId,
		)
	);
}

/** Keep the paper and preview in place and leave other Agent drafts alone. */
export async function startReadingChat(
	reading: Omit<ConfirmedReading, "scopeId" | "vaultGeneration">,
	question: string,
	signal?: AbortSignal,
): Promise<string | null> {
	const session = currentVaultSession();
	if (!matchesVault(session.vaultPath, reading.vault)) return null;
	const scopeId = `sidebar:${createViewId()}`;
	const viewId = await openOrActivateSidebarTarget(
		{ kind: "agent", scopeId, agentId: reading.agentId, transient: true },
		{
			canOpen: () => session.isActive() && !signal?.aborted,
			onOpen: () => {
				// Only the live scope gets the preview. Dockview saves its params.
				const { store } = agentScopeFor(scopeId);
				store.getState().requestTurn({
					text: question,
					reading: { ...reading, scopeId, vaultGeneration: session.generation },
				});
			},
		},
	);
	return viewId && session.isActive() ? scopeId : null;
}

export function canResumeReadingChat(vault: string, scopeId: string): boolean {
	return (
		matchesVault(getVaultPath(), vault) &&
		isReadingScope(scopeId) &&
		!!sidebarChat(scopeId)
	);
}

export function resumeReadingChat(vault: string, scopeId: string): void {
	const target = sidebarChat(scopeId);
	if (!target) return;
	void openOrActivateSidebarTarget(target, {
		canOpen: () => canResumeReadingChat(vault, scopeId),
		onOpen: () => focusAgentComposer({ scopeId }),
	});
}
