//! Local oncology reading workspace. One revision per canonical vault.
//! Never write the upstream catalog or the user's notes from this module.
pub mod clues;
pub mod discovery;
pub mod knowledge;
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
    initialize(&db)?;
    Ok(db)
}

fn initialize(db: &Connection) -> Result<(), AppError> {
    db.execute_batch(
        "CREATE TABLE IF NOT EXISTS workspaces (
        vault TEXT PRIMARY KEY, revision INTEGER NOT NULL, content TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS research_records (
        vault TEXT PRIMARY KEY, revision INTEGER NOT NULL, content TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS dialogue_notebooks (
        vault TEXT PRIMARY KEY, revision INTEGER NOT NULL, content TEXT NOT NULL
    )",
    )?;
    Ok(())
}

fn current(db: &Connection, vault: &str) -> Result<Snapshot, AppError> {
    // The installed v1 desktop reads workspaces.content with a strict schema.
    // Materialize the optional notebook and research log in one snapshot.
    let Some((revision, workspace, notebook_revision, notebook, research_revision, research)) = db
        .query_row(
            "SELECT w.revision,w.content,n.revision,n.content,k.revision,k.content FROM workspaces w
             LEFT JOIN dialogue_notebooks n ON w.vault=n.vault
             LEFT JOIN research_records k ON w.vault=k.vault WHERE w.vault=?1",
            [vault],
            |r| {
                Ok((
                    r.get::<_, u32>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, Option<u32>>(2)?,
                    r.get::<_, Option<String>>(3)?,
                    r.get::<_, Option<u32>>(4)?,
                    r.get::<_, Option<String>>(5)?,
                ))
            },
        )
        .optional()?
    else {
        return Ok(Snapshot::default());
    };
    let content = if let Some(mut notebook) = notebook {
        // The legacy app may have edited any memo. Its writes cannot revise
        // dates here. Explicit questions are independent of the old memos.
        if notebook_revision != Some(revision) {
            let mut doc: serde_json::Value = serde_json::from_str(&notebook)?;
            let Some(fields) = doc.as_object_mut() else {
                return Err(AppError::message("Invalid dialogue notebook"));
            };
            fields.insert("memoEdits".into(), serde_json::json!([]));
            notebook = serde_json::to_string(&doc)?;
        }
        format!(r#"{{"version":2,"workspace":{workspace},"notebook":{notebook}}}"#)
    } else {
        workspace
    };
    let content = if let Some(mut research) = research {
        if research_revision != Some(revision) {
            // An older client edited the base without the research records.
            let mut value: serde_json::Value = serde_json::from_str(&research)?;
            let fields = value
                .as_object_mut()
                .ok_or_else(|| AppError::message("Invalid research log"))?;
            fields.insert("restored".into(), serde_json::Value::Bool(true));
            if fields
                .get("catalog")
                .is_some_and(|c| c.get("signature").is_some())
            {
                fields.remove("catalog");
            }
            // The cursor belongs to the revision that was acknowledged.
            // Keep withdrawal tombstones and require explicit reconciliation.
            fields.remove("cursors");
            if let Some(shares) = fields.get_mut("shares").and_then(|s| s.as_array_mut()) {
                for share in shares {
                    if let Some(row) = share.as_object_mut() {
                        if row.get("phase").and_then(|s| s.as_str()) != Some("withdrawn") {
                            row.insert("phase".into(), serde_json::json!("checking"));
                            row.insert("seq".into(), serde_json::json!(0));
                        }
                    }
                }
            }
            research = serde_json::to_string(&value)?;
        }
        format!(r#"{{"version":3,"base":{content},"research":{research}}}"#)
    } else {
        content
    };
    Ok(Snapshot {
        revision,
        content: Some(content),
    })
}

fn commit(db: &mut Connection, vault: &str, revision: u32, content: &str) -> Result<u32, AppError> {
    if content.len() > 48 * 1024 * 1024 {
        return Err(AppError::message(
            "Workspace exceeds 48 MiB. Export and archive older records.",
        ));
    }
    let doc: serde_json::Value = serde_json::from_str(content)?;
    let (doc, research) = if doc["version"].as_u64() == Some(3) {
        let data = &doc["research"];
        if data["version"].as_u64() != Some(1)
            || !data["terms"].is_array()
            || !data["checks"].is_array()
        {
            return Err(AppError::message("Unsupported research log"));
        }
        (&doc["base"], Some(serde_json::to_string(data)?))
    } else {
        (&doc, None)
    };
    let (workspace, notebook) = if doc["version"].as_u64() == Some(2) {
        let notebook = &doc["notebook"];
        if !notebook["questions"].is_array() || !notebook["memoEdits"].is_array() {
            return Err(AppError::message("Unsupported dialogue notebook"));
        }
        (&doc["workspace"], Some(serde_json::to_string(notebook)?))
    } else {
        (doc, None)
    };
    if workspace["version"].as_u64() != Some(1)
        || !workspace["papers"].is_array()
        || !workspace["topics"].is_array()
    {
        return Err(AppError::message("Unsupported workspace format"));
    }
    let legacy = if notebook.is_some() || research.is_some() {
        Some(serde_json::to_string(workspace)?)
    } else {
        None
    };
    let tx = db.transaction_with_behavior(TransactionBehavior::Immediate)?;
    let actual = tx
        .query_row(
            "SELECT revision FROM workspaces WHERE vault=?1",
            [vault],
            |r| r.get::<_, u32>(0),
        )
        .optional()?
        .unwrap_or_default();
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
        params![vault, next, legacy.as_deref().unwrap_or(content)],
    )?;
    if let Some(body) = notebook {
        tx.execute(
            "INSERT INTO dialogue_notebooks(vault,revision,content) VALUES (?1,?2,?3)
             ON CONFLICT(vault) DO UPDATE SET revision=excluded.revision,content=excluded.content",
            params![vault, next, body],
        )?;
    } else {
        // Explicit replacement by a v1 backup or deletion of the last record.
        tx.execute("DELETE FROM dialogue_notebooks WHERE vault=?1", [vault])?;
    }
    if let Some(body) = research {
        tx.execute(
            "INSERT INTO research_records(vault,revision,content) VALUES (?1,?2,?3)
             ON CONFLICT(vault) DO UPDATE SET revision=excluded.revision,content=excluded.content",
            params![vault, next, body],
        )?;
    } else {
        tx.execute("DELETE FROM research_records WHERE vault=?1", [vault])?;
    }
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

pub mod model;

#[derive(serde::Serialize, specta::Type)]
pub struct PageText {
    pub page: u32,
    pub text: String,
    pub ocr: bool,
}

/// Only read a PDF in the selected catalog paper. Never walk unrelated files.
#[cfg(not(any(target_os = "ios", target_os = "android")))]
fn paper_pdf(vault: &Path, path: &str) -> Result<Option<std::path::PathBuf>, AppError> {
    use crate::features::paper::{capabilities::find_local_pdf, catalog::papers};
    let vault = vault.canonicalize()?;
    let (dir, rel) = crate::fs::resolve_paper_dir(&vault, path)?;
    let dir = dir.canonicalize()?;
    if !dir.starts_with(&vault) || papers::get_by_path(&vault, &rel)?.is_none() {
        return Err(AppError::message("Select a paper in this local library"));
    }
    let Some(pdf) = find_local_pdf(&dir) else {
        return Ok(None);
    };
    let pdf = pdf.canonicalize()?;
    if !pdf.starts_with(&dir) || !pdf.is_file() || pdf.metadata()?.len() > 100 * 1024 * 1024 {
        return Err(AppError::message("Select an in-library PDF up to 100 MiB"));
    }
    Ok(Some(pdf))
}

/// A stale, missing or ambiguous quote must never flash an unrelated region.
#[cfg(not(any(target_os = "ios", target_os = "android")))]
pub fn locate(
    vault: &Path,
    path: &str,
    page: u32,
    quote: &str,
) -> Result<Option<crate::features::pdf::locate::NormRect>, AppError> {
    use crate::features::pdf::{
        locate::{locate_in_pdf, unique_scan_rect, LocateRequest, NormRect},
        ocr_index,
    };
    if page == 0
        || quote.chars().count() > 850
        || quote.chars().filter(|c| !c.is_whitespace()).count() < 4
    {
        return Ok(None);
    }
    let Some(pdf) = paper_pdf(vault, path)? else {
        return Ok(None);
    };
    let mut req = LocateRequest::new(quote);
    req.page = Some(page);
    req.max_matches = 2;
    req.measure_pages.push(page);
    let hits = locate_in_pdf(&std::fs::read(&pdf)?, &req)?;
    if hits.matches.is_empty() && !hits.pages.is_empty() {
        let scan = ocr_index::read(&pdf, Some(page - 1), None, false, false)?;
        return Ok(scan.slices.first().and_then(|s| unique_scan_rect(s, quote)));
    }
    let [hit] = hits.matches.as_slice() else {
        return Ok(None);
    };
    if hit.page != page {
        return Ok(None);
    }
    let rect = hit.rects.iter().copied().reduce(|a, b| {
        let x = a.x.min(b.x);
        let y = a.y.min(b.y);
        NormRect {
            x,
            y,
            w: (a.x + a.w).max(b.x + b.w) - x,
            h: (a.y + a.h).max(b.y + b.h) - y,
        }
    });
    Ok(rect)
}

#[cfg(not(any(target_os = "ios", target_os = "android")))]
pub fn pages(vault: &Path, path: &str, include_ocr: bool) -> Result<Vec<PageText>, AppError> {
    use crate::features::pdf::{locate::extract_text_in_pdf, ocr_index};
    const LIMIT: usize = 4 * 1024 * 1024;
    let Some(pdf) = paper_pdf(vault, path)? else {
        return Ok(Vec::new());
    };
    let mut result: Vec<PageText> = Vec::new();
    let mut size = 0;
    for sentence in extract_text_in_pdf(&std::fs::read(&pdf)?)? {
        let text = sentence.text.trim();
        if text.is_empty() {
            continue;
        }
        let last = result.last_mut().filter(|p| p.page == sentence.page);
        size += text.len() + usize::from(last.is_some());
        if size > LIMIT {
            return Err(AppError::message("PDF text exceeds 4 MiB"));
        }
        if let Some(last) = last {
            last.text.push(' ');
            last.text.push_str(text);
        } else {
            result.push(PageText {
                page: sentence.page,
                text: text.to_owned(),
                ocr: false,
            });
        }
    }
    if include_ocr {
        let native: std::collections::HashSet<_> = result.iter().map(|p| p.page).collect();
        for scan in ocr_index::text_pages(&pdf, LIMIT - size)? {
            let page = scan.page_index + 1;
            if !native.contains(&page) && !scan.text.trim().is_empty() {
                result.push(PageText {
                    page,
                    text: scan.text,
                    ocr: true,
                });
            }
        }
        result.sort_by_key(|p| p.page);
    }
    Ok(result)
}
