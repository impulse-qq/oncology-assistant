import { useTranslation } from "react-i18next";
import { readPages } from "@/lib/paper/oncology/api";
import {
	type Candidate,
	type Run,
	sourceAt,
} from "@/lib/paper/oncology/knowledge/modeling/contract";
import type { ViewProps } from "../common";
import type { useRequest } from "../request";

export function useModel() {
	return useTranslation("oncology", { keyPrefix: "modeling" }).t;
}

export type Panel = {
	desk: ViewProps;
	ocr: boolean;
	perform: ReturnType<typeof useRequest>["perform"];
};
export function access(desk: ViewProps, ocr: boolean, signal: AbortSignal) {
	return {
		shelf: desk.shelf,
		ocr,
		signal,
		read: (path: string, withOcr: boolean) =>
			readPages(desk.vault, path, withOcr),
	};
}

const fixed = [
	"MENTIONS",
	"REPORTS",
	"EVALUATED",
	"INCLUDES",
	"PRIMARY_RESULT",
	"PROJECT_STATUS",
] as const;
export function Label({ record, c }: { record: Run; c: Candidate }) {
	const t = useModel();
	const r = c.row;
	if (r.kind === "concept")
		return (
			<>
				{t(`names.${r.type}`)} · {r.name}
				{r.alias && ` · ${r.alias}`}
			</>
		);
	if (r.kind === "predicate")
		return (
			<>
				{t(`names.${r.from}`)} → {r.name} → {t(`names.${r.to}`)}
			</>
		);
	const shape = fixed.find((id) => id === r.predicate);
	const title = (id: string) => {
		if (/^D\d+$/.test(id)) return sourceAt(record.plan, c.unit).ref.title;
		if (id === "TERMINATED" || id === "MISSED") return t(`names.${id}`);
		return record.plan.nodes.find((n) => n.id === id)?.name ?? id;
	};
	const predicate = shape
		? t(`names.${shape}`)
		: record.plan.shapes.find((s) => s.id === r.predicate)?.name;
	return (
		<>
			{title(r.subject)} → {predicate} → {title(r.object)}
		</>
	);
}
