//! Usage of the paired hosts the user chose to merge into this device's dashboard.
//!
//! Each host sends what it consumed itself (`usage_slices`, never what it merged from others), summed by 15-minute
//! slice. The copy is kept in `remote_usage`: the totals stay complete while the host is off, and days are cut in
//! this device's time zone.

use std::collections::{HashMap, HashSet};
use std::sync::{Arc, LazyLock, Mutex, PoisonError};
use std::time::Duration;

use serde_json::json;

use crate::db::remote as store;
use crate::db::usage::{self, UsageSlice};
use crate::error::{AppError, AppResult};
use crate::events;
use crate::remote::{REMOTE_STATUS_CHANNEL, client_api};
use crate::state::Shared;
use crate::usage_import::USAGE_CHANGED_EVENT;
use crate::util::{DAY_MS, now_ms};

const PERIOD: Duration = Duration::from_secs(10 * 60);
/// Groups the bursts of events of a host into one request.
const SETTLE: Duration = Duration::from_secs(2);
/// Recent past read again each time: logs imported late by the host.
const OVERLAP_MS: i64 = 2 * DAY_MS;

/// Hosts with a sync already waiting to start.
static QUEUED: LazyLock<Mutex<HashSet<String>>> = LazyLock::new(Mutex::default);
/// Last complete copy of each host in this run. Held during a sync: one at a time.
static LAST_FULL: LazyLock<tokio::sync::Mutex<HashMap<String, i64>>> = LazyLock::new(tokio::sync::Mutex::default);

/// Start of what to ask for: everything once a day (old rows may be repriced or removed), else the recent past.
fn sync_from(synced_at: Option<i64>, last_full: Option<i64>, now: i64) -> i64 {
    match (synced_at, last_full) {
        (Some(synced), Some(full)) if now - full < DAY_MS => usage::slice_start((synced - OVERLAP_MS).max(0)),
        _ => 0,
    }
}

async fn sync_host(state: &Shared, host: &str) -> AppResult<()> {
    let mut last_full = LAST_FULL.lock().await;
    let id = host.to_string();
    let Some(synced_at) = state.db.call(move |c| store::merged_usage_state(c, &id)).await? else {
        return Ok(()); // not merged (any more)
    };
    let now = now_ms();
    let since = sync_from(synced_at, last_full.get(host).copied(), now);
    let value = client_api::call(state, host, "usage_slices".into(), Some(json!({ "since": since }))).await?;
    let serde_json::Value::Array(items) = value else {
        return Err(AppError::Other("usage_slices: not a list".into()));
    };
    // An agent this version does not know (more recent host) is left out.
    let slices: Vec<UsageSlice> = items.into_iter().filter_map(|v| serde_json::from_value(v).ok()).collect();
    let id = host.to_string();
    if !state.db.call(move |c| usage::replace_remote(c, &id, since, &slices, now)).await? {
        return Ok(()); // turned off meanwhile
    }
    if since == 0 {
        last_full.insert(host.to_string(), now);
    }
    // Local only: forwarding it would make two devices merging each other sync forever.
    events::emit_local(state.events.as_ref(), USAGE_CHANGED_EVENT, &());
    if synced_at.is_none() {
        events::emit_local(state.events.as_ref(), REMOTE_STATUS_CHANNEL, &());
    }
    Ok(())
}

/// Copies the usage of a host soon, if it is merged and connected (its connection triggers one too).
pub fn trigger(state: &Shared, host: String) {
    if !QUEUED.lock().unwrap_or_else(PoisonError::into_inner).insert(host.clone()) {
        return;
    }
    let state = Arc::clone(state);
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(SETTLE).await;
        QUEUED.lock().unwrap_or_else(PoisonError::into_inner).remove(&host);
        let connected = match state.remote.node().await {
            Some(node) => node.connected_hosts().contains(&host),
            None => false,
        };
        if !connected {
            return;
        }
        if let Err(err) = sync_host(&state, &host).await {
            tracing::warn!(%err, host = %host.get(..10).unwrap_or(&host), "usage of a paired device not copied");
        }
    });
}

/// [`trigger`] for every merged host.
pub async fn trigger_all(state: &Shared) {
    let hosts = state.db.call(|c| store::list_hosts(c)).await.unwrap_or_default();
    for host in hosts.into_iter().filter(|h| h.merge_usage) {
        trigger(state, host.node_id);
    }
}

pub fn spawn_periodic(state: &Shared) {
    let state = Arc::clone(state);
    tauri::async_runtime::spawn(async move {
        loop {
            tokio::time::sleep(PERIOD).await;
            trigger_all(&state).await;
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn everything_is_read_first_then_only_the_recent_past() {
        let now = 100 * DAY_MS;
        assert_eq!(sync_from(None, Some(now), now), 0, "turned off then on again: the copy was erased");
        assert_eq!(sync_from(Some(now), None, now), 0, "first sync of this run");
        assert_eq!(sync_from(Some(now), Some(now - DAY_MS), now), 0, "once a day");
        assert_eq!(sync_from(Some(now + 5), Some(now - 1), now + 5), now - OVERLAP_MS, "start of a slice");
    }
}
