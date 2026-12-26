import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import type { DictionaryEntry } from "@/generated/bindings";
import { isDictionaryLookup } from "@/lib/translate/dictionary";
import { lookupDictionary } from "@/lib/translate/lexicon";

function words(text: string) {
	const found = new Map<string, string>();
	const clean = text.replace(/^[^a-z0-9]+|[^a-z0-9]+$/gi, "");
	if (/^[a-z][a-z '-]{0,79}$/i.test(clean) && clean.split(/\s+/).length <= 5) {
		found.set(clean.toLowerCase(), clean);
	}
	for (const match of text.matchAll(/\b[a-z][a-z'-]*[a-z]\b/gi)) {
		const term = match[0];
		if (isDictionaryLookup(term) && !found.has(term.toLowerCase()))
			found.set(term.toLowerCase(), term);
	}
	return [...found.values()];
}

function Definition({ term }: { term: string }) {
	const { t, i18n } = useTranslation("oncology");
	const zh = i18n.language.startsWith("zh");
	const [entries, setEntries] = useState<DictionaryEntry[]>();
	useEffect(() => {
		let current = true;
		// Use only the bundled general dictionary. No translation fallback,
		// context submission or network lookup, including on a cache miss.
		void lookupDictionary(term, zh ? "zh-CN" : "en").then((list) => {
			if (current)
				setEntries(list.filter((entry) => entry.source === "ecdict"));
		});
		return () => {
			current = false;
		};
	}, [term, zh]);
	return (
		<div role="status" className="grid gap-2">
			{entries?.map((item) => (
				<div className="select-text" key={item.word}>
					<strong>{item.word}</strong>{" "}
					{item.phonetic && <span>/{item.phonetic}/</span>}
					<div className="whitespace-pre-line">
						{zh ? item.translation : item.definition}
					</div>
				</div>
			))}
			{entries?.length === 0 && <span>{t("localMiss")}</span>}
			<small className="text-muted-foreground">
				ECDICT · MIT · {t("localHintDictionary")}
			</small>
		</div>
	);
}

export function LocalDictionary({ text }: { text: string }) {
	const { t, i18n } = useTranslation("oncology");
	const [term, setTerm] = useState("");
	const options = words(text);
	if (!options.length) return null;
	return (
		<div className="grid gap-2">
			<div className="oa-line">
				<Button
					size="sm"
					variant="outline"
					aria-expanded={Boolean(term)}
					onClick={() => setTerm(term ? "" : options[0])}
				>
					{t("localDictionary")}
				</Button>
				{term &&
					options.length > 1 &&
					options.map((word) => (
						<Button
							key={word}
							size="sm"
							variant={word === term ? "default" : "ghost"}
							aria-pressed={term === word}
							onClick={() => setTerm(word)}
						>
							{word}
						</Button>
					))}
			</div>
			{term && <Definition key={term + i18n.language} term={term} />}
		</div>
	);
}
