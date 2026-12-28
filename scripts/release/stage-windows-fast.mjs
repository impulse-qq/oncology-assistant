// Mirror the Windows resource layout from Tauri's allowlist. Never upload
// target/release wholesale: it also contains build scripts and unrelated DLLs.
import {
	copyFileSync,
	globSync,
	mkdirSync,
	readFileSync,
	statSync,
} from "node:fs";
import { dirname, join } from "node:path";

const config = JSON.parse(readFileSync("src-tauri/tauri.conf.json", "utf8"));
const output = "windows-fast";
mkdirSync(output);
const exe = `${config.mainBinaryName}.exe`;
copyFileSync(join("target/release", exe), join(output, exe));
for (const resource of config.bundle.resources) {
	const pattern = resource === "cli" ? "cli/agentero-cli.exe" : resource;
	const files = globSync(pattern, { cwd: "src-tauri" }).filter((file) =>
		statSync(join("src-tauri", file)).isFile(),
	);
	if (!files.length) throw new Error(`Empty Windows resource: ${pattern}`);
	for (const file of files) {
		const dest = join(output, file);
		mkdirSync(dirname(dest), { recursive: true });
		copyFileSync(join("src-tauri", file), dest);
	}
}
