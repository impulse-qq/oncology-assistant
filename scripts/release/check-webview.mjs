// Only used by check-windows.ps1 on a disposable runner, with an empty profile.
// Drive the actual installed Tauri window through WebView2's loopback test port.
import assert from "node:assert/strict";
import { on, once } from "node:events";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";

const port = Number(process.argv[2]);
assert.ok(Number.isInteger(port) && port > 0 && port <= 65535);
const host = `127.0.0.1:${port}`;
let page;
for (let i = 0; i < 60; i++) {
	try {
		const pages = await (
			await fetch(`http://${host}/json/list`, {
				signal: AbortSignal.timeout(2000),
			})
		).json();
		page = pages.find(
			(p) => p.type === "page" && new URL(p.url).hostname === "tauri.localhost",
		);
		if (page) break;
	} catch (error) {
		if (i === 59) throw error;
	}
	await wait(500);
}
assert.ok(page, "No Tauri page in the installed WebView2 runtime");
assert.equal(new URL(page.webSocketDebuggerUrl).host, host);
const socket = new WebSocket(page.webSocketDebuggerUrl);
let id = 0;
async function command(method, params) {
	const request = ++id;
	const events = on(socket, "message", { signal: AbortSignal.timeout(30000) });
	socket.send(JSON.stringify({ id: request, method, params }));
	for await (const [event] of events) {
		const message = JSON.parse(event.data);
		if (message.id !== request) continue;
		assert.ok(!message.error, message.error?.message);
		return message.result;
	}
	throw new Error(`No reply to ${method}`);
}

// Serialized and executed in the app's page. No project or user data is opened.
async function firstRun() {
	const find = (text) =>
		[...document.querySelectorAll("button")].find(
			(button) => button.textContent.trim() === text && button.offsetHeight > 0,
		);
	const until = async (condition, label) => {
		for (let i = 0; i < 80; i++) {
			if (condition()) return;
			await new Promise((resolve) => setTimeout(resolve, 100));
		}
		throw new Error(`Missing visible control: ${label}`);
	};
	await until(() => find("English") && find("简体中文"), "language choice");
	find("English").click();
	await until(() => find("Start setup"), "Start setup");
	find("简体中文").click();
	await until(() => find("开始设置"), "开始设置");
	return document.querySelector("h1")?.textContent.trim();
}

try {
	await once(socket, "open", { signal: AbortSignal.timeout(5000) });
	const result = await command("Runtime.evaluate", {
		expression: `(${firstRun.toString()})()`,
		awaitPromise: true,
		returnByValue: true,
	});
	assert.ok(
		!result.exceptionDetails,
		result.exceptionDetails?.exception?.description,
	);
	assert.equal(result.result.value, "欢迎使用 Oncology Assistant");
	console.log(
		"Welcome screen switched to English and back to Simplified Chinese",
	);
	if (process.env.GITHUB_REF === "refs/heads/build/desktop") {
		const shot = await command("Page.captureScreenshot", { format: "png" });
		writeFileSync(
			join(process.env.RUNNER_TEMP, "windows-welcome.png"),
			Buffer.from(shot.data, "base64"),
		);
	}
} finally {
	socket.close();
}
