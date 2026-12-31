import { LibraryBig } from "lucide-react";
import { useMemo } from "react";
import { Button } from "@/components/ui/button";
import { libraryOverview } from "@/lib/paper/oncology/dialogue/library";
import { refKey } from "@/lib/paper/oncology/dialogue/notebook";
import { useDialogue, useLabels } from "./shared";

export function Overview() {
	const { controller, libraryTab, session, modelTopic, workspace } =
		useDialogue();
	const t = useLabels();
	const { shelf } = controller;
	const terms = workspace.research?.terms;
	const domain = workspace.research?.domain;
	const stats = useMemo(
		() => libraryOverview(shelf, terms, domain),
		[shelf, terms, domain],
	);
	const { count, pdf, abstracts, neither, earliest, latest, recent } = stats;
	return (
		<section className="kb-box kb-overview">
			<div className="kb-me">{session.overview}</div>
			<h3 role="status">{t("overview.total", { count })}</h3>
			{count > 0 && (
				<>
					<p>{t("overview.coverage", { pdf, abstracts, neither })}</p>
					{earliest && (
						<p>
							{t("overview.published", {
								range:
									earliest === latest ? earliest : [earliest, latest].join("–"),
							})}
						</p>
					)}
					{(["tags", "venues"] as const).map(
						(key) =>
							stats[key].length > 0 && (
								<div className="kb-meta" key={key}>
									<b>{t(`overview.${key}`)}</b>
									{stats[key].map(([name, n]) => (
										<span key={name}>
											{name} · {n}
										</span>
									))}
								</div>
							),
					)}
					{modelTopic && stats.topics.length > 0 && (
						<div className="kb-actions">
							<b>{t("overview.topics")}</b>
							{stats.topics.map(([name, n]) => (
								<Button
									key={name}
									variant="outline"
									size="sm"
									onClick={() => modelTopic(name)}
								>
									{name} · {n}
								</Button>
							))}
						</div>
					)}
					{recent.length > 0 && (
						<>
							<h3>{t("overview.recent")}</h3>
							{recent.map(({ ref, day }) => (
								<div className="kb-meta" key={refKey(ref)}>
									<time dateTime={day}>{day}</time>
									<button
										type="button"
										className="kb-link text-left"
										onClick={() => void controller.choose(ref)}
									>
										{ref.title}
									</button>
								</div>
							))}
						</>
					)}
					<small>{t("overview.scope")}</small>
				</>
			)}
			<div className="kb-actions">
				<Button size="sm" variant="outline" onClick={libraryTab}>
					<LibraryBig />
					{t("goLibrary")}
				</Button>
			</div>
		</section>
	);
}
