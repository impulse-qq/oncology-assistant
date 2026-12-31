import { ChevronDown, LibraryBig } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
	DialogTrigger,
} from "@/components/ui/dialog";
import { type DomainId, domainIds, profile } from "@/lib/paper/domains";
import { usePaperDomain } from "./domain-context";

export type DomainPickerProps = {
	disabled: boolean;
	change: (next: DomainId) => Promise<boolean>;
};

export function DomainPicker({ disabled, change }: DomainPickerProps) {
	const { domain } = usePaperDomain();
	const { t } = useTranslation("oncology");
	const [open, setOpen] = useState(false);
	const [choice, choose] = useState(domain.id);
	const [failed, setFailed] = useState(false);
	const [saving, setSaving] = useState(false);
	async function apply() {
		setSaving(true);
		if (await change(choice)) setOpen(false);
		else setFailed(true);
		setSaving(false);
	}
	return (
		<Dialog
			open={open}
			onOpenChange={(value) => {
				if (saving) return;
				setOpen(value);
				choose(domain.id);
				setFailed(false);
			}}
		>
			<DialogTrigger asChild>
				<button
					type="button"
					disabled={disabled}
					className="oa-nav-link oa-domain"
					title={t(`domains.${domain.id}.name`)}
				>
					<LibraryBig />
					<span className="min-w-0 flex-1 truncate">{t("domains.label")}</span>
					<small className="truncate">{t(`domains.${domain.id}.short`)}</small>
					<ChevronDown />
				</button>
			</DialogTrigger>
			<DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
				<DialogHeader>
					<DialogTitle>{t("domains.label")}</DialogTitle>
					<DialogDescription>{t("domains.about")}</DialogDescription>
				</DialogHeader>
				<fieldset
					className="grid gap-2"
					disabled={saving}
					aria-label={t("domains.label")}
				>
					{domainIds.map((id) => (
						<label
							key={id}
							className="flex cursor-pointer items-start gap-3 rounded-lg border p-3 has-checked:border-primary has-checked:bg-muted"
						>
							<input
								className="mt-1 accent-primary"
								type="radio"
								name="paperDomain"
								value={id}
								checked={choice === id}
								onChange={() => choose(id)}
							/>
							<span className="grid gap-1">
								<span className="font-medium">
									{t(`domains.${id}.name`)}
									{domain.id === id && (
										<small className="ml-2 text-muted-foreground">
											{t("domains.active")}
										</small>
									)}
								</span>
								<span className="text-xs leading-relaxed text-muted-foreground">
									{t(`domains.${id}.description`)}
								</span>
							</span>
						</label>
					))}
				</fieldset>
				<div className="text-xs leading-relaxed text-muted-foreground">
					<p>{t("domains.changeHint")}</p>
					{domain.clinical !== profile(choice).clinical && (
						<p>
							{t(profile(choice).clinical ? "domains.resume" : "domains.pause")}
						</p>
					)}
					{failed && (
						<p role="alert" className="text-destructive">
							{t("domains.failed")}
						</p>
					)}
				</div>
				<DialogFooter>
					<Button
						variant="outline"
						disabled={saving}
						onClick={() => setOpen(false)}
					>
						{t("cancel")}
					</Button>
					<Button
						disabled={disabled || saving || choice === domain.id}
						onClick={() => void apply()}
					>
						{t("domains.apply")}
					</Button>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}
