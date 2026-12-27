import { useState } from "react";
import { Button } from "@/components/ui/button";
import { refKey, sourceKey } from "@/lib/paper/oncology/dialogue/notebook";
import type { Thread } from "@/lib/paper/oncology/dialogue/session";
import {
	type Analysis,
	associationSchema,
	type RelationKind,
	type ReportRole,
	relationKinds,
	reportRoles,
	studyRelation,
} from "@/lib/paper/oncology/knowledge/relations";
import { useLinks } from "../knowledge/common";
import { useDialogue } from "./shared";

const initial: Analysis = {
	arm: "",
	comparison: "",
	population: "",
	unit: "",
	timepoint: "",
	endpoint: "",
};

export function AnalysisFields({
	value,
	onChange,
}: {
	value: Analysis;
	onChange: (v: Analysis) => void;
}) {
	const t = useLinks();
	return (
		<details>
			<summary>{t("analysis")}</summary>
			<p>{t("fields")}</p>
			<div className="oa-pair">
				{(
					[
						"population",
						"analysisSet",
						"denominator",
						"arm",
						"comparison",
						"unit",
						"timepoint",
						"endpoint",
					] as const
				).map((k) => (
					<label key={k}>
						{t(`analysisField.${k}`)}
						<input
							type={k === "denominator" ? "number" : "text"}
							min={1}
							maxLength={k === "unit" ? 60 : k === "timepoint" ? 120 : 240}
							value={value[k] ?? ""}
							onChange={(e) =>
								onChange({
									...value,
									[k]:
										k === "denominator"
											? e.target.value === ""
												? undefined
												: e.target.valueAsNumber
											: e.target.value,
								})
							}
						/>
					</label>
				))}
			</div>
		</details>
	);
}

export function AssociationForm({ thread }: { thread: Thread }) {
	const { controller } = useDialogue();
	const t = useLinks();
	const picked = thread.picked.filter((p) => p.status === "current");
	const [kind, setKind] = useState<RelationKind>("REPORTS");
	const [role, setRole] = useState<ReportRole>("other");
	const [origin, setOrigin] = useState("");
	const [target, setTarget] = useState("");
	const [study, setStudy] = useState("");
	const [reason, setReason] = useState("");
	const [selection, setSelection] = useState<string[]>([]);
	const [analysis, setAnalysis] = useState(initial);
	const refs = new Map(
		[thread.subject, ...picked.map((p) => p.source.ref)].map((r) => [
			refKey(r),
			r,
		]),
	);
	const from = refs.get(origin) || picked[0]?.source.ref || thread.subject;
	const targets = [...refs.values()].filter((r) => refKey(r) !== refKey(from));
	const to = studyRelation(kind)
		? undefined
		: (targets.find((r) => refKey(r) === target) ?? targets[0]);
	const evidence = picked
		.map((p) => p.source)
		.filter(
			(s) =>
				refKey(s.ref) === refKey(from) || (to && refKey(s.ref) === refKey(to)),
		);
	const draft = {
		kind,
		from,
		study: studyRelation(kind) ? study.trim().toUpperCase() : undefined,
		to,
		reason,
		role: kind === "REPORTS" ? role : undefined,
		analysis:
			kind === "REPORTS" && Object.values(analysis).some(Boolean)
				? analysis
				: undefined,
		evidence: evidence.filter((s) => selection.includes(sourceKey(s))),
	};
	const valid = associationSchema.safeParse(draft).success;
	if (!picked.length) return null;
	return (
		<details className="kb-box oa-link-form">
			<summary>{t("manual")}</summary>
			<div className="oa-stack mt-3">
				<p>{t("require")}</p>
				<label>
					{t("paper")}
					<select
						value={refKey(from)}
						onChange={(e) => {
							setOrigin(e.target.value);
							setSelection([]);
						}}
					>
						{[...refs.values()].map((ref) => (
							<option key={refKey(ref)} value={refKey(ref)}>
								{ref.title}
							</option>
						))}
					</select>
				</label>
				<div className="oa-pair">
					<label>
						{t("relation")}
						<select
							value={kind}
							onChange={(e) => setKind(e.target.value as RelationKind)}
						>
							{relationKinds.map((k) => (
								<option key={k} value={k}>
									{t(`kind.${k}`)}
								</option>
							))}
						</select>
					</label>
					{studyRelation(kind) ? (
						<label>
							{t("study")}
							<input
								placeholder="NCT00000000 / ST-102"
								value={study}
								maxLength={48}
								onChange={(e) => setStudy(e.target.value)}
							/>
						</label>
					) : (
						<label>
							{t("target")}
							<select
								value={to ? refKey(to) : ""}
								onChange={(e) => setTarget(e.target.value)}
							>
								{targets.map((ref) => (
									<option key={refKey(ref)} value={refKey(ref)}>
										{ref.title}
									</option>
								))}
							</select>
						</label>
					)}
				</div>
				{kind === "REPORTS" && (
					<>
						<label>
							{t("role")}
							<select
								value={role}
								onChange={(e) => setRole(e.target.value as ReportRole)}
							>
								{reportRoles.map((k) => (
									<option key={k} value={k}>
										{t(`roles.${k}`)}
									</option>
								))}
							</select>
						</label>
						<AnalysisFields value={analysis} onChange={setAnalysis} />
					</>
				)}
				<b>{t("readSource")}</b>
				{evidence.map((s) => {
					const id = sourceKey(s);
					return (
						<label key={id} className="oa-pick">
							<input
								type="checkbox"
								checked={selection.includes(id)}
								onChange={(e) =>
									setSelection(
										e.target.checked
											? [...selection, id]
											: selection.filter((x) => x !== id),
									)
								}
							/>
							<span>
								<b>{s.ref.title}</b> · {s.quote}
							</span>
						</label>
					);
				})}
				<label>
					{t("reason")}
					<textarea
						maxLength={1000}
						rows={2}
						value={reason}
						onChange={(e) => setReason(e.target.value)}
					/>
				</label>
				<Button
					disabled={!valid}
					size="sm"
					onClick={() => void controller.saveLink(draft)}
				>
					{t("save")}
				</Button>
			</div>
		</details>
	);
}
