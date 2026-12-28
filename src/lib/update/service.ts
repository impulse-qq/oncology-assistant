import { getBundleType, getVersion } from "@tauri-apps/api/app";
import { Channel, Resource } from "@tauri-apps/api/core";
import { createStore } from "zustand/vanilla";
import type { AppUpdate_Serialize, UpdateProgress } from "@/generated/bindings";
import i18n from "@/i18n";
import { errorText } from "@/lib/core/error";
import { logger } from "@/lib/platform/logger";
import { notifyError } from "@/lib/platform/notify";
import { isTauri } from "@/lib/platform/tauri";
import { ensureSettingsLoaded } from "@/lib/settings/store";
import { notifyReleaseDownloadError } from "@/lib/shell/download-error";
import { checkDesktopRelease } from "@/lib/update/release";
import type { UpdateSnapshot } from "@/lib/update/types";

const UNSUPPORTED: UpdateSnapshot = { phase: "unsupported" };

export const updateStore = createStore<{ snapshot: UpdateSnapshot }>(() => ({
	snapshot: isTauri() ? { phase: "idle" } : UNSUPPORTED,
}));
let availableUpdate: AppUpdate_Serialize | null = null;
let checkPromise: Promise<UpdateSnapshot> | null = null;
let installPromise: Promise<UpdateSnapshot> | null = null;

/**
 * Settings → General → network proxy, which the updater plugin would otherwise
 * ignore: it ships its own reqwest client instead of Host `network::client_builder`.
 * When the app proxy is off, fall back to the OS system proxy detected by the
 * Host (Windows "Internet Settings") — same fallback Host requests use.
 */
async function resolveProxyUrl(): Promise<string | undefined> {
	const settings = await ensureSettingsLoaded();
	let url: string | undefined;
	if (settings.networkProxyEnabled) {
		url = settings.networkProxyUrl.trim() || undefined;
	} else {
		try {
			const { callCommand } = await import("@/lib/platform/ipc");
			const { commands } = await import("@/generated/bindings");
			url =
				(await callCommand(() => commands.networkSystemProxy())) ?? undefined;
		} catch {
			url = undefined;
		}
	}
	if (!url) return undefined;
	// The plugin's client has no SOCKS support, so forwarding such a URL would
	// fail every check — even where a direct connection still works.
	if (!/^https?:\/\//i.test(url)) {
		logger.warn(`updater_check proxy_unsupported scheme=${url.split(":")[0]}`);
		return undefined;
	}
	return url;
}

function emit(next: UpdateSnapshot): UpdateSnapshot {
	updateStore.setState({ snapshot: next });
	return next;
}

export function getUpdateSnapshot(): UpdateSnapshot {
	return { ...updateStore.getState().snapshot };
}

export function subscribeUpdate(
	listener: (next: UpdateSnapshot) => void,
): () => void {
	return updateStore.subscribe((state) => listener(state.snapshot));
}

export async function checkForUpdate(): Promise<UpdateSnapshot> {
	if (!isTauri()) return emit(UNSUPPORTED);
	if (installPromise) return installPromise;
	if (checkPromise) return checkPromise;
	checkPromise = (async () => {
		emit({ phase: "checking" });
		try {
			if (availableUpdate) {
				await new Resource(availableUpdate.rid).close().catch(() => {});
				availableUpdate = null;
			}
			const bundle = await getBundleType().catch(() => null);
			if (!bundle || !["nsis", "appimage", "deb", "pacman"].includes(bundle)) {
				const version = await checkDesktopRelease(await getVersion());
				return version
					? emit({ phase: "manual", availableVersion: version })
					: emit({ phase: "up-to-date" });
			}
			const { callCommand } = await import("@/lib/platform/ipc");
			const { commands } = await import("@/generated/bindings");
			const proxy = await resolveProxyUrl();
			const update = await callCommand(() =>
				commands.appUpdateCheck(proxy ?? null, false),
			);
			if (!update) return emit({ phase: "up-to-date" });
			availableUpdate = update;
			return emit({
				phase: "available",
				currentVersion: update.currentVersion,
				availableVersion: update.version,
				notes: update.body ?? undefined,
			});
		} catch (error) {
			logger.warn("updater_check failed", { error: errorText(error) });
			notifyError(i18n.t("settings:about.update.checkFailed"));
			return emit({ phase: "error", errorOperation: "check" });
		} finally {
			checkPromise = null;
		}
	})();
	return checkPromise;
}

export async function installAvailableUpdate(): Promise<UpdateSnapshot> {
	if (installPromise) return installPromise;
	if (checkPromise || !availableUpdate) return getUpdateSnapshot();
	const update = availableUpdate;
	availableUpdate = null;
	installPromise = (async () => {
		const release = {
			currentVersion: update.currentVersion,
			availableVersion: update.version,
		};
		emit({ ...release, phase: "downloading", downloadedBytes: 0 });
		try {
			const { callCommand } = await import("@/lib/platform/ipc");
			const { commands } = await import("@/generated/bindings");
			const progress = new Channel<UpdateProgress>();
			progress.onmessage = ({ installing, downloaded, total }) => {
				if (getUpdateSnapshot().phase === "downloading") {
					emit({
						...release,
						phase: installing ? "installing" : "downloading",
						downloadedBytes: downloaded,
						totalBytes: total ?? undefined,
					});
				}
			};
			await callCommand(() => commands.appUpdateInstall(update.rid, progress));
			return emit({ ...release, phase: "installing" });
		} catch (error) {
			logger.error("updater_install failed", {
				version: update.version,
				error: errorText(error),
			});
			notifyReleaseDownloadError(
				i18n.t("settings:about.update.installFailed"),
				error,
			);
			return emit({ ...release, phase: "error", errorOperation: "install" });
		} finally {
			installPromise = null;
		}
	})();
	return installPromise;
}
