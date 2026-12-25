//! PubMed entry-date search, deliberately separate from fuzzy title matching.
use crate::error::AppError;
use crate::features::scholar_api::{client, sources::pubmed::*};
use chrono::NaiveDate;
use serde::Serialize;
use specta::Type;
use std::time::Duration;

const LIMIT: usize = 100;
#[derive(Debug, Serialize, Type)]
pub struct Article {
    pub pmid: String,
    pub doi: Option<String>,
    pub title: String,
    pub journal: Option<String>,
    pub date: Option<String>,
    pub summary: Option<String>,
}
#[derive(Debug, Serialize, Type)]
pub struct Discovery {
    pub total: u32,
    pub articles: Vec<Article>,
    pub translated: Option<String>,
    pub warnings: Vec<String>,
}

fn search_url(query: &str, start: &str, end: &str) -> Result<String, AppError> {
    let query = query.trim();
    if query.is_empty() || query.chars().count() > 500 {
        return Err(AppError::message(
            "PubMed query must contain 1–500 characters",
        ));
    }
    let date = |s: &str| {
        NaiveDate::parse_from_str(s, "%Y-%m-%d")
            .map_err(|_| AppError::message("Invalid search date"))
    };
    let (from, to) = (date(start)?, date(end)?);
    if !(0..=365).contains(&(to - from).num_days()) {
        return Err(AppError::message(
            "Invalid PubMed date range (maximum 366 days)",
        ));
    }
    Ok(format!("{EUTILS_BASE}/esearch.fcgi?db=pubmed&term={}&datetype=edat&mindate={}&maxdate={}&retmax={LIMIT}&retmode=json&email={EMAIL}&tool={TOOL}{}",
        urlencoding::encode(query), from.format("%Y/%m/%d"), to.format("%Y/%m/%d"), env_api_key_suffix()))
}

fn parse_hits(v: &serde_json::Value) -> Result<(u32, Vec<String>), AppError> {
    let r = &v["esearchresult"];
    if v.get("error").is_some() || r.get("ERROR").is_some() || r.get("errorlist").is_some() {
        return Err(AppError::message(
            "PubMed rejected a search term. Check fields and spelling.",
        ));
    }
    let invalid = || AppError::message("Incomplete PubMed search response");
    let total = r["count"]
        .as_str()
        .and_then(|s| s.parse::<u32>().ok())
        .ok_or_else(invalid)?;
    let ids = r["idlist"]
        .as_array()
        .ok_or_else(invalid)?
        .iter()
        .map(|id| {
            id.as_str()
                .filter(|s| !s.is_empty() && s.len() <= 12 && s.bytes().all(|b| b.is_ascii_digit()))
                .map(str::to_owned)
                .ok_or_else(invalid)
        })
        .collect::<Result<Vec<_>, _>>()?;
    if ids.len() != (total as usize).min(LIMIT) {
        return Err(invalid());
    }
    Ok((total, ids))
}

pub async fn search(query: &str, start: &str, end: &str) -> Result<Discovery, AppError> {
    static GATE: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());
    let url = search_url(query, start, end)?;
    let _permit = GATE.lock().await;
    // Avoid leaking NCBI_API_KEY from transport error URLs.
    let failed = |_| AppError::message("PubMed request failed. Check network or retry later.");
    tokio::time::sleep(Duration::from_millis(350)).await;
    let response = client::get_json(&url).await.map_err(failed)?;
    let (total, ids) = parse_hits(&response)?;
    let r = &response["esearchresult"];
    let warnings = r["warninglist"]
        .as_object()
        .into_iter()
        .flat_map(|m| m.values())
        .filter_map(|v| v.as_array())
        .flatten()
        .filter_map(|v| v.as_str().map(str::to_owned))
        .collect();
    let mut articles = Vec::new();
    if !ids.is_empty() {
        tokio::time::sleep(Duration::from_millis(350)).await;
        let records = fetch_by_pmids(&ids).await.map_err(failed)?;
        for p in records {
            if let Some(pmid) = p.identifiers.pmid.filter(|s| ids.contains(s)) {
                articles.push(Article {
                    pmid,
                    doi: p.identifiers.doi,
                    title: p.title,
                    journal: p.venue,
                    date: p.date.or_else(|| p.year.map(|n| n.to_string())),
                    summary: p.abstract_text,
                });
            }
        }
        if articles.is_empty() {
            return Err(AppError::message(
                "PubMed metadata is unavailable. Retry later.",
            ));
        }
    }
    Ok(Discovery {
        total,
        articles,
        translated: r["querytranslation"].as_str().map(str::to_owned),
        warnings,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    #[test]
    fn date_range_and_query_are_explicit() {
        let q = search_url("lung & breast", "2026-02-01", "2026-02-28").unwrap();
        assert!(q.contains(
            "term=lung%20%26%20breast&datetype=edat&mindate=2026/02/01&maxdate=2026/02/28"
        ));
        assert!(search_url("c", "2026-02-29", "2026-03-02").is_err());
        assert!(search_url("c", "2026-03-02", "2026-03-01").is_err());
        assert!(search_url(" ", "2026-03-01", "2026-03-02").is_err());
    }
    #[test]
    fn missing_results_are_not_empty_searches() {
        for r in [
            json!({}),
            json!({"count":"1","idlist":[]}),
            json!({"count":"1","idlist":["5&evil"]}),
            json!({"count":"0","idlist":[],"errorlist":{"fieldsnotfound":["invalid"]}}),
        ] {
            assert!(parse_hits(&json!({"esearchresult":r})).is_err());
        }
        assert_eq!(
            parse_hits(&json!({"esearchresult":{"count":"0","idlist":[]}}))
                .unwrap()
                .0,
            0
        );
    }
}
