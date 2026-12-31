import { type PaperRef, type Source, sourceKey } from "../dialogue/notebook.ts";
import type { Shelf } from "../dialogue/shelf.ts";
import type { Reader } from "../dialogue/sources.ts";
import { verifyRelations } from "./connections.ts";
import { type Research, studyLinks } from "./state.ts";
import {
	applies,
	linkSignature,
	passageSignature,
	type Requirement,
} from "./tracking.ts";

export type RequiredPassage = { source: Source; required?: Requirement };
// A changed or missing revision invalidates only passages bound to it.
// A replacement never silently inherits a previous confirmation.
export async function unavailable(
	shelf: Shelf,
	data: Research,
	read: Reader,
	signal: AbortSignal,
	ocr: boolean,
	subject: PaperRef,
	claim: string,
	items: RequiredPassage[],
	verified?: Set<string>,
) {
	const passages = items.filter((p) => p.required);
	const blocked = new Set<string>();
	if (!passages.length) return blocked;
	const ids = new Set(
		passages.flatMap((p) => p.required?.links.map((l) => l.id) ?? []),
	);
	const links = new Map(
		studyLinks(data)
			.filter((r) => ids.has(r.id))
			.map((r) => [r.id, r]),
	);
	const live =
		verified ??
		(await verifyRelations(
			shelf,
			[...links.values()],
			read,
			signal,
			ocr,
			data,
		));
	for (const { source, required } of passages) {
		signal.throwIfAborted();
		if (
			!required ||
			!claim.trim() ||
			required.claim !== (await passageSignature(subject, claim, source))
		) {
			blocked.add(sourceKey(source));
			continue;
		}
		for (const { id, stamp } of required.links) {
			const link = links.get(id);
			if (
				!link ||
				!applies(link, subject, source) ||
				!live.has(id) ||
				stamp !== (await linkSignature(link))
			) {
				blocked.add(sourceKey(source));
				break;
			}
		}
	}
	return blocked;
}
