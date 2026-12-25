import { useTranslation } from "react-i18next";
import agenteroAppIcon from "@/assets/oncology.svg";
import { Button } from "@/components/ui/button";
import { patchSettings } from "@/lib/settings/store";

export function WelcomeStep() {
	const { t, i18n } = useTranslation("onboarding");

	return (
		<div className="flex flex-col items-center gap-5 text-center">
			<div className="flex gap-1">
				{(["zh-CN", "en"] as const).map((locale) => (
					<Button
						type="button"
						size="sm"
						key={locale}
						variant={i18n.language === locale ? "secondary" : "ghost"}
						onClick={() => patchSettings({ locale })}
					>
						{locale === "en" ? "English" : "简体中文"}
					</Button>
				))}
			</div>
			<img src={agenteroAppIcon} alt="" aria-hidden className="size-24" />
			<div className="space-y-1.5">
				<h1 className="text-2xl font-semibold tracking-tight">{t("title")}</h1>
				<p className="mx-auto max-w-md text-sm leading-relaxed text-muted-foreground">
					{t("subtitle")}
				</p>
			</div>
		</div>
	);
}
