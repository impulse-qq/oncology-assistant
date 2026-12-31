// Exercise the installed GUI executable's own PDF worker, including image-only OCR.
// Never accept the toolchain's PDFium or the developer's cache as a substitute.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
	existsSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	rmSync,
	statSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";

const executable = resolve(process.argv[2]);
const resources = resolve(process.argv[3]);
const windows = process.platform === "win32";
const model = JSON.parse(
	readFileSync(
		new URL("../../resources/packaging/tessdata.json", import.meta.url),
	),
);
for (const [name, expected] of Object.entries(model.sha256)) {
	const bytes = readFileSync(join(resources, "tessdata", name));
	assert.equal(
		createHash("sha256").update(bytes).digest("hex"),
		expected,
		name,
	);
}
for (const name of [
	"practice/reading-practice.pdf",
	"practice/scanned-reading.pdf",
	"practice/llm-orion.pdf",
	"practice/llm-vega.pdf",
	"pdfium/PDFium-NOTICES.txt",
	"notices/THIRD_PARTY.md",
	"notices/Agentero-LICENSE.txt",
	"notices/Tesseract-Data-LICENSE.txt",
	"dictionary/ECDICT-LICENSE.txt",
	"dictionary/AI-GLOSSARY-LICENSE.txt",
	"dictionary/AI-ENGINEERING-LICENSE.txt",
]) {
	assert.ok(statSync(join(resources, name)).size > 0, name);
}
const db = new DatabaseSync(join(resources, "dictionary/lexicon.sqlite"), {
	readOnly: true,
});
try {
	const row = db
		.prepare("SELECT COUNT(*) AS n FROM entries WHERE source = 'ecdict'")
		.get();
	assert.ok(row.n >= 700000, "Incomplete installed dictionary");
	assert.ok(
		db.prepare("SELECT 1 FROM entries WHERE lookup = 'attention'").get(),
	);
	console.log("Offline dictionary verified, ECDICT entries", row.n);
} finally {
	db.close();
}

function checkReader(program, kind) {
	const scratch = mkdtempSync(join(tmpdir(), "文献 Oncology Reader-"));
	// A regular file blocks both system language packs and LiteParse's
	// create-directory-then-download fallback. Only installed models can work.
	const blocked = join(scratch, "no-external-ocr");
	const env = {
		...process.env,
		LANG: "zh_CN.UTF-8",
		XDG_CONFIG_HOME: join(scratch, "config"),
		XDG_DATA_HOME: join(scratch, "data"),
		XDG_CACHE_HOME: join(scratch, "cache"),
		PDFIUM_LIB_PATH: scratch,
		TESSDATA_PREFIX: blocked,
		TESSERACT_RS_CACHE_DIR: blocked,
	};
	delete env.PDFIUM_INCLUDE_PATH;
	try {
		writeFileSync(blocked, "");
		for (const [name, marker] of Object.entries({
			"reading-practice": /READ-204/,
			"scanned-reading": /READ-204/,
			"llm-orion": /Orion-7B/,
			"llm-vega": /Vega-3B/,
		})) {
			const response = join(scratch, `${name}.json`);
			execFileSync(
				program,
				[
					"--agentero-internal-pdf-parse-worker",
					join(resources, "practice", `${name}.pdf`),
					response,
				],
				{ cwd: scratch, env, timeout: 120000, windowsHide: true },
			);
			const result = JSON.parse(readFileSync(response, "utf8"));
			assert.equal(result.status, "ok", result.message);
			assert.match(result.markdown, marker);
			if (name === "scanned-reading") {
				assert.match(result.markdown.replace(/\s/g, ""), /核对原文/);
				const index = join(env.XDG_CACHE_HOME, "oncology-assistant", "ocr");
				assert.ok(readdirSync(index).some((file) => file.endsWith(".bin")));
			}
			console.log(kind, "PDF extraction verified", name);
		}
	} finally {
		rmSync(scratch, { recursive: true, force: true });
	}
}

const helper = join(
	resources,
	"cli",
	windows ? "agentero-cli.exe" : "agentero-cli",
);
const pdfium = join(
	resources,
	"pdfium",
	windows ? "pdfium.dll" : "libpdfium.so",
);
assert.ok(existsSync(pdfium));
checkReader(executable, "Desktop");
checkReader(helper, "Helper");
execFileSync(
	process.execPath,
	["scripts/verify-packaged-cli.mjs", helper, pdfium],
	{
		stdio: "inherit",
		timeout: 180000,
	},
);
