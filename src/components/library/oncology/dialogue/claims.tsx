import { Network } from "lucide-react";
import { useState } from "react";
import type { ClaimResult } from "@/lib/paper/oncology/knowledge/claims";
import type { Entity } from "@/lib/paper/oncology/knowledge/modeling/query";
import { useLinks } from "../knowledge/common";
import { AnalysisFields } from "../knowledge/modeling/review";
import { predicateLabel, useModel } from "../knowledge/modeling/shared";
import { Location } from "./excerpts";
import { More, useLabels } from "./shared";

function EntityName({ entity }: { entity: Entity }) {
	const t = useModel();
	if (entity.key === "MISSED" || entity.key === "TERMINATED")
		return t(`names.${entity.key}`);
	return (
		<>
			{entity.name}
			{!!entity.aliases?.length && (
				<small> ({entity.aliases.join(" / ")})</small>
			)}
		</>
	);
}

export function ReviewedClaims({ result }: { result: ClaimResult }) {
	const t = useLabels();
	const model = useModel();
	const links = useLinks();
	const [limit, setLimit] = useState(3);
	const { claims, partial, unchecked } = result;
	const identities = new Map<string, string>();
	const ambiguous = claims.some(({ subject, object }) =>
		[subject, object].some(({ name, key }) => {
			const other = identities.get(name);
			identities.set(name, key);
			return other !== undefined && other !== key;
		}),
	);
	return (
		<section className="kb-box kb-reviewed oa-stack">
			<div className="oa-line">
				<Network size={16} />
				<b>{t("reviewedClaims", { n: claims.length })}</b>
			</div>
			{ambiguous && <p className="kb-warning">{t("distinctClaims")}</p>}
			{claims.slice(0, limit).map((item) => (
				<article className="kb-lead" key={item.id}>
					<strong>
						<EntityName entity={item.subject} /> →{" "}
						{predicateLabel(model, item.predicate, item.predicateName)} →{" "}
						<EntityName entity={item.object} />
					</strong>
					{item.role && <div>{links(`roles.${item.role}`)}</div>}
					{item.analysis && <AnalysisFields analysis={item.analysis} />}
					<blockquote>{item.span}</blockquote>
					<div className="kb-meta">{item.source.ref.title}</div>
					<Location source={item.source} span={item.span} />
				</article>
			))}
			<More
				limit={limit}
				total={claims.length}
				grow={() => setLimit(limit + 5)}
			/>
			{unchecked > 0 && (
				<p className="kb-warning">{t("uncheckedClaims", { n: unchecked })}</p>
			)}
			{partial && <small>{t("partialClaims")}</small>}
		</section>
	);
}
