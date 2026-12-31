//! Attach one turn's context plan to the ACP prompt and bind its local evidence CLI.

use agentero_core::features::context::{
    facts_from_anchors, plan_from_facts, render_prompt_block, render_slim_context_block,
    resolve_in_vault, resume_allowed, session_fingerprint, ContextExpansion, ContextGrant,
    ContextRequest, SlimContextRender, GRANT_SCHEMA_VERSION,
};
use std::path::{Path, PathBuf};

/// What `run_once` needs from the context layer. Absent when the turn has no anchors.
pub(crate) struct PreparedContext {
    pub block: String,
    /// First send (also used if the provider rejects native continuation).
    pub slim_block: String,
    /// Only used when the provider actually resumes the authorized session.
    pub resumed_block: Option<String>,
    pub next_passive: Option<String>,
    pub grant: Option<ContextGrant>,
    pub whole_paper: bool,
    pub prefetched_sources: Vec<String>,
    pub fingerprint: Option<String>,
    pub vault: Option<PathBuf>,
    /// A warm ACP process cannot acquire a new environment. Do not reuse it.
    pub skip_warm_pool: bool,
    pub resume_session_id: Option<String>,
}

pub(crate) fn first_read(exe: &Path, vault: &str, token: &str, paper: &str) -> String {
    use agentero_core::features::context::{CLI_GRANT_ENV, VAULT_ENV};
    #[cfg(not(windows))]
    let quote = |s: &str| format!("'{}'", s.replace('\'', "'\\''"));
    #[cfg(windows)]
    let quote = |s: &str| format!("'{}'", s.replace('\'', "''"));
    let short_cmd = exe
        .file_name()
        .and_then(|name| name.to_str())
        .unwrap_or("agentero-cli");
    #[cfg(not(windows))]
    let isolated = format!(
        "{CLI_GRANT_ENV}={} {VAULT_ENV}={} {}",
        quote(token),
        quote(vault),
        quote(&exe.to_string_lossy()),
    );
    #[cfg(windows)]
    let isolated = format!(
        "$env:{CLI_GRANT_ENV}={}; $env:{VAULT_ENV}={}; & {}",
        quote(token),
        quote(vault),
        quote(&exe.to_string_lossy()),
    );
    format!(
        "{short_cmd} read {} --json\n(Env and CLI are pre-loaded; only if your shell isolates env/PATH, prefix: {isolated})",
        quote(paper)
    )
}

