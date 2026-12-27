import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { errorText } from "@/lib/core/error";
import {
	complete,
	exportText,
	type Profile,
	selectBackup,
	setKey,
} from "@/lib/paper/oncology/api";
import { clearProfile, saveProfile } from "@/lib/paper/oncology/profile";
import {
	encodeWorkspace,
	type Workspace,
} from "@/lib/paper/oncology/workspace";

export function Settings({
	profile,
	setProfile,
	state,
	restore,
	report,
	busy,
}: {
	profile: Profile;
	setProfile: (value: Profile) => void;
	state: Workspace;
	restore: (s: Workspace) => Promise<boolean>;
	report: (message: string) => void;
	busy: boolean;
}) {
	const { t } = useTranslation("oncology");
	const [waiting, setWaiting] = useState(false);
	const [backup, setBackup] = useState<Workspace | null>(null);
	const [status, setStatus] = useState("");
	const hasNotebook = !!(
		state.notebook?.questions.length || state.notebook?.memoEdits.length
	);
	function editProfile(next: Profile) {
		setStatus("");
		report("");
		setProfile(next);
	}
	async function perform(job: () => Promise<void>) {
		setWaiting(true);
		setStatus("");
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
				<h3>{t("guide")}</h3>
				<p>{t("help")}</p>
			</section>
			<section className="oa-card">
				<h3>{t("service")}</h3>
				<p>{t("serviceHint")}</p>
				<fieldset disabled={waiting} className="grid gap-3">
					<div className="grid gap-3 sm:grid-cols-2">
						<label>
							{t("base")}
							<input
								type="url"
								className="mt-1 w-full"
								placeholder="https://…/v1"
								value={profile.base}
								onChange={(e) => {
									editProfile({
										...profile,
										base: e.target.value,
										key: "",
										stored: false,
									});
								}}
							/>
						</label>
						<label>
							{t("model")}
							<input
								className="mt-1 w-full"
								type="text"
								value={profile.model}
								onChange={(e) =>
									editProfile({ ...profile, model: e.target.value })
								}
							/>
						</label>
					</div>
					<label>
						{t("key")}
						<input
							type="password"
							className="mt-1 w-full"
							autoComplete="off"
							disabled={profile.stored}
							value={profile.key}
							onChange={(e) => editProfile({ ...profile, key: e.target.value })}
						/>
					</label>
					<label className="oa-line">
						<input
							type="checkbox"
							checked={profile.stored}
							onChange={(e) =>
								editProfile({ ...profile, stored: e.target.checked, key: "" })
							}
						/>
						{t("useStored")}
					</label>
					<div className="oa-line">
						<Button
							variant="outline"
							size="sm"
							onClick={() => {
								setStatus(
									saveProfile(profile) ? t("saved") : t("profileInvalid"),
								);
							}}
						>
							{t("profileSave")}
						</Button>
						<Button
							variant="ghost"
							size="sm"
							onClick={() => {
								editProfile(clearProfile());
								setStatus(t("cleared"));
							}}
						>
							{t("clearProfile")}
						</Button>
					</div>
					<div className="oa-line">
						<Button
							size="sm"
							disabled={!profile.base || !profile.model}
							onClick={() =>
								void perform(async () => {
									await complete(profile, "Reply with OK.");
									setStatus(t("connected"));
								})
							}
						>
							{t("probe")}
						</Button>
						<Button
							variant="outline"
							size="sm"
							disabled={!profile.base || !profile.key}
							onClick={() =>
								void perform(async () => {
									await setKey(profile.base, profile.key);
									setProfile({ ...profile, key: "", stored: true });
									setStatus(t("saved"));
								})
							}
						>
							{t("remember")}
						</Button>
						<Button
							variant="ghost"
							size="sm"
							disabled={!profile.base}
							onClick={() =>
								void perform(async () => {
									await setKey(profile.base, null);
									setProfile({ ...profile, stored: false, key: "" });
									setStatus(t("saved"));
								})
							}
						>
							{t("forget")}
						</Button>
					</div>
				</fieldset>
				<div role="status">{waiting ? t("loading") : status}</div>
			</section>
			<section className="oa-card">
				<h3>{t("backup")}</h3>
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
