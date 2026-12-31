import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { buildShelf } from "@/lib/paper/oncology/dialogue/shelf";
import { acknowledge } from "@/lib/paper/oncology/knowledge/monitor";
import { revise } from "@/lib/paper/oncology/knowledge/state";
import { usePaperDomain } from "../domain-context";
import { Agenda } from "./agenda";
import type { DeskProps } from "./common";
import { Directory } from "./directory";
import { PersonalLinks } from "./links";
import { Modeling } from "./modeling/workbench";
import { Monitor } from "./monitor";
import { KnowledgeService } from "./service";
import { TermLibrary } from "./terms";
import "./desk.css";

const sections = [
	"links.tab",
	"modeling.title",
	"monitor.tab",
	"links.directory",
	"terms.tab",
	"team.title",
] as const;
export function ResearchDesk(props: DeskProps) {
	const { t } = useTranslation("oncology");
	const { state, library } = props;
	const { domain } = usePaperDomain();
	const [section, choose] = useState<(typeof sections)[number]>(
		props.modelSources?.length || props.modelTopic !== undefined
			? "modeling.title"
			: "links.tab",
	);
	const [inbox, review] = useState<"unchecked" | "unresolved">();
	const shelf = useMemo(() => buildShelf(state, library), [state, library]);
	return (
		<div className="oa-research oa-stack">
			<div className="oa-line">
				{sections
					.filter(
						(tab) =>
							domain.clinical ||
							(tab !== "links.directory" && tab !== "team.title"),
					)
					.map((tab) => (
						<Button
							type="button"
							size="sm"
							key={tab}
							variant={tab === section ? "default" : "outline"}
							aria-pressed={section === tab}
							onClick={() => {
								if (section !== tab) {
									review(undefined);
									choose(tab);
								}
							}}
						>
							{t(tab)}
						</Button>
					))}
			</div>
			{state.research?.restored && <p>{t("links.restored")}</p>}
			{section === "modeling.title" && (
				<Modeling {...props} shelf={shelf} inbox={inbox} />
			)}
			{section === "monitor.tab" && (
				<Monitor
					{...props}
					mark={(watch, item) =>
						void props.run((s) =>
							revise(s, (d) => acknowledge(d, watch, item.key, !item.read)),
						)
					}
				/>
			)}
			{domain.clinical && section === "team.title" && (
				<KnowledgeService {...props} shelf={shelf} />
			)}
			{section === "terms.tab" && <TermLibrary {...props} />}
			{domain.clinical && section === "links.directory" && (
				<Directory {...props} shelf={shelf} />
			)}
			{section === "links.tab" && (
				<Agenda
					desk={{ ...props, shelf }}
					open={(next) => {
						if (next === "team") choose("team.title");
						else if (next === "monitor") choose("monitor.tab");
						else {
							review(next);
							choose("modeling.title");
						}
					}}
				/>
			)}
			{domain.clinical && section === "links.tab" && (
				<PersonalLinks {...props} shelf={shelf} />
			)}
		</div>
	);
}
