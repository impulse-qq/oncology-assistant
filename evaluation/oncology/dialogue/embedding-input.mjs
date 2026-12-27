/** Writes licensed text into a private, local file. Never commit this output. */
import { writeFileSync } from "node:fs";
import { shelf } from "./shelf.mjs";

const [work, privateOutput] = process.argv.slice(2);
if (!work || !privateOutput)
	throw new Error("Expected XML directory and private output");
const { cases, papers, catalog } = shelf(work);
const passages = catalog.map(({ paper, text }) => ({ paper, text }));
writeFileSync(privateOutput, JSON.stringify({ cases, papers, passages }), {
	mode: 0o600,
	flag: "wx",
});
