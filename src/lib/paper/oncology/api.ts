import { open, save } from "@tauri-apps/plugin-dialog";
import { readTextFile, stat, writeTextFile } from "@tauri-apps/plugin-fs";
import { type ClueScope, commands } from "@/generated/bindings";
import type { PaperLibraryRow } from "@/lib/paper/types";
import { callCommand } from "@/lib/platform/ipc";
import { type Segment, segment } from "./evidence";
import { directoryLimit, localSnapshot } from "./knowledge/directory";
import {
	completeWithAgent,
	type ReadingAgent,
	type ReadingProgress,
} from "./reading-agent";
import { trialNumbers } from "./trials";
import {
	collect,
	dateKey,
	decodeWorkspace,
	empty,
	encodeWorkspace,
	linked,
	type Paper,
	type Topic,
	type Workspace,
	windowStart,
} from "./workspace";

export async function load(vault: string) {
	const data = await callCommand(() => commands.oncologyLoad(vault));
	return {
		revision: data.revision,
		state: data.content === null ? empty() : decodeWorkspace(data.content),
	};
}
export function searchFiles(vault: string, scope: ClueScope, phrase: string) {
	return callCommand(() => commands.oncologyClues(vault, scope, phrase));
}
export async function persist(
	vault: string,
	revision: number,
	state: Workspace,
) {
	const content = encodeWorkspace(state);
	return callCommand(() => commands.oncologySave(vault, revision, content));
}
export async function discover(topic: Topic) {
	const end = dateKey(),
		start = windowStart(topic, end);
	const data = await callCommand(() =>
		commands.oncologyPubmed(topic.query, start, end),
	);
	return (state: Workspace) => collect(state, topic, start, end, data);
}
export async function exportText(
	name: string,
	ext: "md" | "json" | "csv" | "ttl",
	content: string,
) {
	const path = await save({
		defaultPath: `${name}-${dateKey()}.${ext}`,
		filters: [{ name: ext, extensions: [ext] }],
	});
	if (!path) return false;
	await writeTextFile(path, content);
	return true;
}
export function lookupIndexes(pmids: string[]) {
	return callCommand(() => commands.oncologyIndexes(pmids));
}

export async function selectDirectory() {
	const path = await open({
		multiple: false,
		directory: false,
		filters: [{ name: "JSON", extensions: ["json"] }],
	});
	if (!path) return;
	const info = await stat(path);
	if (!info.isFile || info.size > directoryLimit)
		throw Error("Select a directory up to 4 MiB");
	return localSnapshot(await readTextFile(path));
}

export async function selectBackup() {
	const file = await open({
		multiple: false,
		directory: false,
		filters: [{ name: "JSON", extensions: ["json"] }],
	});
	if (!file) return null;
	// Avoid loading an unbounded, user-selected file into the WebView. Allow
	// extra whitespace in backups written by earlier desktop previews.
	const info = await stat(file);
	if (!info.isFile || info.size > 64 * 1024 * 1024)
		throw new Error("Expected a workspace backup up to 64 MiB");
	return decodeWorkspace(await readTextFile(file));
}
export type Profile = {
	base: string;
	model: string;
	key: string;
	stored: boolean;
};
export type ReadingTarget = Profile | ReadingAgent;

export function setKey(base: string, secret: string | null) {
	return callCommand(() => commands.oncologyKey(base, secret));
}
/** null checks for a temporary key, an empty string clears it. */
export function sessionKey(base: string, secret: string | null) {
	return callCommand(() => commands.oncologySessionKey(base, secret));
}
export function complete(
	profile: ReadingTarget,
	input: string,
	signal?: AbortSignal,
	onProgress?: (phase: ReadingProgress) => void,
) {
	signal?.throwIfAborted();
	if ("agentId" in profile)
		return completeWithAgent(profile, input, signal, onProgress);
	return callCommand(() =>
		commands.oncologyComplete(
			profile.base,
			profile.model,
			profile.key,
			profile.stored,
			input,
		),
	);
}
export function readPages(vault: string, path: string, includeOcr: boolean) {
	return callCommand(() => commands.oncologyPages(vault, path, includeOcr));
}

export async function checkTrials(
	vault: string,
	p: Paper,
	library: PaperLibraryRow[],
) {
	const row = linked(p, library);
	const summary = p.summary || row?.abstract || "";
	if (!row?.has_pdf) return trialNumbers([], summary, false);
	// Keep available abstracts useful even when one PDF is encrypted or too
	// large. The result identifies that unreadable PDF in the table and export.
	const pages = await readPages(vault, row.path, false).catch(() => []);
	return trialNumbers(pages, summary, true);
}

export async function material(
	vault: string,
	p: Paper,
	library: PaperLibraryRow[],
	pdf: boolean,
	includeOcr = false,
): Promise<Segment[]> {
	const row = linked(p, library);
	if (pdf && row?.has_pdf) {
		const pages = await readPages(vault, row.path, includeOcr);
		if (pages.length)
			return pages.flatMap((page) =>
				segment(p.id, page.page, page.text, page.ocr),
			);
	}
	return segment(p.id, null, p.summary || row?.abstract || "");
}
