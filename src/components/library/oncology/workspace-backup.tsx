import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { errorText } from "@/lib/core/error";
import { domainOf } from "@/lib/paper/domains";
import { exportText, selectBackup } from "@/lib/paper/oncology/api";
import {
	encodeWorkspace,
	type Workspace,
} from "@/lib/paper/oncology/workspace";

export function WorkspaceBackup({
	state,
	restore,
	report,
	busy,
}: {
	state: Workspace;
	restore: (s: Workspace) => Promise<boolean>;
	report: (message: string) => void;
	busy: boolean;
}) {
	const { t } = useTranslation("oncology");
	const [waiting, setWaiting] = useState(false);
	const [backup, setBackup] = useState<Workspace | null>(null);
	const hasNotebook = !!(
		state.notebook?.questions.length || state.notebook?.memoEdits.length
	);
	async function perform(job: () => Promise<void>) {
		setWaiting(true);
		report("");
		try {
			await job();
		} catch (e) {
			report(errorText(e));
		} finally {
			setWaiting(false);
		}
	}
	return (
		<div className="oa-stack">
			<section className="oa-card">
				<h3>
					{t("backup")} · {t(`domains.${domainOf(state.research)}.name`)}
				</h3>
				<p>{t("scope")}</p>
				{hasNotebook && <p>{t("notebookBackup")}</p>}
				{state.research && <p>{t("researchBackup")}</p>}
				<div className="oa-line">
					<Button
						variant="outline"
						size="sm"
						disabled={busy || waiting}
						onClick={() =>
							void perform(async () => {
								await exportText(
									"oncology-workspace",
									"json",
									encodeWorkspace(state),
								);
							})
						}
					>
						{t("backup")}
					</Button>
					{state.research && (
						<Button
							variant="outline"
							size="sm"
							disabled={busy || waiting}
							onClick={() =>
								void perform(async () => {
									await exportText(
										"oncology-workspace-compatible",
										"json",
										encodeWorkspace({ ...state, research: undefined }),
									);
								})
							}
						>
							{t("oldCopy")}
						</Button>
					)}
					{hasNotebook && (
						<Button
							variant="outline"
							size="sm"
							disabled={busy || waiting}
							onClick={() =>
								void perform(async () => {
									await exportText(
										"oncology-workspace-v1",
										"json",
										encodeWorkspace(state, true),
									);
								})
							}
						>
							{t("legacyBackup")}
						</Button>
					)}
					<Button
						variant="outline"
						size="sm"
						disabled={busy || waiting}
						onClick={() =>
							void perform(async () => {
								try {
									setBackup(null);
									setBackup(await selectBackup());
								} catch {
									report(t("invalid"));
								}
							})
						}
					>
						{t("restore")}
					</Button>
				</div>
				{backup && (
					<div className="oa-line">
						<p>
							{t("domains.incoming", {
								name: t(`domains.${domainOf(backup.research)}.name`),
							})}
						</p>
						{(state.research || backup.research) && (
							<p>
								{t(backup.research ? "replaceResearch" : "withoutResearch")}
							</p>
						)}
						{(state.research || backup.research) && <p>{t("restoreTeam")}</p>}
						<strong>
							{t("replace")} ({backup.papers.length})
						</strong>
						<span>
							{t("replaceQuestions", {
								current: state.notebook?.questions.length ?? 0,
								incoming: backup.notebook?.questions.length ?? 0,
							})}
						</span>
						<Button
							size="sm"
							variant="destructive"
							disabled={busy}
							onClick={async () => {
								if (await restore(backup)) setBackup(null);
							}}
						>
							{t("restore")}
						</Button>
						<Button size="sm" variant="outline" onClick={() => setBackup(null)}>
							{t("cancel")}
						</Button>
					</div>
				)}
			</section>
		</div>
	);
}
