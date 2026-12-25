import { useCallback, useEffect, useRef, useState } from "react";
import { errorText } from "@/lib/core/error";
import { discover, load, persist } from "@/lib/paper/oncology/api";
import {
	dateKey,
	type Topic,
	type Workspace,
} from "@/lib/paper/oncology/workspace";
import { getVaultPath } from "@/lib/vault/store";

type Change = (state: Workspace) => Workspace | Promise<Workspace>;
export function useReadingWorkspace(vault: string) {
	const [state, setState] = useState<Workspace | null>(null);
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState("");
	const [generation, reset] = useState(0);
	const active = useRef(false);
	const pending = useRef(false);
	const cancelled = useRef(false);
	const current = useRef<{ state: Workspace; revision: number } | null>(null);
	const tried = useRef(new Map<string, string>());
	useEffect(() => {
		// Reload invalidates all outstanding reads before a fresh revision is adopted.
		let stale = false;
		if (generation > 0) tried.current.clear();
		active.current = true;
		current.current = null;
		setState(null);
		setError("");
		void load(vault)
			.then((result) => {
				if (stale) return;
				current.current = result;
				setState(result.state);
			})
			.catch((e) => {
				if (!stale) setError(errorText(e));
			});
		return () => {
			stale = true;
			active.current = false;
			cancelled.current = true;
		};
	}, [vault, generation]);

	const run = useCallback(
		async (change: Change) => {
			if (
				pending.current ||
				!current.current ||
				getVaultPath() !== vault ||
				!active.current
			)
				return false;
			pending.current = true;
			cancelled.current = false;
			setBusy(true);
			setError("");
			try {
				const { state: previous, revision } = current.current;
				const next = await change(previous);
				if (cancelled.current || !active.current || getVaultPath() !== vault)
					return false;
				const updated = await persist(vault, revision, next);
				if (!active.current) return false;
				current.current = { state: next, revision: updated };
				setState(next);
				return true;
			} catch (e) {
				if (active.current) setError(errorText(e));
				return false;
			} finally {
				pending.current = false;
				if (active.current) setBusy(false);
			}
		},
		[vault],
	);

	const refresh = useCallback(
		(topic: Topic) => {
			tried.current.set(topic.id, dateKey());
			return run((s) => discover(s, topic));
		},
		[run],
	);

	useEffect(() => {
		if (!state || busy || error) return;
		const tick = () => {
			const today = dateKey();
			const topic = state.topics.find(
				(t) =>
					t.enabled && t.last !== today && tried.current.get(t.id) !== today,
			);
			if (topic && !pending.current) void refresh(topic);
		};
		const start = window.setTimeout(tick, 1500);
		const interval = window.setInterval(tick, 60000);
		return () => {
			clearTimeout(start);
			clearInterval(interval);
		};
	}, [state, busy, error, refresh]);
	return {
		state,
		busy,
		error,
		setError,
		run,
		refresh,
		cancel: () => {
			cancelled.current = true;
		},
		reload: () => reset((n) => n + 1),
	};
}
