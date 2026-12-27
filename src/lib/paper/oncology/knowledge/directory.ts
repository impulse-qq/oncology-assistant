import { z } from "zod";

export const pmidSchema = z.string().regex(/^[1-9][0-9]{0,11}$/);
export const nctSchema = z.string().regex(/^NCT\d{8}$/);
export const digestSchema = z.string().regex(/^[a-f0-9]{64}$/);
const roles = z.enum(["RESULT", "BACKGROUND", "DERIVED"]);
export type RegistryRole = z.infer<typeof roles>;
const source = z
	.string()
	.max(4096)
	.regex(/^https:\/\/[^\s]+$/);
const unique = (rows: unknown[][]) =>
	new Set(rows.map((row) => JSON.stringify(row))).size === rows.length;

export const directorySchema = z
	.strictObject({
		format: z.enum(["trial-directory/example-v1", "trial-directory/v1"]),
		date_utc: z.iso.date(),
		sources: z.strictObject({
			registry: z.array(source).min(1).max(60),
			index: source,
		}),
		columns: z.strictObject({
			studies: z.tuple([z.literal("nct"), z.literal("acronym")]),
			registry: z.tuple([
				z.literal("nct"),
				z.literal("pmid"),
				z.literal("role"),
			]),
			index: z.tuple([z.literal("pmid"), z.literal("nct")]),
		}),
		studies: z
			.array(z.tuple([nctSchema, z.string().min(1).max(100).nullable()]))
			.min(1)
			.max(20000),
		registry: z.array(z.tuple([nctSchema, pmidSchema, roles])).max(80000),
		index: z.array(z.tuple([pmidSchema, nctSchema])).max(80000),
	})
	.refine((d) => {
		const studies = new Set(d.studies.map((s) => s[0]));
		return (
			studies.size === d.studies.length &&
			unique(d.registry) &&
			unique(d.index) &&
			d.registry.every(([id]) => studies.has(id)) &&
			d.index.every(([, id]) => studies.has(id))
		);
	});
export type Directory = z.infer<typeof directorySchema>;
const manifest = z.strictObject({
	version: z.literal(1),
	release: z.number().int().positive(),
	issued: z.iso.date(),
	sha256: digestSchema,
	scope: z.string().min(1).max(500),
	license: z.string().min(1).max(500),
	studies: z.number().int().positive(),
	registry: z.number().int().nonnegative(),
	index: z.number().int().nonnegative(),
	revoked: z.array(digestSchema).max(1000),
});
export const snapshotSchema = z
	.strictObject({
		directory: directorySchema,
		digest: digestSchema,
		signature: z.strictObject({ manifest, authority: digestSchema }).optional(),
	})
	.refine(({ directory, digest, signature }) => {
		if (!signature) return true;
		const m = signature.manifest;
		return (
			m.sha256 === digest &&
			m.index === directory.index.length &&
			m.registry === directory.registry.length &&
			m.studies === directory.studies.length &&
			!m.revoked.includes(digest) &&
			directory.date_utc <= m.issued
		);
	});
export type Snapshot = z.infer<typeof snapshotSchema>;

export const indexSchema = z.strictObject({
	pmid: pmidSchema,
	ncts: z.array(nctSchema).max(500),
	day: z.iso.date(),
});
export type TrialIndex = Omit<z.infer<typeof indexSchema>, "day">;
export type IndexEntry = z.infer<typeof indexSchema>;
export function updateIndexes(
	previous: IndexEntry[] = [],
	batch: TrialIndex[],
	day: string,
) {
	const items = new Map(previous.map((i) => [i.pmid, i]));
	for (const { pmid, ncts } of batch) {
		if (!pmidSchema.safeParse(pmid).success) continue;
		const prior = items.get(pmid);
		if (prior && prior.day > day) continue;
		const parsed = indexSchema.safeParse({
			pmid,
			ncts: [...new Set(ncts)].sort(),
			day,
		});
		if (!parsed.success) continue;
		items.delete(pmid);
		items.set(pmid, parsed.data);
	}
	return [...items.values()].slice(-20000);
}

