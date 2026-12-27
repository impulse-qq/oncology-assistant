import type { Workspace } from "../workspace.ts";
import { installCatalog } from "./directory.ts";
import { freeze, restoredShares } from "./sharing.ts";
import { type Research, researchOf } from "./state.ts";

// Imported files cannot establish current authorization or directory trust.
// Keep local high-water marks, even when replacing all documents with v1.
export function restoreWorkspace(
	before: Workspace,
	snapshot: Workspace,
): Workspace {
	const local = researchOf(before);
	const from = freeze(researchOf(snapshot));
	const shares = restoredShares(local.shares, from.shares);
	const data: Research = {
		...from,
		restored: true,
		releases: local.releases,
		shares,
		catalog: undefined,
	};
	const candidate = from.catalog;
	const research =
		snapshot.research || shares.length || local.releases?.length
			? installCatalog(data, candidate?.signature ? undefined : candidate)
			: undefined;
	return {
		...snapshot,
		research,
		topics: snapshot.topics.map((t) => ({ ...t, enabled: false })),
	};
}
