/** Stage the two OCR language files at build time. Reader workers never fetch them. */
import { createHash } from "node:crypto";
import {
	existsSync,
	mkdirSync,
	readFileSync,
	renameSync,
	writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const output = join(root, "src-tauri/tessdata");
const { revision, sha256 } = JSON.parse(
	readFileSync(join(root, "resources/packaging/tessdata.json"), "utf8"),
);
const source = process.env.ONCOLOGY_TESSDATA_DIR;
const digest = (data) => createHash("sha256").update(data).digest("hex");
mkdirSync(output, { recursive: true });
for (const [name, expected] of Object.entries(sha256)) {
	const dest = join(output, name);
	if (existsSync(dest) && digest(readFileSync(dest)) === expected) continue;
	if (process.argv.includes("--verify"))
		throw new Error(`Missing or changed OCR file: ${name}`);
	let data;
	if (source) {
		data = readFileSync(join(source, name));
	} else {
		const url = `https://raw.githubusercontent.com/tesseract-ocr/tessdata_best/${revision}/${name}`;
		const response = await fetch(url, { signal: AbortSignal.timeout(120000) });
		if (!response.ok)
			throw new Error(`Failed to fetch ${name}: HTTP ${response.status}`);
		data = Buffer.from(await response.arrayBuffer());
	}
	if (digest(data) !== expected)
		throw new Error(`OCR checksum mismatch for ${name}`);
	const staging = `${dest}.${process.pid}.part`;
	writeFileSync(staging, data, { flag: "wx" });
	renameSync(staging, dest);
}
console.log("Verified English and Simplified Chinese offline OCR data");