pub(crate) fn prepare_context(
    runtime_session_id: &str,
    vault_path: Option<&str>,
    cli: Option<&Path>,
    request: Option<&ContextRequest>,
    resume_session_id: Option<String>,
    prior_passive: Option<&str>,
) -> PreparedContext {
    let Some(request) = request.filter(|request| !request.anchors.is_empty()) else {
        // A previously scoped session cannot silently acquire an unscoped
        // CLI when the last source is removed. Continue from the local chat.
        let resume_session_id = resume_session_id.filter(|id| {
            vault_path.is_none_or(|vault| session_fingerprint(Path::new(vault), id).is_none())
        });
        return PreparedContext {
            block: String::new(),
            slim_block: String::new(),
            resumed_block: prior_passive.map(|_| "Active file cleared.".to_owned()),
            next_passive: None,
            grant: None,
            whole_paper: false,
            prefetched_sources: Vec::new(),
            fingerprint: None,
            vault: None,
            skip_warm_pool: false,
            resume_session_id,
        };
    };
    let vault = vault_path.map(PathBuf::from).filter(|path| path.is_dir());
    let expansion = if cli.is_none() || vault.is_none() {
        ContextExpansion::PromptOnly
    } else {
        ContextExpansion::Cli
    };
    let plan = match vault.as_deref() {
        Some(vault) => resolve_in_vault(vault, request, expansion).unwrap_or_else(|error| {
            log::warn!(target: "agentero::agent", "context resolve failed: {error}");
            plan_from_facts(
                request,
                &facts_from_anchors(&request.anchors),
                ContextExpansion::PromptOnly,
            )
        }),
        None => plan_from_facts(
            request,
            &facts_from_anchors(&request.anchors),
            ContextExpansion::PromptOnly,
        ),
    };
    let grant = vault
        .as_ref()
        .filter(|_| !plan.allowed.is_empty())
        .map(|vault| ContextGrant {
            schema_version: GRANT_SCHEMA_VERSION,
            session_id: runtime_session_id.to_owned(),
            vault_path: vault.display().to_string(),
            fingerprint: plan.fingerprint.clone(),
            allowed: plan.allowed.clone(),
            budget: plan.budget.clone(),
            mode: plan.mode,
        });
    let fingerprint = plan.fingerprint.clone();
    let resume_session_id = match vault.as_deref() {
        Some(vault) => gate_resume(vault, resume_session_id, &fingerprint),
        None => resume_session_id,
    };
    let mut block = render_prompt_block(&plan);
    let mut prefetched_sources = Vec::new();
    let mut excerpts = String::new();
    let mut paper_assets = std::collections::HashMap::new();
    let grant = if plan.expansion == ContextExpansion::PromptOnly {
        if let Some(authority) = &grant {
            prefetched_sources = prefetch(authority, &plan, &request.question, &mut excerpts);
            block.push_str(&excerpts);
        }
        None
    } else {
        grant
    };
    if let Some(grant) = &grant {
        for source in &grant.allowed {
            if source.kind != agentero_core::features::context::AllowedSourceKind::Paper {
                continue;
            }
            let dir = Path::new(&grant.vault_path).join(&source.path);
            if dir.is_dir() {
                let caps = agentero_core::features::paper::capabilities::probe_paper_caps(&dir);
                let layout = dir.join("source/layout.json").is_file();
                paper_assets.insert(
                    source.path.clone(),
                    compact_paper_assets(caps.has_tex, caps.has_paper_md, caps.has_pdf(), layout),
                );
                let label = if grant.allowed.len() == 1 {
                    "Assets"
                } else {
                    &source.path
                };
                block.push_str(&format!(
                    "\n{label}: TeX={}, PAPER.md={}, PDF={}, layout={layout}.",
                    caps.has_tex,
                    caps.has_paper_md,
                    caps.has_pdf()
                ));
                if !(caps.has_tex || caps.has_paper_md || caps.has_pdf() || layout) {
                    block.push_str(" Read metadata once and qualify abstract-only conclusions.");
                }
            }
        }
    }
    // Never remove a source from the grant, fingerprint, budget or evidence
    // prefetch. Suppress only a single plain background entry in the rendered
    // continuation. Ambiguous input and explicit selections always travel.
    let mut passive = plan
        .allowed
        .iter()
        .filter(|source| source.passive && source.source.is_none());
    let next_passive = passive
        .next()
        .filter(|_| {
            passive.next().is_none()
                && plan
                    .immediate
                    .iter()
                    .filter(|item| item.passive)
                    .all(|item| {
                        item.source.is_none()
                            && (item.is_whole_passive_file() || item.is_whole_paper())
                    })
        })
        .map(|s| s.path.clone());
    let render = |omit_passive, passive_changed| {
        let mut text = render_slim_context_block(
            &plan,
            &SlimContextRender {
                paper_assets: Some(&paper_assets),
                omit_passive,
                passive_changed,
            },
        );
        text.push_str(&excerpts);
        text
    };
    let slim_block = render(false, false);
    let resumed_block = match (prior_passive, next_passive.as_deref()) {
        (Some(prev), Some(path)) if resume_session_id.is_some() => {
            Some(render(prev == path, prev != path))
        }
        (Some(prev), None) if !plan.allowed.iter().any(|s| s.path == prev) => {
            Some(format!("{slim_block}\nActive file cleared."))
        }
        _ => None,
    };
    PreparedContext {
        block,
        slim_block,
        resumed_block,
        next_passive,
        whole_paper: plan.allowed.len() == 1
            && !plan.immediate.is_empty()
            && plan.immediate.iter().all(|item| item.is_whole_paper()),
        grant,
        prefetched_sources,
        fingerprint: Some(fingerprint),
        vault,
        skip_warm_pool: plan.expansion == ContextExpansion::Cli,
        resume_session_id,
    }
}

fn compact_paper_assets(has_tex: bool, has_paper_md: bool, has_pdf: bool, layout: bool) -> String {
    let mut present = Vec::new();
    if has_tex {
        present.push("TeX");
    }
    if has_paper_md {
        present.push("PAPER.md");
    }
    if has_pdf {
        present.push("PDF");
    }
    if layout {
        present.push("layout");
    }
    if present.is_empty() {
        "abstract-only; read metadata once and qualify conclusions".to_string()
    } else {
        present.join(", ")
    }
}

