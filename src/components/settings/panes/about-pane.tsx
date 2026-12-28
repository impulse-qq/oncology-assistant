import { getVersion } from "@tauri-apps/api/app";
import { appLogDir } from "@tauri-apps/api/path";
import { openPath } from "@tauri-apps/plugin-opener";
import {
	Download,
	FolderOpen,
	Languages,
	LoaderCircle,
	RefreshCw,
	Star,
	Telescope,
} from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import agenteroAppIcon from "@/assets/oncology.svg";
import {
	HelpLabel,
	PageTitle,
	SettingsGroup,
	SettingsRow,
} from "@/components/settings/settings-layout";
import { Button } from "@/components/ui/button";
import {
	plazaScratchClear,
	plazaScratchStats,
} from "@/lib/agent/plaza-scratch";
import { errorText } from "@/lib/core/error";
import {
	clearReflowCaches,
	openReflowCacheFolder,
	reflowCacheUsage,
} from "@/lib/pdf/reflow/cache-manage";
import { clearLogs } from "@/lib/platform/logger";
import { notifyError, notifySuccess } from "@/lib/platform/notify";
import { openExternalUrl } from "@/lib/platform/open-external";
import { isTauri } from "@/lib/platform/tauri";
import { checkDesktopRelease, getUpdateReleaseUrl } from "@/lib/update/release";

const GITHUB_REPO_URL = "https://github.com/impulse-qq/oncology-assistant";

