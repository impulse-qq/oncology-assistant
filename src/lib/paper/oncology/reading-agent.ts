import i18n from "@/i18n";
import {
	type AgentListResponse,
	cancelAgentRun,
	runOnce,
	waitForAgentTerminal,
} from "@/lib/agent/api";
import { createLinkedAbortController } from "@/lib/lifecycle/scope";
import type { PaperReaderSettings } from "@/lib/settings/types";
import { resolveTranslateAgent } from "@/lib/translate/resolve-agent";
import { SYSTEM } from "./dialogue/model";

export type ReadingAgent = {
	agentId: string;
	name: string;
	modelId?: string;
};

// Resolve the recipient before preview. Never forward other registry fields
// (in particular an Agent's environment) or fall back during a failed send.
export function readingAgent(
	seat: PaperReaderSettings,
	registry: AgentListResponse | null,
): ReadingAgent | null {
	if (!registry?.enabled) return null;
	const { agentId, modelId } = resolveTranslateAgent(seat, registry);
	if (seat.agentId && seat.agentId !== agentId) return null;
	const agent = registry.agents.find((a) => a.id === agentId && a.available);
	return agent ? { agentId: agent.id, name: agent.name, modelId } : null;
}

export const READING_INSTRUCTIONS = `${SYSTEM} Do not use tools, files, or external sources. Respond with the requested JSON only.`;

export function readingAgentPrompt(input: string) {
	return `${READING_INSTRUCTIONS}\n\n${input}`;
}

export type ReadingProgress =
	| "starting"
	| "waiting"
	| "thinking"
	| "receiving"
	| "reconnecting";

const MAX_REPLY_BYTES = 2 * 1024 * 1024;

// Some Agents introduce the answer before a Markdown code block. Only unwrap
// a single block with no other JSON outside it. Callers still validate the
// entire payload and check every source against the confirmed selection.
function unwrapReply(content: string) {
	const parts = content.split("```", 4);
	if (parts.length !== 3 || /[{}[\]]/.test(parts[0] + parts[2])) return content;
	return parts[1].trim().replace(/^json\s*/i, "");
}

export async function completeWithAgent(
	agent: ReadingAgent,
	input: string,
	stop?: AbortSignal,
	onProgress?: (phase: ReadingProgress) => void,
) {
	const { controller, signal, dispose } = createLinkedAbortController(stop);
	const failed = i18n.t("oncology:agentFailed");
	let interrupted = failed;
	function interrupt(message: string) {
		if (signal.aborted) return;
		interrupted = message;
		controller.abort();
	}
	const timeout = setTimeout(
		() => interrupt(i18n.t("oncology:agentTimeout")),
		120_000,
	);
	const encoder = new TextEncoder();
	let streamed = "";
	let bytes = 0;
	let session: string | undefined;
	function cancel() {
		if (session) void cancelAgentRun(session).catch(() => undefined);
	}
	signal.addEventListener("abort", cancel, { once: true });
	try {
		const { result } = await waitForAgentTerminal(
			() =>
				runOnce({
					agentId: agent.agentId,
					modelId: agent.modelId,
					forceModel: !!agent.modelId,
					workflow: "reading",
					permissionMode: "restricted",
					personalPrompt: "",
					responseLanguage: "auto",
					hideFromChatHistory: true,
					prompt: readingAgentPrompt(input),
				}),
			{
				signal,
				abortedError: failed,
				fallbackError: failed,
				onAccepted(accepted) {
					session = accepted.sessionId;
					if (signal.aborted) cancel();
				},
				onStatus({ phase }) {
					if (phase === "waiting-model") onProgress?.("waiting");
					if (phase === "reconnecting") onProgress?.("reconnecting");
				},
				onStream({ kind, chunk }) {
					if (!chunk) return;
					if (kind === "thought") {
						onProgress?.("thinking");
						return;
					}
					if (kind !== undefined && kind !== "message") return;
					bytes += encoder.encode(chunk).length;
					if (bytes > MAX_REPLY_BYTES)
						return interrupt(i18n.t("oncology:modelTooLong"));
					streamed += chunk;
					onProgress?.("receiving");
				},
				onTool: () => interrupt(i18n.t("oncology:agentToolBlocked")),
			},
		);
		if (signal.aborted) throw new Error(interrupted);
		const reason = result.stopReason?.trim();
		if (reason && /^max_?tokens$/i.test(reason))
			throw new Error(i18n.t("oncology:modelTooLong"));
		if (reason && !/^(end_?turn|stop_?sequence)$/i.test(reason))
			throw new Error(failed);
		// Only a successful terminal event can release a streamed answer.
		// The snapshot normally repeats the chunks, so never concatenate both.
		const snapshot = result.content ?? "";
		if (encoder.encode(snapshot).length > MAX_REPLY_BYTES)
			throw new Error(i18n.t("oncology:modelTooLong"));
		const content = snapshot.trim() || streamed.trim();
		if (!content) throw new Error(i18n.t("oncology:agentEmpty"));
		return unwrapReply(content);
	} catch (error) {
		if (signal.aborted) throw new Error(interrupted);
		if (
			error instanceof Error &&
			error.message.includes("Reading model could not be confirmed")
		) {
			throw new Error(i18n.t("oncology:agentModelChanged"));
		}
		throw error;
	} finally {
		clearTimeout(timeout);
		signal.removeEventListener("abort", cancel);
		dispose();
	}
}
