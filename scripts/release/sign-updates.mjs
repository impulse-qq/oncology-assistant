import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const { version, plugins } = JSON.parse(
	readFileSync("src-tauri/tauri.conf.json", "utf8"),
);
const directory = resolve(process.argv[2]);
const cli = resolve("node_modules/.bin/tauri");
const assets = {
	"windows-x86_64-nsis": `Oncology-Assistant_${version}_x64-setup.exe`,
	"linux-x86_64-deb": `Oncology-Assistant_${version}_amd64.deb`,
	"linux-x86_64-appimage": `Oncology-Assistant-${version}-x86_64.AppImage`,
	"linux-x86_64-pacman": `oncology-assistant-bin-${version}-1-x86_64.pkg.tar.zst`,
};
const prefix = `https://github.com/impulse-qq/oncology-assistant/releases/download/v${version}`;
const platforms = {};
const work = mkdtempSync(join(tmpdir(), "oncology-sign-"));
try {
	const key = join(work, "key.pub");
	const sig = join(work, "signature");
	writeFileSync(key, Buffer.from(plugins.updater.pubkey, "base64"));
	for (const [target, name] of Object.entries(assets)) {
		const file = join(directory, name);
		execFileSync(cli, ["signer", "sign", "--app-version", version, file], {
			stdio: ["ignore", "ignore", "inherit"],
		});
		const signature = readFileSync(`${file}.sig`, "utf8").trim();
		rmSync(`${file}.sig`);
		const decoded = Buffer.from(signature, "base64");
		writeFileSync(sig, decoded);
		// Verify against the key shipped to clients, not a key derived from the secret.
		execFileSync("minisign", ["-Vm", file, "-p", key, "-x", sig], {
			env: { PATH: process.env.PATH },
		});
		if (!decoded.toString().split("\n")[2]?.endsWith(`\tversion:${version}`)) {
			throw new Error(`Missing signed version for ${name}`);
		}
		platforms[target] = { url: `${prefix}/${name}`, signature };
	}
	writeFileSync(
		join(directory, "latest.json"),
		JSON.stringify({ version, platforms }, null, 2),
		{ flag: "wx" },
	);
} finally {
	rmSync(work, { recursive: true, force: true });
}
