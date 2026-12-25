//! Local oncology reading workspace. One revision per canonical vault.
//! Never write the upstream catalog or the user's notes from this module.
pub mod discovery;
use crate::error::AppError;
use rusqlite::{params, Connection, OptionalExtension, TransactionBehavior};
use std::path::Path;

#[derive(serde::Serialize, specta::Type, Debug, Default)]
pub struct Snapshot {
    pub revision: u32,
    pub content: Option<String>,
}

fn open() -> Result<Connection, AppError> {
    let dir = crate::paths::agentero_data_dir();
    std::fs::create_dir_all(&dir)?;
    let db = Connection::open(dir.join("oncology.sqlite"))?;
    db.busy_timeout(std::time::Duration::from_secs(5))?;
    db.execute_batch(
        "CREATE TABLE IF NOT EXISTS workspaces (
        vault TEXT PRIMARY KEY, revision INTEGER NOT NULL, content TEXT NOT NULL
    )",
    )?;
    Ok(db)
}

fn current(db: &Connection, vault: &str) -> Result<Snapshot, AppError> {
    Ok(db
        .query_row(
            "SELECT revision,content FROM workspaces WHERE vault=?1",
            [vault],
            |r| {
                Ok(Snapshot {
                    revision: r.get(0)?,
                    content: Some(r.get(1)?),
                })
            },
        )
        .optional()?
        .unwrap_or_default())
}

fn commit(db: &mut Connection, vault: &str, revision: u32, content: &str) -> Result<u32, AppError> {
    if content.len() > 48 * 1024 * 1024 {
        return Err(AppError::message(
            "Workspace exceeds 48 MiB. Export and archive older records.",
        ));
    }
    let doc: serde_json::Value = serde_json::from_str(content)?;
    if doc["version"].as_u64() != Some(1) || !doc["papers"].is_array() || !doc["topics"].is_array()
    {
        return Err(AppError::message("Unsupported workspace format"));
    }
    let tx = db.transaction_with_behavior(TransactionBehavior::Immediate)?;
    let actual = current(&tx, vault)?.revision;
    if actual != revision {
        return Err(AppError::message(
            "Workspace changed in another window. Reload before saving.",
        ));
    }
    let next = revision
        .checked_add(1)
        .ok_or_else(|| AppError::message("Revision limit reached"))?;
    tx.execute(
        "INSERT INTO workspaces(vault,revision,content) VALUES (?1,?2,?3)
        ON CONFLICT(vault) DO UPDATE SET revision=excluded.revision,content=excluded.content",
        params![vault, next, content],
    )?;
    tx.commit()?;
    Ok(next)
}

pub fn load(vault: &Path) -> Result<Snapshot, AppError> {
    current(&open()?, &vault.canonicalize()?.to_string_lossy())
}
pub fn save(vault: &Path, revision: u32, content: &str) -> Result<u32, AppError> {
    commit(
        &mut open()?,
        &vault.canonicalize()?.to_string_lossy(),
        revision,
        content,
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn isolates_vaults_and_refuses_stale_or_malformed_snapshots() {
        let mut db = Connection::open_in_memory().unwrap();
        db.execute_batch(
            "CREATE TABLE workspaces(vault TEXT PRIMARY KEY,revision INTEGER,content TEXT)",
        )
        .unwrap();
        let json = r#"{"version":1,"topics":[],"papers":[]}"#;
        assert_eq!(commit(&mut db, "中文", 0, json).unwrap(), 1);
        assert!(commit(&mut db, "中文", 0, json).is_err());
        assert!(commit(&mut db, "中文", 1, "{}").is_err());
        assert!(commit(&mut db, "中文", 1, "{").is_err());
        assert_eq!(current(&db, "中文").unwrap().content.as_deref(), Some(json));
        assert_eq!(current(&db, "other").unwrap().revision, 0);
        assert_eq!(commit(&mut db, "中文", 1, json).unwrap(), 2);
    }
}

pub mod model;

#[derive(serde::Serialize, specta::Type)]
pub struct PageText {
    pub page: u32,
    pub text: String,
}

/// Only extract page text from the selected catalog paper. Never walk unrelated files.
#[cfg(not(any(target_os = "ios", target_os = "android")))]
pub fn pages(vault: &Path, path: &str) -> Result<Vec<PageText>, AppError> {
    use crate::features::{
        paper::{capabilities::find_local_pdf, catalog::papers},
        pdf::locate::extract_text_in_pdf,
    };
    let vault = vault.canonicalize()?;
    let (dir, rel) = crate::fs::resolve_paper_dir(&vault, path)?;
    let dir = dir.canonicalize()?;
    if !dir.starts_with(&vault) || papers::get_by_path(&vault, &rel)?.is_none() {
        return Err(AppError::message("Select a paper in this local library"));
    }
    let Some(pdf) = find_local_pdf(&dir) else {
        return Ok(Vec::new());
    };
    let pdf = pdf.canonicalize()?;
    if !pdf.starts_with(&dir) || !pdf.is_file() || pdf.metadata()?.len() > 100 * 1024 * 1024 {
        return Err(AppError::message("Select an in-library PDF up to 100 MiB"));
    }
    let mut result: Vec<PageText> = Vec::new();
    let mut size = 0;
    for sentence in extract_text_in_pdf(&std::fs::read(pdf)?)? {
        let text = sentence.text.trim();
        if text.is_empty() {
            continue;
        }
        size += text.len();
        if size > 4 * 1024 * 1024 {
            return Err(AppError::message("PDF text exceeds 4 MiB"));
        }
        if let Some(last) = result.last_mut().filter(|p| p.page == sentence.page) {
            last.text.push(' ');
            last.text.push_str(text);
        } else {
            result.push(PageText {
                page: sentence.page,
                text: text.to_owned(),
            });
        }
    }
    Ok(result)
}
