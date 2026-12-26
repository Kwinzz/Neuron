//! Codex subscription limits asked to the account itself: `codex app-server`, `account/rateLimits/read` (0 tokens).
//!
//! The session files only carry limits written during a turn: after a change of plan or account, or a window reset,
//! they kept describing the old subscription until Codex worked again.

use std::process::Stdio;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, AtomicI64, Ordering};
use std::time::Duration;

use serde_json::{Value, json};
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};

use crate::agents::antigravity::quota::QUOTAS_CHANGED_EVENT;
use crate::agents::events::AgentKind;
use crate::agents::process::{command, spawn_error};
use crate::agents::{RateLimitWindow, kill_process_tree};
use crate::db::Db;
use crate::error::{AppError, AppResult};
use crate::events::{self, EventSink};
use crate::util::now_ms;

const RUN_TIMEOUT: Duration = Duration::from_secs(20);
/// Refreshes are skipped when the last one is more recent than this.
const MIN_REFRESH_MS: i64 = 60_000;
const READ_ID: i64 = 2;

static REFRESHING: AtomicBool = AtomicBool::new(false);
static LAST_REFRESH: AtomicI64 = AtomicI64::new(0);

/// Windows of an `account/rateLimits/read` result.
pub fn parse(result: &Value) -> Vec<RateLimitWindow> {
    let Some(limits) = result.get("rateLimits") else { return Vec::new() };
    ["primary", "secondary"]
        .iter()
        .filter_map(|key| {
            let w = limits.get(*key)?;
            Some(RateLimitWindow {
                window: super::limits::window_name(w.get("windowDurationMins")?.as_u64()?),
                utilization: (w.get("usedPercent")?.as_f64()? / 100.0).clamp(0.0, 1.0),
                resets_at: w.get("resetsAt").and_then(Value::as_i64).map(|s| s * 1000),
                ..Default::default()
            })
        })
        .collect()
}

/// Stops the server (npm installs run it behind a `.cmd` shim: the whole tree) whichever way the exchange ends.
struct KillOnDrop(Option<u32>);

impl Drop for KillOnDrop {
    fn drop(&mut self) {
        if let Some(pid) = self.0 {
            kill_process_tree(pid);
        }
    }
}

async fn read() -> AppResult<Vec<RateLimitWindow>> {
    let bin = std::env::var("NEURON_CODEX_BIN").unwrap_or_else(|_| "codex".into());
    let mut child = command(&bin, &["app-server".into()], &std::env::temp_dir())
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|e| spawn_error(&bin, e))?;
    let _guard = KillOnDrop(child.id());
    let unreadable =
        || AppError::Other(crate::tr!("codex app-server : réponse illisible", "codex app-server: unreadable answer"));
    let (Some(mut stdin), Some(stdout)) = (child.stdin.take(), child.stdout.take()) else { return Err(unreadable()) };
    let version = env!("CARGO_PKG_VERSION");
    let hello = json!({"id": 1, "method": "initialize",
        "params": {"clientInfo": {"name": "neuron", "title": "Neuron", "version": version}}});
    stdin.write_all(format!("{hello}\n").as_bytes()).await?;
    let mut lines = BufReader::new(stdout).lines();
    while let Some(line) = lines.next_line().await? {
        let Ok(message) = serde_json::from_str::<Value>(&line) else { continue };
        match message.get("id").and_then(Value::as_i64) {
            Some(1) if message.get("result").is_some() => {
                let ready = json!({"method": "initialized"});
                let ask = json!({"id": READ_ID, "method": "account/rateLimits/read"});
                stdin.write_all(format!("{ready}\n{ask}\n").as_bytes()).await?;
            }
            Some(READ_ID) if message.get("result").is_some() => return Ok(parse(&message["result"])),
            Some(1 | READ_ID) => {
                let detail = message.pointer("/error/message").and_then(Value::as_str).unwrap_or("?");
                return Err(AppError::Other(format!("codex app-server: {detail}")));
            }
            _ => {}
        }
    }
    Err(unreadable())
}

/// Background refresh (at startup, periodically, when Home opens). Silent when Codex is missing, logged out or too old.
pub async fn refresh(db: Db, events: Arc<dyn EventSink>) {
    if now_ms() - LAST_REFRESH.load(Ordering::Relaxed) < MIN_REFRESH_MS || REFRESHING.swap(true, Ordering::AcqRel) {
        return;
    }
    struct Reset;
    impl Drop for Reset {
        fn drop(&mut self) {
            REFRESHING.store(false, Ordering::Release);
        }
    }
    let _reset = Reset;
    let answer = tokio::time::timeout(RUN_TIMEOUT, read()).await;
    LAST_REFRESH.store(now_ms(), Ordering::Relaxed);
    let windows = match answer {
        Ok(Ok(windows)) if !windows.is_empty() => windows,
        Ok(Ok(_)) => return,
        Ok(Err(err)) => return tracing::debug!(%err, "codex limits unavailable"),
        Err(_) => return tracing::debug!("codex limits: no answer in time"),
    };
    let saved =
        db.call(move |c| crate::db::providers::store_live_windows(c, AgentKind::Codex, &windows, now_ms())).await;
    match saved {
        Ok(()) => events::emit(events.as_ref(), QUOTAS_CHANGED_EVENT, &()),
        Err(err) => tracing::warn!(%err, "codex limits not saved"),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_the_account_windows() {
        // Real answer of codex-cli 0.180.0 (Plus plan).
        let plus = json!({"rateLimits": {"limitId": "codex",
            "primary": {"usedPercent": 1, "windowDurationMins": 300, "resetsAt": 1_798_328_635},
            "secondary": {"usedPercent": 0, "windowDurationMins": 10080, "resetsAt": 1_798_915_435},
            "planType": "plus"}});
        let w = parse(&plus);
        assert_eq!(w.iter().map(|w| w.window.as_str()).collect::<Vec<_>>(), ["five_hour", "seven_day"]);
        assert_eq!((w[0].utilization, w[0].resets_at), (0.01, Some(1_798_328_635_000)));
        let free =
            json!({"rateLimits": {"primary": {"usedPercent": 12, "windowDurationMins": 43200}, "secondary": null}});
        assert_eq!(parse(&free)[0].window, "thirty_day");
        assert!(parse(&json!({})).is_empty());
    }

    /// `cargo test codex_account_limits -- --ignored`: needs a signed-in Codex, uses no tokens.
    #[tokio::test]
    #[ignore]
    async fn codex_account_limits() {
        assert!(!read().await.unwrap().is_empty());
    }
}
