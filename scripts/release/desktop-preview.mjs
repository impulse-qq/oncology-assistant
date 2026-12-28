// Submit exactly HEAD to the desktop trial branch. Only wait for a run ID.
import { execFileSync } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";

const repo = "impulse-qq/oncology-assistant";
const args = new Set(process.argv.slice(2));
const fast = args.has("--fast");
const branch = fast ? "build/windows-fast" : "build/desktop";
const ref = `refs/heads/${branch}`;
const workflow = "release.yml";
const dashboard = `https://github.com/${repo}/actions/workflows/${workflow}`;
const downloads = fast
	? ["windows-fast-x64"]
	: [
			"installers-windows-x64",
			"installers-windows-standard-x64",
			"installers-linux-x64",
			"release-metadata",
		];

function command(program, args, timeout) {
	return execFileSync(program, args, {
		encoding: "utf8",
		stdio: ["inherit", "pipe", "inherit"],
		timeout,
	}).trim();
}

function api(path, timeout = 15_000) {
	return JSON.parse(
		command("gh", ["api", `repos/${repo}/actions/${path}`], timeout),
	);
}

function lookup(sha, timeout, pushOnly = false) {
	const query = new URLSearchParams({ branch, head_sha: sha, per_page: "5" });
	if (pushOnly) query.set("event", "push");
	const { workflow_runs: runs } = api(
		`workflows/${workflow}/runs?${query}`,
		timeout,
	);
	return runs.find(
		(run) =>
			run.id &&
			run.html_url &&
			run.head_sha === sha &&
			run.head_branch === branch &&
			(run.event === "push" ||
				(!pushOnly && run.event === "workflow_dispatch")),
	);
}

function report(run, showLinks = false) {
	const status = `#${run.id} · ${run.conclusion ?? run.status}`;
	console.log(showLinks ? `${status} · ${run.html_url}` : status);
	if (run.status !== "completed") return;
	if (run.conclusion === "success") {
		const { artifacts } = api(`runs/${run.id}/artifacts`);
		const available = new Map(
			artifacts.filter((a) => !a.expired).map((a) => [a.name, a.id]),
		);
		if (downloads.every((name) => available.has(name))) {
			if (!showLinks) return;
			for (const name of downloads) {
				console.log(
					`${name} · ${run.html_url}/artifacts/${available.get(name)}`,
				);
			}
			return;
		}
		console.error("该次运行的试用包已过期或不完整。");
	}
	throw new Error(
		`如需重打当前云端分支，请运行 gh workflow run ${workflow} --repo ${repo} --ref ${branch} -f publish=false`,
	);
}

async function main() {
	if (
		args.size !== process.argv.length - 2 ||
		[...args].some((arg) => !["--fast", "--status"].includes(arg))
	) {
		throw new Error("pnpm desktop:preview [--fast] [--status]");
	}
	const sha = command("git", ["rev-parse", "--verify", "HEAD^{commit}"]);
	console.log(`${repo} · ${branch} · ${sha}`);
	if (args.has("--status")) {
		const previous = lookup(sha);
		if (!previous) throw new Error(`此提交暂无试打包记录。\n${dashboard}`);
		return report(previous, true);
	}
	const origin = command("git", [
		"remote",
		"get-url",
		"--push",
		"--all",
		"origin",
	]);
	if (
		![
			`git@github.com:${repo}`,
			`https://github.com/${repo}`,
			`ssh://git@github.com/${repo}`,
		].includes(origin.replace(/\.git$/, ""))
	) {
		throw new Error(`请核对 origin 的唯一推送地址是否指向 ${repo}。`);
	}
	if (command("git", ["status", "--porcelain"])) {
		console.warn("只打包已提交的 HEAD。工作区和暂存区的未提交改动不会上传。");
	}
	// Check Actions access and distinguish a new push from an older run.
	const previous = lookup(sha);
	const result = command("git", [
		"push",
		"--porcelain",
		"--no-follow-tags",
		"origin",
		`${sha}:${ref}`,
	]);
	const unchanged = result.split("\n").some((line) => line.startsWith("=\t"));
	if (unchanged && previous) {
		console.log("云端分支已是此提交，复用已有运行。");
		return report(previous);
	}

	console.log(
		`云端已收到提交。稍后可用 pnpm desktop:preview${fast ? " --fast" : ""} --status 查询。`,
	);
	const deadline = Date.now() + 20_000;
	while (Date.now() < deadline) {
		let run;
		try {
			run = lookup(sha, Math.max(1, deadline - Date.now()), true);
		} catch (error) {
			// Only retry the read, never the push. gh prints API errors to stderr.
			if (error.status !== 1 && error.code !== "ETIMEDOUT") throw error;
		}
		if (run && run.id !== previous?.id) return report(run);
		if (Date.now() < deadline)
			await delay(Math.min(2_000, deadline - Date.now()));
	}
	throw new Error("尚未确认运行编号，请稍后查询状态。");
}

main().catch((error) => {
	console.error(error.message);
	process.exitCode = 1;
});
