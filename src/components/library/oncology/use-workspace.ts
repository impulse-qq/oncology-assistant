import { useCallback, useEffect, useRef, useState } from "react";
import { errorText } from "@/lib/core/error";
import { matchesVault } from "@/lib/core/path";
import { profile } from "@/lib/paper/domains";
import { discover, load, persist } from "@/lib/paper/oncology/api";
import {
	dateKey,
	type Topic,
	type Workspace,
} from "@/lib/paper/oncology/workspace";
import { getVaultPath } from "@/lib/vault/store";

type Change = (state: Workspace) => Workspace;

export function useReadingWorkspace(vault: string) {
	const [state, setState] = useState<Workspace | null>(null);
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState("");
	const [today, setToday] = useState(dateKey);
	const [searching, setSearching] = useState<Topic | null>(null);
	const [failures, setFailures] = useState(new Map<string, string>());
	const [generation, reset] = useState(0);
	const active = useRef(false);
	const pending = useRef<Promise<boolean> | null>(null);
	const request = useRef<Topic | null>(null);
	const current = useRef<{ state: Workspace; revision: number } | null>(null);
	const tried = useRef(new Map<string, string>());
	const cancel = useCallback(() => {
		request.current = null;
		setSearching(null);
	}, []);
	useEffect(() => {
		let stale = false;
		if (generation > 0) tried.current.clear();
		active.current = true;
		current.current = null;
		setState(null);
		setBusy(false);
		setError("");
		setFailures(new Map());
		cancel();
		void load(vault)
			.then((result) => {
				if (stale) return;
				current.current = result;
				setState(result.state);
			})
			.catch((e) => {
				if (!stale) setError(errorText(e));
			});
		const clock = window.setInterval(() => setToday(dateKey()), 60000);
		return () => {
			clearInterval(clock);
			stale = true;
			active.current = false;
			request.current = null;
		};
	}, [vault, generation, cancel]);

	const run = useCallback(
		async (change: Change) => {
			const snapshot = current.current;
			if (
				pending.current ||
				!snapshot ||
				!matchesVault(vault, getVaultPath()) ||
				!active.current
			)
				return false;
			setBusy(true);
			setError("");
			const write = async () => {
				const next = change(snapshot.state);
				const revision = await persist(vault, snapshot.revision, next);
				if (!active.current || current.current !== snapshot) return false;
				current.current = { state: next, revision };
				setState(next);
				return true;
			};
			const operation = write().catch((e) => {
				if (active.current) setError(errorText(e));
				return false;
			});
			pending.current = operation;
			try {
				return await operation;
			} finally {
				pending.current = null;
				if (active.current) setBusy(false);
			}
		},
		[vault],
	);

	// Network waits never lock local editing. Merge into the latest committed
	// revision, preserving any notes, pins and review dates changed meanwhile.
	const refresh = useCallback(
		async (topic: Topic) => {
			if (
				request.current ||
				!current.current ||
				!active.current ||
				!profile(current.current.state.research?.domain).clinical
			)
				return;
			const ticket = { ...topic };
			request.current = ticket;
			tried.current.set(topic.id, dateKey());
			setSearching(topic);
			setFailures((previous) => {
				const next = new Map(previous);
				next.delete(topic.id);
				return next;
			});
			try {
				const apply = await discover(topic);
				while (pending.current) await pending.current;
				if (
					request.current !== ticket ||
					!current.current?.state.topics.some((t) => t.id === topic.id) ||
					!profile(current.current.state.research?.domain).clinical
				)
					return;
				await run(apply);
			} catch (e) {
				if (request.current === ticket) {
					setFailures((previous) =>
						new Map(previous).set(topic.id, errorText(e)),
					);
				}
			} finally {
				if (request.current === ticket) cancel();
			}
		},
		[run, cancel],
	);

	useEffect(() => {
		if (
			!state ||
			busy ||
			searching ||
			error ||
			!profile(state.research?.domain).clinical
		)
			return;
		const next = state.topics.find(
			(t) => t.enabled && t.last !== today && tried.current.get(t.id) !== today,
		);
		if (!next) return;
		const start = window.setTimeout(() => void refresh(next), 1500);
		return () => clearTimeout(start);
	}, [state, busy, searching, error, refresh, today]);
	return {
		state,
		busy,
		searching,
		error,
		today,
		failures,
		setError,
		run,
		refresh,
		cancel,
		reload: () => reset((n) => n + 1),
	};
}
