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

export async function completeWithAgent(
	agent: ReadingAgent,
	input: string,
	stop?: AbortSignal,
) {
	const { controller, signal, dispose } = createLinkedAbortController(stop);
	const timeout = setTimeout(() => controller.abort(), 120_000);
	let session: string | undefined;
	function cancel() {
		if (session) void cancelAgentRun(session).catch(() => undefined);
	}
	signal.addEventListener("abort", cancel, { once: true });
	const failed = i18n.t("oncology:agentFailed");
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
				onTool: () => controller.abort(),
			},
		);
		if (
			signal.aborted ||
			(result.stopReason &&
				!/^(end_?turn|stop_?sequence)$/i.test(result.stopReason)) ||
			!result.content.trim() ||
			new TextEncoder().encode(result.content).length > 2 * 1024 * 1024
		)
			throw new Error(failed);
		return result.content;
	} catch (error) {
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
