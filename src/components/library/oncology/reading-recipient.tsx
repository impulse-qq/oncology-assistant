import { Bot, Cable } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import type { ReadingTarget } from "@/lib/paper/oncology/api";
import { openSettingsWindow } from "@/lib/shell/settings-window";

export function ReadingRecipient({
	target,
	useAgent,
	loading,
}: {
	target: ReadingTarget | null;
	useAgent?: boolean;
	loading?: boolean;
}) {
	const { t } = useTranslation("oncology");
	if (loading) return <small role="status">{t("loading")}</small>;
	const agent = target && "agentId" in target;
	return (
		<div className="oa-line">
			{target ? (
				<>
					{agent ? <Bot size={16} /> : <Cable size={16} />}
					<strong className="min-w-0 flex-1 wrap-anywhere text-sm">
						{agent
							? t("agentRecipient", {
									name: target.name,
									model: target.modelId || t("agentDefaultModel"),
								})
							: `${target.model} · ${target.base}`}
					</strong>
				</>
			) : (
				<span className="min-w-40 flex-1 text-sm" role="status">
					{t(useAgent ? "needAgent" : "needModel")}
				</span>
			)}
			<Button
				size="sm"
				variant={target ? "ghost" : "outline"}
				onClick={() => openSettingsWindow("reading")}
			>
				{t(target ? "modelSettings" : "configureModel")}
			</Button>
		</div>
	);
}
