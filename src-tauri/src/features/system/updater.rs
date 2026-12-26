//! Offline preview builds serve only the release notes shipped with this app.
//! Preserve the command signatures for windows built against the shared client.
use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use tauri::{ResourceId, Runtime, Webview};

const BUNDLED_CHANGELOG: &[u8] = include_bytes!("../../../../src/lib/update/changelog.json");

#[derive(Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub enum ChangelogRequest {
    Cached,
    Refresh,
    Force,
}

#[derive(Deserialize, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct Changelog {
    schema_version: u32,
    releases: Vec<ChangelogRelease>,
}

#[derive(Deserialize, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
struct ChangelogRelease {
    tag: String,
    release_date: String,
    summary: Option<ChangelogSummary>,
}

#[derive(Deserialize, Serialize, specta::Type)]
struct ChangelogSummary {
    en: String,
    #[serde(rename = "zh-CN")]
    zh_cn: String,
}

fn parse_changelog(bytes: &[u8]) -> Option<Changelog> {
    let mut changelog: Changelog = serde_json::from_slice(bytes).ok()?;
    if changelog.schema_version != 1 || changelog.releases.is_empty() {
        return None;
    }
    let mut tags = HashSet::new();
    let mut versions = Vec::with_capacity(changelog.releases.len());
    for release in changelog.releases.drain(..) {
        let version = stable_version(&release.tag)?;
        let date = chrono::NaiveDate::parse_from_str(&release.release_date, "%Y-%m-%d").ok()?;
        if !tags.insert(version.clone())
            || date.format("%Y-%m-%d").to_string() != release.release_date
            || release.summary.as_ref().is_some_and(|summary| {
                summary.en.trim().is_empty() || summary.zh_cn.trim().is_empty()
            })
        {
            return None;
        }
        versions.push((version, release));
    }
    versions.sort_unstable_by(|left, right| right.0.cmp(&left.0));
    versions.first()?.1.summary.as_ref()?;
    changelog.releases = versions.into_iter().map(|(_, release)| release).collect();
    Some(changelog)
}

fn stable_version(tag: &str) -> Option<semver::Version> {
    let version = semver::Version::parse(tag.strip_prefix('v')?).ok()?;
    (version.pre.is_empty() && version.build.is_empty()).then_some(version)
}

#[tauri::command]
pub async fn app_changelog(
    app: tauri::AppHandle,
    request: ChangelogRequest,
) -> Result<Option<Changelog>, crate::core::error::CommandError> {
    let _ = (app, request);
    Ok(parse_changelog(BUNDLED_CHANGELOG))
}

#[derive(Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct AppUpdate {
    rid: ResourceId,
    current_version: String,
    version: String,
    body: Option<String>,
}

#[tauri::command]
pub async fn app_update_check<R: Runtime>(
    webview: Webview<R>,
    proxy: Option<String>,
    retry_on_timeout: bool,
) -> Result<Option<AppUpdate>, crate::core::error::CommandError> {
    let _ = (webview, proxy, retry_on_timeout);
    Ok(None)
}
