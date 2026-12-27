//! PubMed entry-date search, deliberately separate from fuzzy title matching.
use crate::error::AppError;
use crate::features::scholar_api::{client, sources::pubmed::*};
use chrono::NaiveDate;
use serde::Serialize;
use specta::Type;

const LIMIT: usize = 100;
static GATE: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());

#[derive(Debug, Serialize, Type)]
pub struct TrialIndex {
    pub pmid: String,
    pub ncts: Vec<String>,
}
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
    pub indexes: Vec<TrialIndex>,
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
    Ok(format!("{EUTILS_BASE}/esearch.fcgi?db=pubmed&term={}&datetype=edat&mindate={}&maxdate={}&sort=relevance&retmax={LIMIT}&retmode=json&email={}&tool={TOOL}{}",
        urlencoding::encode(query), from.format("%Y/%m/%d"), to.format("%Y/%m/%d"), ncbi_contact(), env_api_key_suffix()))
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

/// PubMed may return inline JATS presentation and numeric XML entities.
/// Keep inequalities and make superscripts explicit in the plain-text exports.
fn plain_text(mut text: String) -> String {
    for tag in [
        "<i>",
        "</i>",
        "<b>",
        "</b>",
        "<u>",
        "</u>",
        "<em>",
        "</em>",
        "<strong>",
        "</strong>",
    ] {
        text = text.replace(tag, "");
    }
    let text = text
        .replace("<sup>", "^(")
        .replace("</sup>", ")")
        .replace("<sub>", "_(")
        .replace("</sub>", ")")
        .replace("<br/>", "\n");
    crate::features::paper::discovery::coolpapers::decode_entities(&text)
}

fn valid_pmid(id: &str) -> bool {
    (1..=12).contains(&id.len()) && !id.starts_with('0') && id.bytes().all(|b| b.is_ascii_digit())
}

// Restrict the path to MedlineCitation/Article. A number in an abstract,
// author affiliation or a cited paper is not a PubMed secondary source ID.
// Strip the NLM document type before parsing, without enabling DTDs.
fn trial_indexes(xml: &str, requested: &[String]) -> Option<Vec<TrialIndex>> {
    let start = xml.find("<PubmedArticleSet")?;
    let doc = roxmltree::Document::parse(&xml[start..]).ok()?;
    let mut result = Vec::new();
    for item in doc
        .root_element()
        .children()
        .filter(|n| n.has_tag_name("PubmedArticle"))
    {
        let Some(citation) = item.children().find(|n| n.has_tag_name("MedlineCitation")) else {
            continue;
        };
        let Some(id) = citation
            .children()
            .find(|n| n.has_tag_name("PMID"))
            .and_then(|n| n.text())
            .map(str::trim)
        else {
            continue;
        };
        if !valid_pmid(id) || !requested.iter().any(|s| s == id) {
            continue;
        }
        let Some(article) = citation.children().find(|n| n.has_tag_name("Article")) else {
            continue;
        };
        let mut ncts = Vec::new();
        for bank in article
            .children()
            .filter(|n| n.has_tag_name("DataBankList"))
            .flat_map(|n| n.children())
            .filter(|n| n.has_tag_name("DataBank"))
        {
            if !bank.children().any(|n| {
                n.has_tag_name("DataBankName")
                    && n.text()
                        .is_some_and(|v| v.trim().eq_ignore_ascii_case("ClinicalTrials.gov"))
            }) {
                continue;
            }
            for value in bank
                .children()
                .filter(|n| n.has_tag_name("AccessionNumberList"))
                .flat_map(|n| n.children())
                .filter(|n| n.has_tag_name("AccessionNumber"))
                .filter_map(|n| n.text())
                .map(str::trim)
            {
                if value
                    .strip_prefix("NCT")
                    .is_some_and(|s| s.len() == 8 && s.bytes().all(|b| b.is_ascii_digit()))
                {
                    ncts.push(value.to_owned());
                }
            }
        }
        ncts.sort_unstable();
        ncts.dedup();
        result.push(TrialIndex {
            pmid: id.to_owned(),
            ncts,
        });
    }
    Some(result)
}

pub async fn indexes(pmids: Vec<String>) -> Result<Vec<TrialIndex>, AppError> {
    if !(1..=LIMIT).contains(&pmids.len()) || !pmids.iter().all(|p| valid_pmid(p)) {
        return Err(AppError::message("Select 1–100 valid PMIDs"));
    }
    let _permit = GATE.lock().await;
    let xml = fetch_xml_by_pmids(&pmids)
        .await
        .map_err(|_| AppError::message("PubMed request failed. Check network or retry later."))?;
    trial_indexes(&xml, &pmids).ok_or_else(|| AppError::message("PubMed trial index unavailable"))
}

pub async fn search(query: &str, start: &str, end: &str) -> Result<Discovery, AppError> {
    let url = search_url(query, start, end)?;
    let _permit = GATE.lock().await;
    // Avoid leaking NCBI_API_KEY from transport error URLs.
    let failed = |_| AppError::message("PubMed request failed. Check network or retry later.");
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
    let mut indexes = Vec::new();
    if !ids.is_empty() {
        let xml = fetch_xml_by_pmids(&ids).await.map_err(failed)?;
        indexes = trial_indexes(&xml, &ids).unwrap_or_default();
        for p in parse_articles(&xml) {
            if let Some(pmid) = p.identifiers.pmid.filter(|s| ids.contains(s)) {
                articles.push(Article {
                    pmid,
                    doi: p.identifiers.doi,
                    title: plain_text(p.title),
                    journal: p.venue.map(plain_text),
                    date: p.date.or_else(|| p.year.map(|n| n.to_string())),
                    summary: p.abstract_text.map(plain_text),
                });
            }
        }
        // Keep ESearch's order even when EFetch returns records in a different order.
        articles.sort_by_key(|a| ids.iter().position(|id| id == &a.pmid));
        if articles.is_empty() {
            return Err(AppError::message(
                "PubMed metadata is unavailable. Retry later.",
            ));
        }
    }
    Ok(Discovery {
        total,
        indexes,
        articles,
        translated: r["querytranslation"].as_str().map(str::to_owned),
        warnings,
    })
}
