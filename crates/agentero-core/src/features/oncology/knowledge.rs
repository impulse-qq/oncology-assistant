//! Bounded calls to the optional research service. Link synchronization has
//! no free-text field and never accepts a local path, note or question.
use super::model::service_base;
use crate::error::AppError;
use reqwest::Url;
use serde_json::{json, Value};
use std::time::Duration;

#[derive(serde::Deserialize, specta::Type)]
#[serde(rename_all = "camelCase", tag = "kind", deny_unknown_fields)]
pub enum KnowledgeOp {
    Catalog,
    Changes {
        after: u32,
    },
    Publish {
        event: String,
        id: String,
        pmid: String,
        study: String,
        role: String,
    },
    Withdraw {
        event: String,
        id: String,
        expected: u32,
    },
    Related {
        pmid: String,
        after: Option<String>,
        snapshot: Option<u32>,
    },
}

struct Request {
    url: Url,
    private: bool,
    body: Option<Value>,
}

fn invalid() -> AppError {
    AppError::message("Invalid knowledge service request")
}

fn uuid(id: &str) -> Result<&str, AppError> {
    if id.len() != 36 || uuid::Uuid::parse_str(id).is_err() {
        return Err(invalid());
    }
    Ok(id)
}
fn paper(id: &str) -> Result<&str, AppError> {
    if id.is_empty()
        || id.len() > 12
        || id.starts_with('0')
        || !id.bytes().all(|c| c.is_ascii_digit())
    {
        return Err(invalid());
    }
    Ok(id)
}

fn prepare(base: &str, library: &str, op: KnowledgeOp) -> Result<Request, AppError> {
    let mut url = service_base(base)?;
    let private = !matches!(op, KnowledgeOp::Catalog);
    let mut path = url.path_segments_mut().map_err(|_| invalid())?;
    path.pop_if_empty().push("v1");
    if private {
        path.push("libraries").push(uuid(library)?);
    }
    let mut after_cursor = None;
    let body = match op {
        KnowledgeOp::Catalog => {
            path.push("catalogs").push("current");
            None
        }
        KnowledgeOp::Changes { after } => {
            path.push("changes");
            after_cursor = Some(after);
            None
        }
        KnowledgeOp::Publish {
            event,
            id,
            pmid,
            study,
            role,
        } => {
            if !matches!(
                role.as_str(),
                "primary" | "subgroup" | "followup" | "secondary" | "other"
            ) || !study
                .strip_prefix("NCT")
                .is_some_and(|s| s.len() == 8 && s.bytes().all(|c| c.is_ascii_digit()))
            {
                return Err(invalid());
            }
            path.push("changes");
            Some(
                json!({"action":"publish","event":uuid(&event)?,"id":uuid(&id)?,"pmid":paper(&pmid)?,"study":study,"role":role,"expected":0}),
            )
        }
        KnowledgeOp::Withdraw {
            event,
            id,
            expected,
        } => {
            if expected == 0 {
                return Err(invalid());
            }
            path.push("changes");
            Some(
                json!({"action":"withdraw","event":uuid(&event)?,"id":uuid(&id)?,"expected":expected}),
            )
        }
        KnowledgeOp::Related {
            pmid,
            after,
            snapshot,
        } => {
            if let Some(cursor) = &after {
                paper(cursor)?;
            }
            path.push("related");
            Some(json!({"pmid":paper(&pmid)?,"limit":50,"after":after,"snapshot":snapshot}))
        }
    };
    drop(path);
    if let Some(cursor) = after_cursor {
        url.query_pairs_mut()
            .append_pair("after", &cursor.to_string())
            .append_pair("limit", "200");
    }
    Ok(Request { url, private, body })
}

pub async fn execute(
    base: &str,
    library: &str,
    token: &str,
    op: KnowledgeOp,
) -> Result<String, AppError> {
    let Request { url, private, body } = prepare(base, library, op)?;
    let mut builder = crate::http::client_builder()
        .timeout(Duration::from_secs(45))
        .redirect(reqwest::redirect::Policy::none());
    if matches!(url.host_str(), Some("127.0.0.1" | "localhost" | "[::1]")) {
        builder = builder.no_proxy();
    }
    let client = builder
        .build()
        .map_err(|_| AppError::message("Cannot initialize knowledge service connection"))?;
    let mut request = match body {
        Some(value) => client.post(url).json(&value),
        None => client.get(url),
    };
    if private {
        let secret = token.trim();
        if !(32..=128).contains(&secret.len())
            || !secret
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_'))
        {
            return Err(invalid());
        }
        request = request.bearer_auth(secret);
    }
    let mut response = request
        .send()
        .await
        .map_err(|_| AppError::message("Knowledge service unavailable"))?;
    if !response.status().is_success() {
        return Err(AppError::message(format!(
            "Knowledge service HTTP {}",
            response.status().as_u16()
        )));
    }
    let mut data = Vec::new();
    let limit = if private {
        2 * 1024 * 1024
    } else {
        6 * 1024 * 1024
    };
    while let Some(chunk) = response
        .chunk()
        .await
        .map_err(|_| AppError::message("Knowledge response interrupted"))?
    {
        if data.len() + chunk.len() > limit {
            return Err(AppError::message("Knowledge response too large"));
        }
        data.extend_from_slice(&chunk);
    }
    String::from_utf8(data).map_err(|_| AppError::message("Invalid knowledge response"))
}
