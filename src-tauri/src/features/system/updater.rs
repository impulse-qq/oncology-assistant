use crate::core::error::CommandError;
use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use tauri::utils::{config::BundleType, platform::bundle_type};
use tauri::{Manager, ResourceId, Runtime, Webview};
use tauri_plugin_updater::UpdaterExt;

#[cfg(windows)]
pub struct BeforeUpdateExit(pub std::sync::Arc<dyn Fn() + Send + Sync>);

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
    if !matches!(webview.label(), "settings" | "main") {
        return Err(CommandError::message("Unexpected updater window"));
    }
    let bundle = bundle_type();
    if !matches!(
        bundle,
        Some(BundleType::Nsis | BundleType::AppImage | BundleType::Deb | BundleType::Pacman)
    ) || !cfg!(target_arch = "x86_64")
    {
        return Err(CommandError::message("Unsupported update target"));
    }
    let mut builder = webview.updater_builder();
    // Pacman is packaged by our release pipeline, outside Tauri's installer list.
    if matches!(bundle, Some(BundleType::Pacman)) {
        builder = builder.target("linux-x86_64-pacman");
    }
    if let Some(proxy) = proxy {
        builder = builder
            .proxy(url::Url::parse(&proxy).map_err(|_| CommandError::message("Invalid proxy"))?);
    }
    #[cfg(windows)]
    {
        let shutdown = webview.state::<BeforeUpdateExit>().inner().0.clone();
        builder = builder.on_before_exit(move || shutdown());
    }
    let updater = builder
        .build()
        .map_err(|err| CommandError::message(err.to_string()))?;
    let timeout = std::time::Duration::from_secs(20);
    let mut result = tokio::time::timeout(timeout, updater.check()).await;
    if retry_on_timeout && result.is_err() {
        result = tokio::time::timeout(timeout, updater.check()).await;
    }
    let Some(mut update) = result
        .map_err(|_| CommandError::message("Update check timed out"))?
        .map_err(|err| CommandError::message(err.to_string()))?
    else {
        return Ok(None);
    };
    let version = &update.version;
    let filename = match bundle {
        Some(BundleType::Nsis) => format!("Oncology-Assistant_{version}_x64-setup.exe"),
        Some(BundleType::AppImage) => format!("Oncology-Assistant-{version}-x86_64.AppImage"),
        Some(BundleType::Pacman) => {
            format!("oncology-assistant-bin-{version}-1-x86_64.pkg.tar.zst")
        }
        Some(BundleType::Deb) => format!("Oncology-Assistant_{version}_amd64.deb"),
        _ => return Err(CommandError::message("Unsupported installer")),
    };
    let expected = format!(
        "https://github.com/impulse-qq/oncology-assistant/releases/download/v{version}/{filename}"
    );
    if stable_version(&format!("v{version}")).is_none()
        || update.download_url.as_str() != expected
        || update.signature.is_empty()
    {
        return Err(CommandError::message("Invalid update manifest"));
    }
    update.timeout = Some(std::time::Duration::from_secs(3600));
    Ok(Some(AppUpdate {
        current_version: update.current_version.clone(),
        version: update.version.clone(),
        body: update.body.clone(),
        rid: webview.resources_table().add(update),
    }))
}

#[derive(Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct UpdateProgress {
    downloaded: u64,
    total: Option<u64>,
    installing: bool,
}

#[tauri::command]
pub async fn app_update_install<R: Runtime>(
    webview: Webview<R>,
    rid: ResourceId,
    on_progress: tauri::ipc::Channel<UpdateProgress>,
) -> Result<(), CommandError> {
    // Only consume the checked native resource once. The webview cannot supply
    // a URL, installer path, command line, or replacement signing key.
    let update = webview
        .resources_table()
        .take::<tauri_plugin_updater::Update>(rid)
        .map_err(|err| CommandError::message(err.to_string()))?;
    // Settings can be reopened in another webview while a download is running.
    static INSTALL: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());
    let _guard = INSTALL
        .try_lock()
        .map_err(|_| CommandError::message("Update already running"))?;
    let mut downloaded = 0;
    let mut last_sent = None;
    let bytes = update
        .download(
            |chunk, total| {
                downloaded += chunk as u64;
                let now = std::time::Instant::now();
                if last_sent.is_none_or(|last| now.duration_since(last).as_millis() >= 150)
                    || total == Some(downloaded)
                {
                    last_sent = Some(now);
                    let _ = on_progress.send(UpdateProgress {
                        downloaded,
                        total,
                        installing: false,
                    });
                }
            },
            || {},
        )
        .await
        .map_err(|err| CommandError::message(err.to_string()))?;
    // download() verifies both the artifact and the signed version before returning.
    let _ = on_progress.send(UpdateProgress {
        downloaded,
        total: Some(downloaded),
        installing: true,
    });
    tokio::task::spawn_blocking(move || {
        #[cfg(target_os = "linux")]
        if matches!(bundle_type(), Some(BundleType::Pacman)) {
            use std::io::Write;
            let mut file = tempfile::Builder::new()
                .suffix(".pkg.tar.zst")
                .tempfile_in("/tmp")?;
            file.write_all(&bytes)?;
            let status = std::process::Command::new("/usr/bin/pkexec")
                .args(["/usr/bin/pacman", "-U", "--noconfirm"])
                .arg(file.path())
                .status()?;
            if !status.success() {
                return Err(CommandError::message(
                    "Pacman update failed or was cancelled",
                ));
            }
            return Ok(());
        }
        update
            .install(bytes)
            .map_err(|err| CommandError::message(err.to_string()))
    })
    .await
    .map_err(|err| CommandError::message(err.to_string()))??;
    // Windows exits through NSIS. On Linux the settings webview may have
    // closed during download, so request restart from the application itself.
    webview.app_handle().request_restart();
    Ok(())
}