export function AboutPane() {
	const { t } = useTranslation("settings");
	const [version, setVersion] = useState<string>();
	const [checking, setChecking] = useState(false);
	// undefined before a successful check, null when no newer version exists.
	const [newVersion, setNewVersion] = useState<string | null>();
	const [logsBusy, setLogsBusy] = useState(false);
	const [scratchStats, setScratchStats] = useState<{
		papers: number;
		bytes: number;
	} | null>(null);
	const [scratchBusy, setScratchBusy] = useState(false);
	const [reflowUsage, setReflowUsage] = useState<{
		papers: number;
		bytes: number;
	} | null>(null);
	const [reflowBusy, setReflowBusy] = useState(false);

	useEffect(() => {
		void getVersion()
			.then(setVersion)
			.catch(() => undefined);
	}, []);
	const onCheckUpdate = async () => {
		setChecking(true);
		setNewVersion(undefined);
		try {
			const current = version ?? (await getVersion());
			setVersion(current);
			setNewVersion(await checkDesktopRelease(current));
		} catch {
			notifyError(t("about.update.checkFailed"));
		} finally {
			setChecking(false);
		}
	};

	const onOpenLogFolder = () => {
		void appLogDir()
			.then((dir) => openPath(dir))
			.catch((err) => {
				console.error("open log folder failed", err);
				notifyError(t("about.logs.openFailed"), {
					description: errorText(err),
				});
			});
	};
	const onClearLogs = () => {
		setLogsBusy(true);
		void clearLogs()
			.then(() => notifySuccess(t("about.logs.clearDone")))
			.catch((err) =>
				notifyError(t("about.logs.clearFailed"), {
					description: errorText(err),
				}),
			)
			.finally(() => setLogsBusy(false));
	};

	const refreshScratchStats = useCallback(() => {
		if (!isTauri()) return;
		void plazaScratchStats()
			.then(setScratchStats)
			.catch(() => setScratchStats(null));
	}, []);

	useEffect(() => {
		refreshScratchStats();
	}, [refreshScratchStats]);

	const refreshReflowUsage = useCallback(() => {
		if (!isTauri()) return;
		void reflowCacheUsage()
			.then(setReflowUsage)
			.catch(() => setReflowUsage(null));
	}, []);

	useEffect(() => {
		refreshReflowUsage();
	}, [refreshReflowUsage]);

	const onClearReflowCache = () => {
		setReflowBusy(true);
		void clearReflowCaches()
			.then(async () => {
				notifySuccess(t("about.reflowCache.clearDone"));
				refreshReflowUsage();
			})
			.catch((err) =>
				notifyError(t("about.reflowCache.clearFailed"), {
					description: errorText(err),
				}),
			)
			.finally(() => setReflowBusy(false));
	};

	const onOpenReflowCacheFolder = () => {
		void openReflowCacheFolder().catch((err) => {
			console.error("open reflow cache folder failed", err);
			notifyError(t("about.reflowCache.openFailed"), {
				description: errorText(err),
			});
		});
	};

	const onClearScratch = () => {
		setScratchBusy(true);
		void plazaScratchClear()
			.then(async () => {
				notifySuccess(t("about.scratch.clearDone"));
				refreshScratchStats();
			})
			.catch((err) =>
				notifyError(t("about.scratch.clearFailed"), {
					description: errorText(err),
				}),
			)
			.finally(() => setScratchBusy(false));
	};

	return (
		<>
			<PageTitle
				title={t("about.title")}
				actions={
					<Button
						variant="outline"
						size="sm"
						onClick={() => openExternalUrl(GITHUB_REPO_URL)}
					>
						<Star data-icon="inline-start" className="star-twinkle" />
						{t("about.starGithub")}
					</Button>
				}
			/>
			<SettingsGroup>
				<div className="flex flex-wrap items-center justify-between gap-4 px-3.5 py-4">
					<div className="flex min-w-0 items-center gap-3">
						<img
							src={agenteroAppIcon}
							alt=""
							aria-hidden
							className="size-10 shrink-0 rounded-lg"
						/>
						<div className="min-w-0 space-y-0.5">
							<p className="font-semibold text-base text-foreground">
								Oncology Assistant
							</p>
							{version && (
								<p className="flex flex-wrap items-center gap-1.5 text-muted-foreground text-xs">
									<span>{t("about.version", { version })}</span>
								</p>
							)}
							<p
								role="status"
								className="text-xs text-muted-foreground empty:hidden"
							>
								{newVersion === null
									? t("about.update.upToDate")
									: newVersion &&
										t("about.update.available", { version: newVersion })}
							</p>
						</div>
					</div>
					<div className="flex flex-wrap items-center gap-2">
						{isTauri() && (
							<Button
								variant="outline"
								size="sm"
								disabled={checking}
								onClick={onCheckUpdate}
							>
								{checking ? (
									<LoaderCircle
										data-icon="inline-start"
										className="animate-spin"
										aria-hidden
									/>
								) : (
									<RefreshCw data-icon="inline-start" aria-hidden />
								)}
								{checking
									? t("about.update.checking")
									: t("about.update.check")}
							</Button>
						)}
						<Button
							variant={newVersion ? "default" : "outline"}
							size="sm"
							onClick={() =>
								openExternalUrl(getUpdateReleaseUrl(newVersion ?? undefined))
							}
						>
							<Download data-icon="inline-start" aria-hidden />
							{t("about.desktopDownloads")}
						</Button>
					</div>
				</div>
			</SettingsGroup>
			{isTauri() ? (
				<SettingsGroup>
					<SettingsRow
						label={
							<span className="inline-flex items-center gap-1.5">
								<FolderOpen
									className="size-3.5 shrink-0 text-muted-foreground"
									aria-hidden
								/>
								{t("about.logs.label")}
							</span>
						}
					>
						<div className="flex items-center gap-2">
							<Button variant="outline" size="sm" onClick={onOpenLogFolder}>
								{t("about.logs.open")}
							</Button>
							<Button
								variant="outline"
								size="sm"
								disabled={logsBusy}
								onClick={onClearLogs}
							>
								{logsBusy ? (
									<LoaderCircle
										data-icon="inline-start"
										className="animate-spin"
									/>
								) : null}
								{t("about.logs.clear")}
							</Button>
						</div>
					</SettingsRow>
					<SettingsRow
						label={
							<span className="inline-flex items-center gap-1.5">
								<Telescope
									className="size-3.5 shrink-0 text-muted-foreground"
									aria-hidden
								/>
								{t("about.scratch.label")}
							</span>
						}
					>
						<div className="flex items-center gap-2">
							{scratchStats?.bytes ? (
								<span className="text-muted-foreground text-xs tabular-nums">
									{t("about.scratch.summary", {
										papers: scratchStats.papers,
										size: `${(scratchStats.bytes / 1024 / 1024).toFixed(1)} MB`,
									})}
								</span>
							) : null}
							{/* Gate on bytes, not papers: failed parses leave an
							    orphaned paper.pdf (bytes > 0, papers == 0) that
							    must stay clearable. */}
							<Button
								variant="outline"
								size="sm"
								disabled={scratchBusy || !scratchStats?.bytes}
								onClick={onClearScratch}
							>
								{scratchBusy ? (
									<LoaderCircle
										data-icon="inline-start"
										className="animate-spin"
									/>
								) : null}
								{t("about.scratch.clear")}
							</Button>
						</div>
					</SettingsRow>
					<SettingsRow
						label={
							<span className="inline-flex items-center gap-1.5">
								<Languages
									className="size-3.5 shrink-0 text-muted-foreground"
									aria-hidden
								/>
								<HelpLabel
									label={t("about.reflowCache.label")}
									help={t("about.reflowCache.tip")}
								/>
							</span>
						}
						description={
							reflowUsage?.bytes
								? t("about.reflowCache.summary", {
										size: `${(reflowUsage.bytes / 1024 / 1024).toFixed(1)} MB`,
									})
								: undefined
						}
					>
						<div className="flex items-center gap-2">
							<Button
								variant="outline"
								size="sm"
								disabled={reflowBusy}
								onClick={onOpenReflowCacheFolder}
							>
								{t("about.reflowCache.open")}
							</Button>
							<Button
								variant="outline"
								size="sm"
								disabled={reflowBusy || !reflowUsage?.bytes}
								onClick={onClearReflowCache}
							>
								{reflowBusy ? (
									<LoaderCircle
										data-icon="inline-start"
										className="animate-spin"
									/>
								) : null}
								{t("about.reflowCache.clear")}
							</Button>
						</div>
					</SettingsRow>
				</SettingsGroup>
			) : null}
		</>
	);
}
