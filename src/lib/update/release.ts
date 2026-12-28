const repository = "impulse-qq/oncology-assistant";

/** The release list includes previews which GitHub's /latest redirect skips. */
export function getUpdateReleaseUrl(version?: string): string {
	const releases = `https://github.com/${repository}/releases`;
	return version
		? `${releases}/tag/${encodeURIComponent(`v${version}`)}`
		: releases;
}

export function compareVersions(a: string, b: string): number {
	const left = a.split(".").map((part) => Number.parseInt(part, 10) || 0);
	const right = b.split(".").map((part) => Number.parseInt(part, 10) || 0);
	for (let i = 0; i < Math.max(left.length, right.length); i++) {
		const diff = (left[i] ?? 0) - (right[i] ?? 0);
		if (diff !== 0) return diff;
	}
	return 0;
}

// Desktop releases are published as vX.Y.Z and marked Latest by publish.sh.
export async function checkDesktopRelease(
	current: string,
): Promise<string | null> {
	const response = await fetch(
		`https://api.github.com/repos/${repository}/releases/latest`,
		{ cache: "no-store", signal: AbortSignal.timeout(15_000) },
	);
	if (!response.ok) throw new Error(`GitHub Releases: HTTP ${response.status}`);
	const { tag_name: tag } = await response.json();
	const version =
		typeof tag === "string" ? /^v(\d+\.\d+\.\d+)$/.exec(tag)?.[1] : undefined;
	if (!version) throw new Error("Invalid desktop release tag");
	return compareVersions(version, current) > 0 ? version : null;
}
