import { Channel } from "@tauri-apps/api/core";
import {
	commands,
	type KnowledgeOp_Deserialize as Operation,
} from "@/generated/bindings";
import { requestJobCancel } from "@/lib/jobs/job-center";
import { callCommand } from "@/lib/platform/ipc";
import type { Profile } from "../api";
import { address, configured, type Service } from "./sharing";

export async function request(
	vault: string,
	service: Service,
	op: Operation,
	signal: AbortSignal,
): Promise<unknown> {
	const base = address(service.base);
	if (!base || (op.kind !== "catalog" && !configured(service)))
		throw Error("Invalid knowledge service");
	return JSON.parse(
		await job(signal, (channel) =>
			callCommand(() =>
				commands.oncologyKnowledge(
					vault,
					base,
					op.kind === "catalog" ? "" : service.library.trim(),
					op.kind === "catalog" ? "" : service.token.trim(),
					op,
					channel,
				),
			),
		),
	);
}

export function extract(
	vault: string,
	profile: Profile,
	input: string,
	signal: AbortSignal,
) {
	return job(signal, (channel) =>
		callCommand(() =>
			commands.oncologyExtract(
				vault,
				{
					base: profile.base,
					model: profile.model,
					sessionKey: profile.key,
					useKeyring: profile.stored,
					input,
				},
				channel,
			),
		),
	);
}

async function job(
	signal: AbortSignal,
	start: (channel: Channel<string>) => Promise<string | null>,
) {
	const channel = new Channel<string>();
	let id: string | undefined;
	const cancel = () => {
		if (id) requestJobCancel(id);
	};
	channel.onmessage = (value) => {
		id = value;
		if (signal.aborted) cancel();
	};
	signal.throwIfAborted();
	signal.addEventListener("abort", cancel, { once: true });
	try {
		const result = await start(channel);
		signal.throwIfAborted();
		if (result === null) throw new DOMException("Cancelled", "AbortError");
		return result;
	} finally {
		signal.removeEventListener("abort", cancel);
	}
}