/// Include a small amount of real text for prompt-only providers with a local vault.
fn prefetch(
    grant: &ContextGrant,
    plan: &agentero_core::features::context::ContextPlan,
    question: &str,
    block: &mut String,
) -> Vec<String> {
    use agentero_core::features::evidence::execute_scoped;
    use serde_json::json;
    let mut sources = Vec::new();
    for item in plan.immediate.iter().take(2) {
        let is_directory = item.directory_path.is_some();
        let Some(path) = item
            .file_path
            .as_ref()
            .or(item.paper_path.as_ref())
            .or(item.directory_path.as_ref())
        else {
            continue;
        };
        let (name, args, cards) = if is_directory {
            if question.trim().is_empty() {
                continue;
            }
            (
                "evidence_search",
                json!({"query":question,"in":[path],"limit":1}),
                "items",
            )
        } else {
            let mut args = json!({"source":path,"max_chars":grant.budget.card_chars});
            if let Some(line) = item.line_from {
                args["lines"] = json!(format!("{line}-{}", item.line_to.unwrap_or(line)));
            } else if let Some(page) = item.page {
                args["pages"] = json!([page]);
            } else if let Some(section) = &item.section {
                args["section"] = json!(section);
            }
            ("evidence_read", args, "evidence")
        };
        let Ok((value, _)) = execute_scoped(grant, name, args) else {
            continue;
        };
        if let Some(card) = value[cards].as_array().and_then(|rows| rows.first()) {
            if let (Some(excerpt), Some(cite)) = (card["excerpt"].as_str(), card["cite"].as_str()) {
                if excerpt.is_empty() || sources.iter().any(|s| s == cite) {
                    continue;
                }
                let excerpt = excerpt
                    .chars()
                    .take(grant.budget.card_chars as usize)
                    .collect::<String>();
                block.push_str(&format!(
                    "\nEvidence from {path} ({cite}):\n> {}\n",
                    excerpt.replace('\n', "\n> ")
                ));
                sources.push(cite.to_owned());
            }
        }
    }
    sources
}

fn gate_resume(
    vault: &Path,
    resume_session_id: Option<String>,
    fingerprint: &str,
) -> Option<String> {
    let resume = resume_session_id?;
    let stored = session_fingerprint(vault, &resume);
    if resume_allowed(stored.as_deref(), fingerprint) {
        Some(resume)
    } else {
        log::info!(
            target: "agentero::agent",
            "context fingerprint changed; starting a new ACP session"
        );
        None
    }
}

/// Insert the evidence block before the human request so chat history still
/// shows only what the user typed.
pub(crate) fn insert_context_block(prompt: &str, block: &str) -> String {
    let block = block.trim();
    if block.is_empty() {
        return prompt.to_string();
    }
    const MARKER: &str = crate::prompt::envelope::USER_REQUEST_MARKER;
    let search_end = prompt
        .to_ascii_lowercase()
        .find(crate::prompt::envelope::CONTEXT_TAG_OPEN)
        .unwrap_or(prompt.len());
    match prompt[..search_end].rfind(MARKER) {
        Some(index) => {
            let mut out = String::with_capacity(prompt.len() + block.len() + 2);
            out.push_str(&prompt[..index]);
            out.push_str(block);
            out.push_str("\n\n");
            out.push_str(&prompt[index..]);
            out
        }
        None => format!("{block}\n\n{MARKER}{prompt}"),
    }
}

#[cfg(test)]
mod tests {
    use super::insert_context_block;

    #[test]
    fn evidence_stays_above_the_user_request() {
        let prompt = "You are an assistant.\n\nUser request:\nwhat does this mean?";
        let out = insert_context_block(prompt, "Paper ref: attention\nTitle: Attention");
        let evidence = out.find("Paper ref: attention").unwrap();
        let request = out.find("User request:\n").unwrap();
        assert!(evidence < request);
        assert!(out.ends_with("what does this mean?"));
    }

    #[test]
    fn rejected_resume_keeps_history_out_of_the_displayed_request() {
        let prompt = insert_context_block(
            "You are an assistant.\n\nUser request:\nwhat next?",
            "Paper ref: attention",
        );
        let out = insert_context_block(
            &prompt,
            "Earlier turns in this conversation:\n\nUser: hello",
        );
        let request = out.find("User request:\n").unwrap();
        let earlier = out.find("Earlier turns").unwrap();
        let question = out.find("what next?").unwrap();
        assert!(out.find("Paper ref: attention").unwrap() < request);
        assert!(earlier < request && request < question);
        assert_eq!(
            crate::prompt::envelope::strip_prompt_envelope_for_display(&out),
            "what next?"
        );
    }

    #[test]
    fn insert_context_block_ignores_marker_inside_trailing_agentero_context() {
        let slim = "Summarize [Source 1]\n\n<agentero_context>\nQuoted text:\n> User request:\n> nested\n</agentero_context>";
        let out = insert_context_block(slim, "Earlier turns in this conversation:\nUser: hi");
        assert!(out.starts_with(
            "Earlier turns in this conversation:\nUser: hi\n\nUser request:\nSummarize [Source 1]"
        ));
    }
}
