import { useTranslation } from "react-i18next";
import type { Profile } from "@/lib/paper/oncology/api";
import type { Shelf } from "@/lib/paper/oncology/dialogue/shelf";
import type { Workspace } from "@/lib/paper/oncology/workspace";
import type { PaperLibraryRow } from "@/lib/paper/types";

export type WorkProps = {
	state: Workspace;
	busy: boolean;
	run: (change: (s: Workspace) => Workspace) => Promise<boolean>;
};

export type DeskProps = WorkProps & {
	vault: string;
	library: PaperLibraryRow[];
	today: string;
	profile: Profile;
	current: () => boolean;
};
export type ViewProps = DeskProps & { shelf: Shelf };

export function useLinks() {
	return useTranslation("oncology", { keyPrefix: "links" }).t;
}
