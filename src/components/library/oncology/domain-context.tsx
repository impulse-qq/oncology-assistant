import { createContext, useContext } from "react";
import { profile } from "@/lib/paper/domains";
import type { LexicalScope } from "@/lib/paper/oncology/knowledge/lexicon";

// Portals for the assistant and the comparison table belong to the same
// provider. There is no process-wide active domain across vaults or windows.
export const PaperDomainContext = createContext<LexicalScope>({});
export function usePaperDomain() {
	const scope = useContext(PaperDomainContext);
	return { domain: profile(scope.domain), scope };
}
