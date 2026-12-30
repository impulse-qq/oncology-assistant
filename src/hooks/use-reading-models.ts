import { useEffect, useMemo, useReducer, useState } from "react";
import { events } from "@/generated/bindings";
import { useSettings } from "@/hooks/use-app-stores";
import { useTauriEvent } from "@/hooks/use-tauri-event";
import { type AgentListResponse, listAgents } from "@/lib/agent/api";
import { lifecycle } from "@/lib/lifecycle";
import type { Profile, ReadingTarget } from "@/lib/paper/oncology/api";
import {
	type ReadingAgent,
	readingAgent,
} from "@/lib/paper/oncology/reading-agent";
import { STORAGE_KEYS } from "@/lib/platform/storage-registry";
import { isTauri } from "@/lib/platform/tauri";
import { emptyReadingApi } from "@/lib/settings/reading-model";

type Agents = { reader: ReadingAgent | null; question: ReadingAgent | null };
export type ReadingModels = {
	reader: ReadingTarget | null;
	question: ReadingTarget | null;
	api: Profile;
	useAgent: boolean;
	loading: boolean;
};

// Probing an unrelated Agent must not invalidate a pending preview or request.
function useStableAgent(agent: ReadingAgent | null) {
	const { agentId, name, modelId } = agent ?? {};
	return useMemo(
		() => (agentId ? { agentId, name: name || agentId, modelId } : null),
		[agentId, name, modelId],
	);
}

// The two seats already belong to Settings → Agent. Resolve them without
// starting a CLI or a model request when the user is only reading a PDF.
export function useReadingModels(active = true): ReadingModels {
	const config = useSettings((s) => s.readingModel);
	const paperReader = useSettings((s) => s.paperReader);
	const pdfAsk = useSettings((s) => s.pdfAsk);
	const useAgent = config?.useAgent ?? true;
	const api = useMemo<Profile>(() => {
		const { base, model, stored } = config ?? emptyReadingApi;
		return { base, model, stored, key: "" };
	}, [config]);
	const [registry, setRegistry] = useState<AgentListResponse | null>();
	const [revision, refresh] = useReducer((n: number) => n + 1, 0);
	useTauriEvent(events.agentRegistryChanged, () => refresh());
	const [preference, reread] = useReducer((n: number) => n + 1, 0);
	useEffect(() => {
		if (!active || !useAgent) return;
		const changed = (e: StorageEvent) => {
			if (e.key === STORAGE_KEYS.agentModelPreference || !e.key) reread();
		};
		window.addEventListener("storage", changed);
		const off = lifecycle.on("agent:model-preference", () => reread());
		return () => {
			off();
			window.removeEventListener("storage", changed);
		};
	}, [active, useAgent]);
	// biome-ignore lint/correctness/useExhaustiveDependencies: a registry event invalidates the local snapshot.
	useEffect(() => {
		if (!active || !useAgent) {
			setRegistry(undefined);
			return;
		}
		let stale = false;
		async function resolve() {
			const next = isTauri() ? await listAgents().catch(() => null) : null;
			if (!stale) setRegistry(next);
		}
		void resolve();
		return () => {
			stale = true;
		};
	}, [active, useAgent, revision]);
	// biome-ignore lint/correctness/useExhaustiveDependencies: model preferences live in Web Storage.
	const agents = useMemo<Agents>(
		() => ({
			reader: readingAgent(paperReader, registry ?? null),
			question: readingAgent(pdfAsk, registry ?? null),
		}),
		[registry, paperReader, pdfAsk, preference],
	);
	const reader = useStableAgent(agents.reader);
	const question = useStableAgent(agents.question);
	const direct = api.base && api.model ? api : null;
	return {
		api,
		useAgent,
		loading: useAgent && registry === undefined,
		reader: useAgent ? reader : direct,
		question: useAgent ? question : direct,
	};
}
