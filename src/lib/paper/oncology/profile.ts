import { z } from "zod";
import {
	readJsonStorage,
	removeStorageKey,
	writeJsonStorage,
} from "@/lib/platform/storage";
import { STORAGE_KEYS } from "@/lib/platform/storage-registry";
import type { Profile } from "./api";

// Explicitly allowlist the fields that may leave memory. Passwords are
// handled exclusively by the native credential-store commands.
const preferences = z.object({
	base: z
		.string()
		.trim()
		.max(2048)
		.refine((value) => {
			if (!URL.canParse(value) || /[?#]/.test(value)) return false;
			const url = new URL(value);
			return (
				!url.username &&
				!url.password &&
				(url.protocol === "https:" ||
					(url.protocol === "http:" &&
						["127.0.0.1", "localhost", "[::1]"].includes(url.hostname)))
			);
		}),
	model: z.string().trim().min(1).max(200),
	stored: z.boolean(),
});

export function loadProfile(): Profile {
	const parsed = preferences.safeParse(
		readJsonStorage(STORAGE_KEYS.oncologyService, null),
	);
	return {
		...(parsed.success ? parsed.data : { base: "", model: "", stored: false }),
		key: "",
	};
}

export function saveProfile(profile: Profile) {
	const parsed = preferences.safeParse(profile);
	return (
		parsed.success &&
		writeJsonStorage(STORAGE_KEYS.oncologyService, parsed.data)
	);
}

export function clearProfile() {
	removeStorageKey(STORAGE_KEYS.oncologyService);
	return loadProfile();
}
