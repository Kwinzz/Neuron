//! Model prices (LiteLLM list, cached daily) for the dollar cost of Codex/Antigravity requests.

use std::sync::Arc;

use tauri::State;

use crate::error::AppResult;
use crate::pricing::{self, PricingStatus};
use crate::state::{AppState, Shared};
use crate::util::now_ms;

#[tauri::command]
pub async fn pricing_status() -> AppResult<PricingStatus> {
    Ok(pricing::status())
}

/// Download the latest prices now, then price past requests that were still at $0.
#[tauri::command]
pub async fn refresh_prices(state: State<'_, Shared>) -> AppResult<PricingStatus> {
    let status = pricing::refresh(&state.paths.data_dir, now_ms()).await?;
    backfill(&state).await;
    Ok(status)
}

async fn backfill(state: &AppState) {
    match state.db.call(|c| pricing::backfill(c)).await {
        Ok(n) if n > 0 => tracing::info!(rows = n, "past requests priced"),
        Ok(_) => {}
        Err(err) => tracing::warn!(%err, "pricing backfill failed"),
    }
}

/// Subscription quotas (Antigravity `/quota`, Claude Code `/usage`, Codex `app-server`, 0 tokens): shortly after startup, then every
/// 5 min, so usage from outside Neuron (web, terminal, IDE, another device) and window resets show up too.
pub fn spawn_quota_refresh(state: &Shared) {
    let state = Arc::clone(state);
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(std::time::Duration::from_secs(5)).await;
        loop {
            tokio::join!(
                crate::agents::antigravity::quota::refresh(state.db.clone(), Arc::clone(&state.events)),
                crate::agents::claude::quota::refresh(state.db.clone(), Arc::clone(&state.events)),
                crate::agents::codex::quota::refresh(state.db.clone(), Arc::clone(&state.events)),
            );
            tokio::time::sleep(std::time::Duration::from_secs(5 * 60)).await;
        }
    });
}

pub fn spawn_price_refresh(state: &Shared) {
    let state = Arc::clone(state);
    tauri::async_runtime::spawn(async move {
        let data_dir = state.paths.data_dir.clone();
        let due = tokio::task::spawn_blocking({
            let dir = data_dir.clone();
            move || pricing::load_cache(&dir, now_ms())
        })
        .await
        .unwrap_or(true);
        backfill(&state).await;
        if due && pricing::refresh(&data_dir, now_ms()).await.is_ok() {
            backfill(&state).await;
        }
    });
}
