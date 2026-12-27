//! On-demand literal lookup in one explicitly selected kind of reading file.
//! Never interpret a Markdown line or a PDF comment as a quotation from a paper.
use crate::{error::AppError, features::paper::catalog};
use regex::Regex;
use serde::Deserialize;
use std::{
    fs,
    io::{ErrorKind, Read},
    path::{Path, PathBuf},
};
use walkdir::WalkDir;

const FILE_LIMIT: u64 = 2 * 1024 * 1024;
const TOTAL_BYTES: u64 = 48 * 1024 * 1024;
const MAX_FILES: usize = 5000;
const MAX_ENTRIES: usize = 20000;
const MAX_HITS: usize = 60;

#[derive(Deserialize, specta::Type, Debug, Clone, Copy, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum ClueScope {
    Notes,
    PaperNotes,
    Comments,
}

#[derive(serde::Serialize, specta::Type, Debug)]
#[serde(rename_all = "camelCase")]
pub struct FileClue {
    pub path: String,
    pub paper_path: Option<String>,
    pub line: Option<u32>,
    pub page: Option<u32>,
    pub snippet: String,
}

#[derive(serde::Serialize, specta::Type, Debug, Default)]
pub struct ClueList {
    pub hits: Vec<FileClue>,
    pub scanned: u32,
    pub skipped: u32,
    pub limited: bool,
}

struct Search<'a> {
    vault: &'a Path,
    scope: ClueScope,
    term: Regex,
    bytes_left: u64,
    result: ClueList,
}

// Check every component: a symlink inside the vault can also cross scopes.
// Never follow directory junctions, hidden entries, or dependency trees.
fn visible(name: &str) -> bool {
    !name.is_empty()
        && !name.starts_with('.')
        && !matches!(name, "node_modules" | "source" | "marks")
        && !name.contains(['\\', ':', '\0'])
}

fn checked(vault: &Path, rel: &str) -> std::io::Result<PathBuf> {
    let mut path = vault.to_owned();
    for part in rel.split('/') {
        if part.is_empty() || part.starts_with('.') || part.contains(['\\', ':', '\0']) {
            return Err(ErrorKind::InvalidInput.into());
        }
        path.push(part);
        let meta = fs::symlink_metadata(&path)?;
        if meta.is_symlink() || (meta.is_dir() && crate::fs::is_linked_dir(&path)) {
            return Err(ErrorKind::PermissionDenied.into());
        }
    }
    if !path.canonicalize()?.starts_with(vault) {
        return Err(ErrorKind::PermissionDenied.into());
    }
    Ok(path)
}

fn snippet(term: &Regex, text: &str) -> Option<String> {
    let range = term.find(text)?;
    let before = &text[..range.start()];
    let from = before.char_indices().rev().nth(75).map_or(0, |(i, _)| i);
    let end = text[range.end()..]
        .char_indices()
        .nth(110)
        .map_or(text.len(), |(i, _)| range.end() + i);
    Some(format!(
        "{}{}{}",
        if from == 0 { "" } else { "…" },
        text[from..end].trim(),
        if end == text.len() { "" } else { "…" }
    ))
}

// Imported NOTES.md commonly starts with generated aliases, a heading and
// an abstract (possibly machine-translated). Do not rediscover that template
// as a personal recollection. Other notes can contain AI or pasted text too.
fn markdown(term: &Regex, body: &str, title: Option<&str>) -> Option<(u32, String)> {
    let mut lines = body
        .trim_start_matches('\u{feff}')
        .lines()
        .enumerate()
        .peekable();
    if lines.next_if(|(_, line)| line.trim() == "---").is_some() {
        lines.find(|(_, line)| matches!(line.trim(), "---" | "..."))?;
    }
    if let Some(title) = title {
        while lines.next_if(|(_, line)| line.trim().is_empty()).is_some() {}
        if lines
            .next_if(|(_, line)| {
                line.trim().strip_prefix("# ").map(str::trim) == Some(title.trim())
            })
            .is_some()
        {
            while lines.next_if(|(_, line)| line.trim().is_empty()).is_some() {}
            if lines
                .peek()
                .is_some_and(|(_, line)| line.trim_start().starts_with('>'))
            {
                lines.find(|(_, line)| line.trim().is_empty());
            }
        }
    }
    lines.find_map(|(i, raw)| snippet(term, raw).map(|s| (i as u32 + 1, s)))
}