const bytes = (value: string) => new TextEncoder().encode(value);
export async function digest(text: string) {
	return [...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes(text)))]
		.map((n) => n.toString(16).padStart(2, "0"))
		.join("");
}

export const directoryLimit = 4 * 1024 * 1024;
export async function localSnapshot(content: string): Promise<Snapshot> {
	if (bytes(content).length > directoryLimit)
		throw Error("Directory exceeds 4 MiB");
	const directory = directorySchema.parse(JSON.parse(content));
	return { directory, digest: await digest(content) };
}

function fromBase64(value: string) {
	return Uint8Array.from(atob(value), (c) => c.charCodeAt(0));
}

// The public key comes from the reader's administrator, never the response.
// Verify the exact bytes; clients do not have to agree on a JSON serializer.
export async function publishedSnapshot(
	message: unknown,
	publicKey: string,
	previous?: Snapshot,
): Promise<Snapshot> {
	const key = publicKey.replace(/\s/g, "");
	if (btoa(atob(key)) !== key) throw Error("Invalid signing key encoding");
	const envelope = z
		.strictObject({
			manifest: z.string().min(1).max(100000),
			content: z.string().min(1).max(directoryLimit),
			signature: z.string().min(1).max(128),
		})
		.parse(message);
	const signer = await crypto.subtle.importKey(
		"spki",
		fromBase64(key),
		{ name: "ECDSA", namedCurve: "P-256" },
		false,
		["verify"],
	);
	if (
		!(await crypto.subtle.verify(
			{ name: "ECDSA", hash: "SHA-256" },
			signer,
			fromBase64(envelope.signature),
			bytes(envelope.manifest),
		))
	)
		throw Error("Invalid directory signature");
	const verified = snapshotSchema.parse({
		...(await localSnapshot(envelope.content)),
		signature: {
			manifest: JSON.parse(envelope.manifest),
			authority: await digest(key),
		},
	});
	const before = previous?.signature;
	const after = verified.signature;
	if (
		before &&
		after &&
		before.authority === after.authority &&
		(before.manifest.release > after.manifest.release ||
			(before.manifest.release === after.manifest.release &&
				previous?.digest !== verified.digest) ||
			before.manifest.revoked.includes(verified.digest))
	)
		throw Error("Superseded directory");
	return verified;
}

// These observations remain with the receiving vault, even if the active
// directory is removed, replaced by a local file or restored from a backup.
export const releaseSchema = z.strictObject({
	authority: digestSchema,
	manifest,
});
type Cache = { catalog?: Snapshot; releases?: z.infer<typeof releaseSchema>[] };

export function observeRelease<T extends Cache>(data: T, next: Snapshot): T {
	const sig = next.signature;
	if (!sig) throw Error("Signed directory required");
	const prior = data.releases?.find((r) => r.authority === sig.authority);
	const m = sig.manifest;
	if (
		prior &&
		(m.release < prior.manifest.release ||
			(m.release === prior.manifest.release &&
				JSON.stringify(prior.manifest) !== JSON.stringify(m)) ||
			prior.manifest.revoked.some((id) => !m.revoked.includes(id)))
	)
		throw Error("Release conflict");
	const releases = [
		...(data.releases ?? []).filter((r) => r.authority !== sig.authority),
		sig,
	];
	const old = data.catalog;
	return {
		...data,
		releases,
		catalog: old && m.revoked.includes(old.digest) ? undefined : old,
	};
}
export function installCatalog<T extends Cache>(
	data: T,
	catalog?: Snapshot,
): T {
	const next = catalog?.signature ? observeRelease(data, catalog) : data;
	if (
		catalog &&
		next.releases?.some((r) => r.manifest.revoked.includes(catalog.digest))
	)
		throw Error("Revoked directory");
	return { ...next, catalog };
}
