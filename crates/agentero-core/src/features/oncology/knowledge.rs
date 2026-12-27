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
    Policy,
    Submit {
        id: String,
        policy: String,
        input: String,
        share_for_review: bool,
        allow_model: bool,
        packet: ResearchPacket,
    },
    Inbox {
        after: Option<String>,
        waiting: bool,
    },
    Inspect {
        job: String,
    },
    Erase {
        job: String,
    },
    Decide {
        job: String,
        event: String,
        revision: u32,
        input: String,
        policy: String,
        votes: Vec<ResearchVote>,
    },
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

#[derive(serde::Serialize, serde::Deserialize, specta::Type)]
#[serde(deny_unknown_fields)]
pub struct ResearchPacket {
    version: u8,
    task: String,
    release: String,
    nodes: Vec<ResearchNode>,
    shapes: Vec<ResearchShape>,
    units: Vec<ResearchUnit>,
}

#[derive(serde::Serialize, serde::Deserialize, specta::Type)]
#[serde(deny_unknown_fields)]
struct ResearchNode {
    id: String,
    #[serde(rename = "type")]
    category: String,
    name: String,
}

#[derive(serde::Serialize, serde::Deserialize, specta::Type)]
#[serde(deny_unknown_fields)]
struct ResearchShape {
    id: String,
    from: String,
    to: String,
    name: String,
}

#[derive(serde::Serialize, serde::Deserialize, specta::Type)]
#[serde(deny_unknown_fields)]
struct ResearchUnit {
    id: String,
    doc: String,
    kind: String,
    text: String,
}

#[derive(serde::Serialize, serde::Deserialize, specta::Type)]
#[serde(deny_unknown_fields)]
pub struct ResearchVote {
    candidate: String,
    approve: bool,
    reason: String,
}

fn digest(key: &str) -> Result<&str, AppError> {
    if key.len() == 64 && key.bytes().all(|b| b.is_ascii_hexdigit()) {
        return Ok(key);
    }
    Err(invalid())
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
    let mut inbox = None;
    let body = match op {
        KnowledgeOp::Catalog => {
            path.push("catalogs").push("current");
            None
        }
        KnowledgeOp::Policy => {
            path.push("extractions").push("policy");
            None
        }
        KnowledgeOp::Submit {
            id,
            policy,
            input,
            share_for_review,
            allow_model,
            packet,
        } => {
            if !share_for_review
                || !allow_model
                || packet.version != 1
                || !matches!(packet.task.as_str(), "catalog" | "facts")
                || !(1..=4).contains(&packet.units.len())
                || packet.nodes.len() > 64
                || packet.shapes.len() > 16
                || packet.units.iter().any(|u| {
                    !(4..=850).contains(&u.text.encode_utf16().count())
                        || !matches!(u.kind.as_str(), "ocr" | "pdf" | "abstract")
                })
            {
                return Err(invalid());
            }
            digest(&packet.release)?;
            path.push("extractions");
            Some(
                json!({"id":uuid(&id)?,"policy":digest(&policy)?,"input":digest(&input)?,"share_for_review":true,
                "allow_model":true,"calls":1,"packet":packet}),
            )
        }
        KnowledgeOp::Inbox { after, waiting } => {
            if let Some(id) = &after {
                uuid(id)?;
            }
            path.push("extractions");
            inbox = Some((after, waiting));
            None
        }
        KnowledgeOp::Inspect { job } => {
            path.push("extractions").push(uuid(&job)?);
            None
        }
        KnowledgeOp::Erase { job } => {
            path.push("extractions").push(uuid(&job)?).push("stop");
            Some(json!({}))
        }
        KnowledgeOp::Decide {
            job,
            event,
            revision,
            input,
            policy,
            votes,
        } => {
            if !(1..=48).contains(&votes.len()) || revision == 0 {
                return Err(invalid());
            }
            for vote in &votes {
                uuid(&vote.candidate)?;
                if vote.reason.trim().is_empty() || vote.reason.encode_utf16().count() > 1000 {
                    return Err(invalid());
                }
            }
            path.push("extractions").push(uuid(&job)?).push("reviews");
            Some(
                json!({"event":uuid(&event)?,"revision":revision,"policy":digest(&policy)?,"input":digest(&input)?,"votes":votes}),
            )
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
    if let Some((after, waiting)) = inbox {
        let mut query = url.query_pairs_mut();
        query.append_pair("waiting", if waiting { "true" } else { "false" });
        if let Some(id) = after {
            query.append_pair("after", &id);
        }
    }
    if body.as_ref().is_some_and(|b| b.to_string().len() > 262144) {
        return Err(invalid());
    }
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
        .retry(reqwest::retry::never())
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
