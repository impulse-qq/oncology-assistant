import { useLayoutEffect, useRef, useState } from "react";
import { notifyError } from "@/lib/platform/notify";

// Detaching a view or replacing its inputs invalidates replies, including
// replies that raced cancellation in the native command.
export function useRequest(owner: unknown) {
	const [loading, setLoading] = useState(false);
	const job = useRef<AbortController | null>(null);
	useLayoutEffect(() => {
		if (owner === undefined) return;
		setLoading(false);
		return () => {
			job.current?.abort();
			job.current = null;
		};
	}, [owner]);
	async function perform(
		task: (signal: AbortSignal) => Promise<void>,
		error: string,
	) {
		if (job.current || owner === undefined) return;
		const control = new AbortController();
		job.current = control;
		setLoading(true);
		try {
			await task(control.signal);
		} catch {
			if (!control.signal.aborted) notifyError(error);
		} finally {
			if (job.current === control) {
				job.current = null;
				setLoading(false);
			}
		}
	}
	return { loading, perform, cancel: () => job.current?.abort() };
}
