import { z } from "zod";
import type { ReadingModelSettings } from "@/generated/bindings";
import { readJsonStorage, removeStorageKey } from "@/lib/platform/storage";
import { STORAGE_KEYS } from "@/lib/platform/storage-registry";

// Explicitly allowlist the fields that may leave memory. Passwords are
// handled exclusively by the native credential-store commands.
export const readingApi = z.object({
	base: z
		.string()
		.trim()
		.refine((value) => {
			if (
				new TextEncoder().encode(value).length > 2048 ||
				!URL.canParse(value) ||
				/[?#]/.test(value)
			)
				return false;
			const url = new URL(value);
			return (
				!url.username &&
				!url.password &&
				(url.protocol === "https:" ||
					(url.protocol === "http:" &&
						["127.0.0.1", "localhost", "[::1]"].includes(url.hostname)))
			);
		}),
	model: z
		.string()
		.trim()
		.min(1)
		.refine((s) => new TextEncoder().encode(s).length <= 200),
	stored: z.boolean(),
});

export const emptyReadingApi = { base: "", model: "", stored: false };

export function normalizeReadingModel(
	value: ReadingModelSettings | null | undefined,
) {
	if (value == null) return null;
	const api = readingApi.safeParse(value);
	return {
		useAgent: value.useAgent === true,
		...(api.success ? api.data : emptyReadingApi),
	};
}

export function legacyReadingModel(): ReadingModelSettings | null {
	const parsed = readingApi.safeParse(
		readJsonStorage(STORAGE_KEYS.oncologyService, null),
	);
	return parsed.success ? { useAgent: false, ...parsed.data } : null;
}

export function clearLegacyReadingModel() {
	removeStorageKey(STORAGE_KEYS.oncologyService);
}
