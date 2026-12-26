import type { TFunction } from "i18next";

// IPC errors are shared with the host. Match only known messages so a new
// error remains visible instead of turning a failed request into an empty list.
export function feedback(message: string, t: TFunction<"oncology">) {
	if (
		/PubMed request failed|PubMed metadata is unavailable|Incomplete PubMed/.test(
			message,
		)
	)
		return t("pubmedUnavailable");
	if (
		/PubMed rejected|Invalid (PubMed|search date)|PubMed query must/.test(
			message,
		)
	)
		return t("pubmedInvalid");
	if (/Conflicting PMID/.test(message)) return t("identifierConflict");
	if (/Workspace changed in another window/.test(message))
		return t("workspaceConflict");
	if (/Workspace exceeds 48 MiB/.test(message)) return t("workspaceFull");
	if (/in-library PDF up to|PDF text exceeds/.test(message))
		return t("documentTooLarge");
	if (/keyring/i.test(message)) return t("keyringUnavailable");
	if (/Use an HTTPS API base URL|Specify a model/.test(message))
		return t("profileInvalid");
	if (
		/Model connection failed|initialize model connection|Model response interrupted/.test(
			message,
		)
	)
		return t("modelUnavailable");
	if (/Model output was truncated|Model response exceeds/.test(message))
		return t("modelTooLong");
	if (
		/Expected a JSON model response|No chat completion returned/.test(message)
	)
		return t("badFormat");
	const code = /Model service: HTTP (\d{3})/.exec(message)?.[1];
	if (code === "401" || code === "403") return t("modelAuth", { code });
	if (code === "429") return t("modelRate");
	if (code) return t("modelFailed", { code });
	return message;
}
