import { useTranslation } from "react-i18next";
import { readPages } from "@/lib/paper/oncology/api";
import {
	type Candidate,
	type Packet,
	type Proposal,
	type Run,
	sourceAt,
} from "@/lib/paper/oncology/knowledge/modeling/contract";
import type { Policy } from "@/lib/paper/oncology/knowledge/modeling/remote";
import type { ViewProps } from "../common";
import type { useRequest } from "../request";

export function useModel() {
	return useTranslation("oncology", { keyPrefix: "modeling" }).t;
}

export type Panel = {
	team?: { config: Policy; scope: string };
	loadPolicy: () => void;
	findJob: (id: string) => void;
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
	"USES_DATA",
	"MEASURED_BY",
	"ADDRESSES",
	"EVALUATED_ON",
	"TRAINED_ON",
	"USES_METHOD",
] as const;
export function predicateLabel(
	t: ReturnType<typeof useModel>,
	id: string,
	custom?: string,
) {
	const shape = fixed.find((key) => key === id);
	return shape ? t(`names.${shape}`) : (custom ?? id);
}
export function Label({ record, c }: { record: Run; c: Candidate }) {
	return (
		<RowLabel
			model={record.plan}
			row={c.row}
			doc={sourceAt(record.plan, c.unit).ref.title}
		/>
	);
}
export function RowLabel({
	model,
	row: r,
	doc,
}: {
	model: Pick<Packet, "nodes" | "shapes">;
	row: Proposal;
	doc: string;
}) {
	const t = useModel();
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
	const title = (id: string) => {
		if (/^D\d+$/.test(id)) return doc;
		if (id === "TERMINATED" || id === "MISSED") return t(`names.${id}`);
		return model.nodes.find((n) => n.id === id)?.name ?? id;
	};
	const predicate = predicateLabel(
		t,
		r.predicate,
		model.shapes.find((s) => s.id === r.predicate)?.name,
	);
	return (
		<>
			{title(r.subject)} → {predicate} → {title(r.object)}
		</>
	);
}
