import { ChevronRight } from "lucide-react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { feedback } from "@/components/library/oncology/feedback";
import {
	PROVIDER_INPUT_CLASS,
	ProviderFieldRow,
} from "@/components/settings/provider-card";
import {
	PageTitle,
	SettingsGroup,
	SettingsRow,
	settingsCardClassName,
} from "@/components/settings/settings-layout";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@/components/ui/select";
import type { ReadingModelSettings } from "@/generated/bindings";
import { useReadingModels } from "@/hooks/use-reading-models";
import { errorText } from "@/lib/core/error";
import {
	complete,
	type Profile,
	sessionKey,
	setKey,
} from "@/lib/paper/oncology/api";
import { notifyError } from "@/lib/platform/notify";
import { getSettings, saveSettingsAsync } from "@/lib/settings";
import { emptyReadingApi, readingApi } from "@/lib/settings/reading-model";

async function saveModel(readingModel: ReadingModelSettings) {
	await saveSettingsAsync(
		{ ...getSettings(), readingModel },
		{ rollbackOnError: true },
	);
}

export function ReadingPane({
	active,
	onOpenAgentSettings,
}: {
	active: boolean;
	onOpenAgentSettings: () => void;
}) {
	const { t } = useTranslation("settings", { keyPrefix: "reading" });
	const { t: o } = useTranslation("oncology");
	const { reader, question, api, useAgent, loading } = useReadingModels(active);
	const [busy, setBusy] = useState(false);
	const [status, setStatus] = useState("");
	const [draft, setDraft] = useState(api);
	const [remember, setRemember] = useState(false);
	const [temporary, setTemporary] = useState(false);
	const { base, model, stored } = api;
	useEffect(() => {
		setDraft({ base, model, stored, key: "" });
		setRemember(false);
		let disposed = false;
		setTemporary(false);
		if (base && !stored) {
			void sessionKey(base, null)
				.then((present) => {
					if (!disposed) setTemporary(present);
				})
				.catch(() => undefined);
		}
		return () => {
			disposed = true;
		};
	}, [base, model, stored]);

	function edit(patch: Partial<Profile>) {
		setStatus("");
		setDraft((prev) => ({ ...prev, ...patch }));
	}
	async function perform(action: () => Promise<string>) {
		setBusy(true);
		setStatus("");
		try {
			setStatus(await action());
		} catch (error) {
			const message = feedback(errorText(error), o);
			setStatus(message);
			notifyError(message);
		} finally {
			setBusy(false);
		}
	}
	const sameAddress = base === draft.base.trim();
	const valid = readingApi.safeParse(draft);
	async function saveApi() {
		if (!valid.success) throw new Error(o("profileInvalid"));
		const next = valid.data;
		const secret = draft.key.trim();
		if (secret && remember) {
			await setKey(next.base, secret);
			next.stored = true;
		}
		if (base && (!sameAddress || next.stored)) await sessionKey(base, "");
		if (secret && !next.stored) {
			await sessionKey(next.base, secret);
			setTemporary(true);
		}
		await saveModel({ useAgent, ...next });
		setDraft({ ...next, key: "" });
		setRemember(false);
		return o("saved");
	}
	async function clearApi() {
		if (base) await sessionKey(base, "");
		await saveModel({ useAgent, ...emptyReadingApi });
		setDraft({ ...emptyReadingApi, key: "" });
		setRemember(false);
		return o("cleared");
	}
	async function forgetKey() {
		if (draft.stored) {
			await setKey(draft.base, null);
			if (sameAddress && stored)
				await saveModel({ useAgent, base, model, stored: false });
			edit({ stored: false });
		} else {
			await sessionKey(base, "");
			setTemporary(false);
		}
		return o("saved");
	}
	return (
		<>
			<PageTitle title={o("reader.assistant")} />
			<SettingsGroup>
				<SettingsRow label={t("source")} description={t("scope")}>
					<Select
						disabled={busy}
						value={useAgent ? "agent" : "api"}
						onValueChange={(v) =>
							void perform(async () => {
								await saveModel({
									useAgent: v === "agent",
									base,
									model,
									stored,
								});
								return "";
							})
						}
					>
						<SelectTrigger
							size="sm"
							aria-label={t("source")}
							className="min-w-40"
						>
							<SelectValue />
						</SelectTrigger>
						<SelectContent>
							<SelectItem value="agent">{t("agent")}</SelectItem>
							<SelectItem value="api">{t("api")}</SelectItem>
						</SelectContent>
					</Select>
				</SettingsRow>
				{useAgent && (
					<>
						{(
							[
								["reader", reader],
								["question", question],
							] as const
						).map(([label, target]) => (
							<SettingsRow key={label} label={t(label)}>
								<span className="max-w-[min(44vw,360px)] wrap-anywhere text-right text-sm">
									{loading
										? o("loading")
										: target && "agentId" in target
											? `${target.name} · ${target.modelId || o("agentDefaultModel")}`
											: t("noAgent")}
								</span>
							</SettingsRow>
						))}
						<div className="flex items-center justify-between gap-4 px-3.5 py-3">
							<p className="text-muted-foreground text-xs leading-relaxed">
								{t("follow")}
							</p>
							<Button size="sm" variant="outline" onClick={onOpenAgentSettings}>
								{t("manage")} <ChevronRight />
							</Button>
						</div>
					</>
				)}
			</SettingsGroup>
			<details open={!useAgent} className={settingsCardClassName}>
				<summary
					data-settings-row=""
					className="cursor-pointer px-3.5 py-3 text-sm"
				>
					<span data-settings-label="">{t("api")}</span>
					<span className="ml-2 text-muted-foreground text-xs">
						{useAgent ? t("optional") : model || t("notSet")}
					</span>
				</summary>
				<fieldset
					className="grid min-w-0 gap-3 border-t px-3.5 py-3"
					disabled={busy}
				>
					<p className="text-muted-foreground text-xs leading-relaxed">
						{useAgent && t("desk")} {o("serviceHint")}
					</p>
					<ProviderFieldRow label={t("base")} htmlFor="reading-base">
						<Input
							id="reading-base"
							type="url"
							autoComplete="off"
							className={PROVIDER_INPUT_CLASS}
							placeholder="https://…/v1"
							value={draft.base}
							maxLength={2048}
							onChange={(e) => {
								edit({ base: e.target.value, key: "", stored: false });
								setRemember(false);
							}}
						/>
					</ProviderFieldRow>
					<ProviderFieldRow label={t("model")} htmlFor="reading-model">
						<Input
							id="reading-model"
							autoComplete="off"
							maxLength={200}
							className={PROVIDER_INPUT_CLASS}
							value={draft.model}
							onChange={(e) => edit({ model: e.target.value })}
						/>
					</ProviderFieldRow>
					<ProviderFieldRow label={t("key")} htmlFor="reading-key">
						<Input
							id="reading-key"
							type="password"
							autoComplete="off"
							className={PROVIDER_INPUT_CLASS}
							placeholder={
								draft.stored
									? o("useStored")
									: sameAddress && temporary
										? t("hasKey")
										: t("temporary")
							}
							disabled={draft.stored}
							value={draft.key}
							onChange={(e) => {
								if (!e.target.value.trim()) setRemember(false);
								edit({ key: e.target.value });
							}}
						/>
					</ProviderFieldRow>
					<div className="flex flex-wrap items-center gap-3">
						{draft.key.trim() ? (
							<Label className="text-xs">
								<Checkbox
									checked={remember}
									onCheckedChange={(v) => setRemember(v === true)}
								/>
								{o("remember")}
							</Label>
						) : (
							<Label className="text-xs">
								<Checkbox
									checked={draft.stored}
									onCheckedChange={(v) => edit({ stored: v === true, key: "" })}
								/>
								{o("useStored")}
							</Label>
						)}
						{!draft.key &&
							((draft.stored && valid.success) ||
								(sameAddress && temporary)) && (
								<Button
									size="sm"
									variant="ghost"
									onClick={() => void perform(forgetKey)}
								>
									{draft.stored ? o("forget") : t("clearSession")}
								</Button>
							)}
					</div>
					<div className="flex flex-wrap items-center justify-end gap-2">
						<Button
							className="mr-auto"
							size="sm"
							variant="ghost"
							disabled={!base && !draft.base && !draft.model && !draft.key}
							onClick={() => void perform(clearApi)}
						>
							{o("clearProfile")}
						</Button>
						<Button
							size="sm"
							variant="outline"
							disabled={!valid.success}
							onClick={() =>
								void perform(async () => {
									if (!valid.success) return o("profileInvalid");
									await complete(
										{ ...valid.data, key: draft.key.trim() },
										"Reply with OK.",
									);
									return o("connected");
								})
							}
						>
							{o("probe")}
						</Button>
						<Button size="sm" onClick={() => void perform(saveApi)}>
							{o("profileSave")}
						</Button>
					</div>
				</fieldset>
			</details>
			<div className="mt-2 wrap-anywhere px-1 text-sm" role="status">
				{busy ? o("loading") : status}
			</div>
		</>
	);
}
