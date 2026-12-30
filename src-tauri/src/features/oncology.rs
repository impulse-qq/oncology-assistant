//! Desktop IPC for the local research workspace.
use crate::core::{
    blocking::run_blocking,
    error::{AppError, CommandError},
    fs::resolve_vault,
};
use agentero_core::features::oncology::{self, discovery, model};
use sha2::{Digest, Sha256};

static CLUES: tokio::sync::Semaphore = tokio::sync::Semaphore::const_new(1);
static PDF: tokio::sync::Semaphore = tokio::sync::Semaphore::const_new(1);

#[tauri::command]
pub async fn oncology_clues(
    vault_path: String,
    scope: oncology::clues::ClueScope,
    phrase: String,
) -> Result<oncology::clues::ClueList, CommandError> {
    let permit = CLUES
        .acquire()
        .await
        .map_err(|_| AppError::message("Note reader closed"))?;
    run_blocking(move || {
        let _permit = permit;
        Ok(oncology::clues::search(
            &resolve_vault(&vault_path)?,
            scope,
            &phrase,
        )?)
    })
    .await
}

#[tauri::command]
pub async fn oncology_load(vault_path: String) -> Result<oncology::Snapshot, CommandError> {
    run_blocking(move || Ok(oncology::load(&resolve_vault(&vault_path)?)?)).await
}

#[tauri::command]
pub async fn oncology_save(
    vault_path: String,
    revision: u32,
    content: String,
) -> Result<u32, CommandError> {
    run_blocking(move || {
        Ok(oncology::save(
            &resolve_vault(&vault_path)?,
            revision,
            &content,
        )?)
    })
    .await
}

#[tauri::command]
pub async fn oncology_pubmed(
    query: String,
    start: String,
    end: String,
) -> Result<discovery::Discovery, CommandError> {
    Ok(discovery::search(&query, &start, &end).await?)
}

#[tauri::command]
pub async fn oncology_indexes(
    pmids: Vec<String>,
) -> Result<Vec<discovery::TrialIndex>, CommandError> {
    Ok(discovery::indexes(pmids).await?)
}

#[tauri::command]
pub async fn oncology_knowledge(
    app: tauri::AppHandle,
    vault_path: String,
    base: String,
    library: String,
    token: String,
    operation: oncology::knowledge::KnowledgeOp,
    on_started: tauri::ipc::Channel<String>,
) -> Result<Option<String>, CommandError> {
    use crate::features::jobs::{JobCenter, JobKind, RunOutcome};
    JobCenter::run_command(
        app,
        JobKind::KnowledgeRequest,
        vault_path,
        move |_, _, started| async move {
            if on_started.send(started.snapshot.id.clone()).is_err() {
                return Ok((None, RunOutcome::Cancelled));
            }
            tokio::select! {
                biased;
                _ = started.cancel_token.cancelled() => Ok((None, RunOutcome::Cancelled)),
                response = oncology::knowledge::execute(&base, &library, &token, operation) => {
                    Ok((Some(response?), RunOutcome::Succeeded))
                }
            }
        },
    )
    .await
}

#[tauri::command]
pub async fn oncology_pages(
    vault_path: String,
    path: String,
    include_ocr: bool,
) -> Result<Vec<oncology::PageText>, CommandError> {
    let permit = PDF
        .acquire()
        .await
        .map_err(|_| AppError::message("PDF reader closed"))?;
    run_blocking(move || {
        let _permit = permit;
        Ok(oncology::pages(
            &resolve_vault(&vault_path)?,
            &path,
            include_ocr,
        )?)
    })
    .await
}

#[tauri::command]
pub async fn oncology_locate(
    vault_path: String,
    path: String,
    page: u32,
    quote: String,
) -> Result<Option<agentero_core::features::pdf::locate::NormRect>, CommandError> {
    let permit = PDF
        .acquire()
        .await
        .map_err(|_| AppError::message("PDF reader closed"))?;
    run_blocking(move || {
        let _permit = permit;
        Ok(oncology::locate(
            &resolve_vault(&vault_path)?,
            &path,
            page,
            &quote,
        )?)
    })
    .await
}

fn entry(account: &str) -> Result<keyring::Entry, AppError> {
    keyring::Entry::new("io.github.impulse-qq.oncology-assistant.model", account)
        .map_err(|_| AppError::message("System keyring unavailable"))
}

fn account(base: &str) -> Result<String, AppError> {
    Ok(hex::encode(Sha256::digest(
        model::endpoint(base)?.as_str().as_bytes(),
    )))
}

#[tauri::command]
pub async fn oncology_key(base: String, secret: Option<String>) -> Result<(), CommandError> {
    let id = account(&base)?;
    run_blocking(move || {
        let e = entry(&id)?;
        match secret {
            Some(value) if !value.trim().is_empty() => e.set_password(value.trim()),
            Some(_) => return Err(AppError::message("Enter an API key").into()),
            None => match e.delete_credential() {
                Err(keyring::Error::NoEntry) => Ok(()),
                other => other,
            },
        }
        .map_err(|_| {
            AppError::message("Cannot update system keyring. Use a session key instead.")
        })?;
        Ok(())
    })
    .await
}

#[tauri::command]
pub async fn oncology_session_key(
    session: tauri::State<'_, model::SessionKey>,
    base: String,
    secret: Option<String>,
) -> Result<bool, CommandError> {
    Ok(session.update(&base, secret)?)
}

#[tauri::command]
pub async fn oncology_complete(
    session: tauri::State<'_, model::SessionKey>,
    base: String,
    model_name: String,
    session_key: String,
    use_keyring: bool,
    input: String,
) -> Result<String, CommandError> {
    let url = model::endpoint(&base)?;
    let key = read_model_key(&session, &base, session_key, use_keyring).await?;
    Ok(model::complete(url, &model_name, &key, &input).await?)
}

async fn read_model_key(
    session: &model::SessionKey,
    base: &str,
    session_key: String,
    use_keyring: bool,
) -> Result<String, CommandError> {
    let key = if use_keyring {
        let id = account(base)?;
        run_blocking(move || {
            Ok(entry(&id)?
                .get_password()
                .map_err(|_| AppError::message("Unlock the keyring or enter a session key"))?)
        })
        .await?
    } else if session_key.is_empty() {
        session.for_endpoint(&model::endpoint(base)?)?
    } else {
        session_key
    };
    Ok(key)
}

#[tauri::command]
pub async fn oncology_extract(
    app: tauri::AppHandle,
    session: tauri::State<'_, model::SessionKey>,
    vault_path: String,
    request: model::Extraction,
    on_started: tauri::ipc::Channel<String>,
) -> Result<Option<String>, CommandError> {
    use crate::features::jobs::{JobCenter, JobKind, RunOutcome};
    let url = model::endpoint(&request.base)?;
    let key = read_model_key(
        &session,
        &request.base,
        request.session_key,
        request.use_keyring,
    )
    .await?;
    JobCenter::run_command(
        app,
        JobKind::KnowledgeRequest,
        vault_path,
        move |_, _, started| async move {
            if on_started.send(started.snapshot.id.clone()).is_err() {
                return Ok((None, RunOutcome::Cancelled));
            }
            tokio::select! {
                biased;
                _ = started.cancel_token.cancelled() => Ok((None, RunOutcome::Cancelled)),
                response = model::extract(url, &request.model, &key, &request.input) => {
                    Ok((Some(response?), RunOutcome::Succeeded))
                }
            }
        },
    )
    .await
}
