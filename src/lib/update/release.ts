/** The release list includes previews which GitHub's /latest redirect skips. */
export function getUpdateReleaseUrl(version?: string): string {
	const releases = "https://github.com/impulse-qq/oncology-assistant/releases";
	return version
		? `${releases}/tag/${encodeURIComponent(`v${version}`)}`
		: releases;
}
