import { useVaultStore } from "@/hooks/use-app-stores";
import { isTauri } from "@/lib/platform/tauri";
import { isWorkspaceWindowLabel } from "@/lib/platform/window-label";
import { isRemoteVaultHandle } from "@/lib/vault/remote/remote-vault";

/** Only the workspace that owns the local catalog can open the research desk. */
export function useLocalLibrary() {
	const vault = useVaultStore((s) => s.vaultPath);
	return vault &&
		isTauri() &&
		isWorkspaceWindowLabel() &&
		!isRemoteVaultHandle(vault)
		? vault
		: null;
}