#[derive(Deserialize)]
struct TransferItem {
    #[serde(default)]
    annotation: Option<Annotation>,
    #[serde(default, rename = "commitState")]
    state: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Annotation {
    #[serde(rename = "type")]
    kind: i32,
    page_index: u32,
    id: String,
    contents: Option<String>,
    custom: Option<AnnotationScope>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct AnnotationScope {
    source_pdf_key: Option<String>,
}

// Mirror text markup in src/lib/pdf/highlight/annotation-store.ts. Only a
// main-PDF text comment can give a clue. Exclude the highlight text, replies,
// other PDFs, visual conversations, translations, and image data.
fn comment(term: &Regex, text: &str) -> serde_json::Result<Option<(u32, String)>> {
    let items: Vec<TransferItem> = serde_json::from_str(text)?;
    Ok(items.into_iter().find_map(|item| {
        let a = item.annotation?;
        if !matches!(a.kind, 9 | 10)
            || a.id.trim().is_empty()
            || item.state.as_deref() == Some("deleted")
        {
            return None;
        }
        let key = a.custom.as_ref().and_then(|v| v.source_pdf_key.as_deref());
        if !matches!(key, None | Some("main" | "")) {
            return None;
        }
        Some((a.page_index.checked_add(1)?, snippet(term, &a.contents?)?))
    }))
}

impl Search<'_> {
    fn full(&mut self) -> bool {
        if self.result.hits.len() >= MAX_HITS
            || self.result.scanned as usize >= MAX_FILES
            || self.bytes_left == 0
        {
            self.result.limited = true;
        }
        self.result.limited
    }

    fn read(&mut self, rel: &str) -> std::io::Result<String> {
        let path = checked(self.vault, rel)?;
        let meta = fs::symlink_metadata(&path)?;
        if !meta.is_file() || meta.len() > FILE_LIMIT {
            return Err(ErrorKind::InvalidData.into());
        }
        if meta.len() > self.bytes_left {
            self.result.limited = true;
            return Err(ErrorKind::InvalidData.into());
        }
        let mut raw = Vec::new();
        let len = fs::File::open(path)?
            .take(FILE_LIMIT.min(self.bytes_left) + 1)
            .read_to_end(&mut raw)?;
        self.bytes_left = self.bytes_left.saturating_sub(len as u64);
        if len as u64 != meta.len() || raw.contains(&0) {
            return Err(ErrorKind::InvalidData.into());
        }
        String::from_utf8(raw).map_err(|_| ErrorKind::InvalidData.into())
    }

    fn inspect(&mut self, path: String, owner: Option<(&str, &str)>) {
        let body = match self.read(&path) {
            Ok(body) => body,
            Err(e) => {
                if e.kind() != ErrorKind::NotFound {
                    self.result.skipped += 1;
                }
                return;
            }
        };
        self.result.scanned += 1;
        let (line, page, snippet) = if self.scope == ClueScope::Comments {
            match comment(&self.term, &body) {
                Ok(Some((page, s))) => (None, Some(page), s),
                Ok(None) => return,
                Err(_) => {
                    self.result.skipped += 1;
                    return;
                }
            }
        } else {
            let Some((line, s)) = markdown(&self.term, &body, owner.map(|(_, t)| t)) else {
                return;
            };
            (Some(line), None, s)
        };
        self.result.hits.push(FileClue {
            path,
            paper_path: owner.map(|(p, _)| p.to_owned()),
            line,
            page,
            snippet,
        });
    }

    fn ordinary_notes(&mut self) {
        let root = match checked(self.vault, "notes") {
            Ok(path) if path.is_dir() => path,
            Err(err) if err.kind() == ErrorKind::NotFound => return,
            _ => {
                self.result.skipped += 1;
                return;
            }
        };
        let mut count = 0;
        let mut entries = WalkDir::new(root)
            .follow_links(false)
            .follow_root_links(false)
            .into_iter();
        while let Some(file) = entries.next() {
            count += 1;
            if self.full() || count > MAX_ENTRIES {
                self.result.limited = true;
                break;
            }
            let Ok(entry) = file else {
                self.result.skipped += 1;
                continue;
            };
            if entry.depth() > 16
                || !entry.file_name().to_str().is_some_and(visible)
                || entry.path_is_symlink()
                || (entry.file_type().is_dir() && crate::fs::is_linked_dir(entry.path()))
            {
                if entry.file_type().is_dir() {
                    entries.skip_current_dir();
                }
                self.result.skipped += 1;
                continue;
            }
            if !entry.file_type().is_file()
                || !entry
                    .path()
                    .extension()
                    .is_some_and(|ext| ext.eq_ignore_ascii_case("md"))
            {
                continue;
            }
            if let Ok(rel) = entry.path().strip_prefix(self.vault) {
                self.inspect(rel.to_string_lossy().replace('\\', "/"), None);
            }
        }
    }

    fn linked_notes(&mut self) -> Result<(), AppError> {
        // A catalog path, not a similarly named folder, determines ownership.
        // Release the database connection before reading any file contents.
        let papers = catalog::with_catalog(self.vault, |db| {
            let mut stmt = db.prepare(
                "SELECT path, title FROM papers ORDER BY updated_at DESC, path LIMIT ?1",
            )?;
            let rows = stmt.query_map([MAX_ENTRIES as i64 + 1], |r| {
                Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?))
            })?;
            Ok(rows.collect::<Result<Vec<_>, _>>()?)
        })?;
        let file = if self.scope == ClueScope::Comments {
            "marks/annotations.json"
        } else {
            "NOTES.md"
        };
        for (i, (path, title)) in papers.iter().enumerate() {
            if self.full() || i >= MAX_ENTRIES {
                self.result.limited = true;
                break;
            }
            if !path.split('/').all(visible) {
                self.result.skipped += 1;
                continue;
            }
            self.inspect(format!("{path}/{file}"), Some((path, title)));
        }
        Ok(())
    }
}

pub fn search(vault: &Path, scope: ClueScope, phrase: &str) -> Result<ClueList, AppError> {
    let phrase = phrase.trim();
    if phrase.is_empty() || phrase.chars().count() > 100 || phrase.contains(['\n', '\r', '\0']) {
        return Err(AppError::message("Enter a short literal phrase"));
    }
    let term = regex::RegexBuilder::new(&regex::escape(phrase))
        .case_insensitive(true)
        .build()
        .map_err(|_| AppError::message("Invalid search phrase"))?;
    let mut query = Search {
        vault: &vault.canonicalize()?,
        scope,
        term,
        bytes_left: TOTAL_BYTES,
        result: ClueList::default(),
    };
    if scope == ClueScope::Notes {
        query.ordinary_notes();
    } else {
        query.linked_notes()?;
    }
    Ok(query.result)
}
