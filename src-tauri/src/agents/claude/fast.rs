//! Claude Code fast mode (`/fast`): same model, faster answers, billed at a higher rate from usage credits.
//!
//! In stream-json the CLI refuses `/fast` until the session opts in, which is documented: `--settings
//! '{"fastMode":true}'` at launch, or `apply_flag_settings` (the SDK's `applyFlagSettings`) while it runs. The CLI then
//! reports `fast_mode_state` / `fast_mode_disabled_reason`, and each answer the speed it was really served at.
//! <https://code.claude.com/docs/en/fast-mode>

use std::process::Stdio;
use std::time::Duration;

use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use ts_rs::TS;

use crate::agents::catalog;
use crate::agents::events::{AgentEvent, AgentKind};
use crate::agents::process::command;
use crate::agents::registry::emit_event;
use crate::db::groups;
use crate::db::threads::{self, ThreadSummary};
use crate::error::{AppError, AppResult};
use crate::state::AppState;

const PROBE_TIMEOUT: Duration = Duration::from_secs(20);

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub enum FastModeState {
    On,
    Off,
    /// Fast mode rate limit reached: standard speed until it comes back by itself.
    Cooldown,
}

/// What the CLI last said about fast mode in a chat.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", default)]
#[ts(export)]
pub struct FastModeReport {
    /// None until the CLI has answered with fast mode asked for.
    pub state: Option<FastModeState>,
    /// The CLI's reason code when something blocks it (`extra_usage_disabled`, `free`…).
    pub reason: Option<String>,
    /// Speed the last answer was really served at: `fast` or `standard`.
    pub last_speed: Option<String>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", default)]
#[ts(export)]
pub struct FastMode {
    /// Asked for by the user in this chat. Whether it really runs: see `report`.
    pub enabled: bool,
    pub report: FastModeReport,
}

/// Fast mode part of a `system/init` or `result` message. None when it says nothing about a session that asked for it.
pub fn read_report(v: &Value) -> Option<FastModeReport> {
    let state = match v.get("fast_mode_state").and_then(Value::as_str)? {
        "on" => FastModeState::On,
        "cooldown" => FastModeState::Cooldown,
        "off" => FastModeState::Off,
        _ => return None,
    };
    let reason = v.get("fast_mode_disabled_reason").and_then(Value::as_str).map(str::to_string);
    if reason.as_deref() == Some("sdk_opt_in_required") {
        return None;
    }
    // Local commands (0 token) also carry a speed, which means nothing.
    let answered = v.pointer("/usage/output_tokens").and_then(Value::as_u64).unwrap_or(0) > 0;
    let last_speed = v.pointer("/usage/speed").and_then(Value::as_str).filter(|_| answered).map(str::to_string);
    Some(FastModeReport { state: Some(state), reason, last_speed })
}

/// The CLI still lists Opus 4.8 as compatible, but the API has rejected its fast requests since 2026-11-30.
pub fn supported(id: &str, listed: bool) -> bool {
    listed && !id.starts_with("claude-opus-4-8")
}

/// Reasons that will not go away by themselves: turning fast mode on would only pretend.
fn blocking(reason: &str) -> bool {
    matches!(
        reason,
        "free" | "preference" | "extra_usage_disabled" | "not_first_party" | "disabled_by_env" | "model_not_allowed"
    )
}

/// The CLI's reason code, for the user.
pub fn reason_text(reason: &str) -> String {
    match reason {
        "extra_usage_disabled" => crate::tr!(
            "les crédits d'utilisation sont désactivés sur ton compte Claude, et le mode rapide est facturé uniquement dessus. Tu peux les activer sur https://claude.ai/settings/usage (section « Usage credits »).",
            "usage credits are turned off on your Claude account, and fast mode is only billed to them. You can turn them on at https://claude.ai/settings/usage (“Usage credits” section)."
        ),
        "free" => crate::tr!(
            "il demande un abonnement Claude payant avec des crédits d'utilisation, ou des crédits API.",
            "it needs a paid Claude plan with usage credits, or API credits."
        ),
        "preference" => crate::tr!("ton organisation l'a désactivé.", "your organization has turned it off."),
        "not_first_party" => {
            crate::tr!("ton fournisseur d'accès à Claude ne le propose pas.", "your Claude provider does not offer it.")
        }
        "disabled_by_env" => crate::tr!(
            "il est désactivé par une variable d'environnement (CLAUDE_CODE_DISABLE_FAST_MODE) ou par la région choisie.",
            "it is turned off by an environment variable (CLAUDE_CODE_DISABLE_FAST_MODE) or by the chosen region."
        ),
        "model_not_allowed" => crate::tr!(
            "ton organisation ou ton fournisseur ne l'autorise pas avec ce modèle.",
            "your organization or provider does not allow it with this model."
        ),
        "network_error" => crate::tr!(
            "Claude Code n'a pas pu vérifier sa disponibilité (réseau).",
            "Claude Code could not check its availability (network)."
        ),
        other => crate::tr!("Claude Code le refuse ({other}).", "Claude Code refuses it ({other})."),
    }
}

/// Asks the CLI whether this account can use fast mode with `model`: a local command in a throwaway session that is
/// not saved (0 token, nothing billed). None when it gives no answer.
async fn probe(model: &str) -> Option<FastModeReport> {
    use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};

    let args: Vec<String> = [
        "-p",
        "--input-format",
        "stream-json",
        "--output-format",
        "stream-json",
        "--verbose",
        "--no-session-persistence",
        "--strict-mcp-config",
        r#"--mcp-config={"mcpServers":{}}"#,
        "--settings",
        r#"{"fastMode":true}"#,
        "--model",
        model,
    ]
    .into_iter()
    .map(str::to_string)
    .collect();
    let mut child = command(&super::quota::binary(), &args, &std::env::temp_dir())
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .ok()?;
    let mut stdin = child.stdin.take()?;
    let mut lines = BufReader::new(child.stdout.take()?).lines();
    let report = tokio::time::timeout(PROBE_TIMEOUT, async {
        let turn = json!({ "type": "user", "message": { "role": "user", "content": "/context" } });
        stdin.write_all(format!("{turn}\n").as_bytes()).await.ok()?;
        stdin.flush().await.ok()?;
        while let Ok(Some(line)) = lines.next_line().await {
            let Ok(v) = serde_json::from_str::<Value>(&line) else { continue };
            if v.get("type").and_then(Value::as_str) == Some("result") {
                return read_report(&v);
            }
        }
        None
    })
    .await
    .ok()
    .flatten();
    drop(stdin);
    if tokio::time::timeout(Duration::from_millis(500), child.wait()).await.is_err() {
        let _ = child.kill().await;
    }
    report
}

fn refused(why: String) -> AppError {
    AppError::Invalid(crate::tr!("Mode rapide indisponible : {why}", "Fast mode unavailable: {why}"))
}

/// Checks the chat's model, then the account. The model is never changed: the user picks a compatible one.
async fn check(model: Option<&str>) -> AppResult<Option<FastModeReport>> {
    let models = catalog::catalog(false)
        .await
        .into_iter()
        .find(|p| p.agent == AgentKind::ClaudeCode)
        .map(|p| p.models)
        .unwrap_or_default();
    let names = models.iter().filter(|m| m.supports_fast_mode).map(|m| m.label.as_str()).collect::<Vec<_>>().join(", ");
    let names = if names.is_empty() { "Claude Opus 5.5".to_string() } else { names };
    // On the default model, the CLI could start the session on another one to honour fast mode.
    let Some(model) = model.map(str::trim).filter(|m| !m.is_empty()) else {
        return Err(refused(crate::tr!(
            "ce chat utilise le modèle par défaut. Choisis d'abord un modèle compatible ({names}).",
            "this chat uses the default model. Pick a compatible model first ({names})."
        )));
    };
    let entry = models.iter().find(|m| m.id == model);
    if !entry.is_some_and(|m| m.supports_fast_mode) {
        let label = entry.map_or(model, |m| m.label.as_str());
        return Err(refused(crate::tr!(
            "{label} ne le prend pas en charge. Modèles compatibles : {names}. Neuron n'a pas changé le modèle du chat.",
            "{label} does not support it. Compatible models: {names}. Neuron did not change the chat's model."
        )));
    }
    let report = probe(model).await;
    match report.as_ref().and_then(|r| r.reason.as_deref()) {
        Some(reason) if blocking(reason) => Err(refused(reason_text(reason))),
        _ => Ok(report),
    }
}

/// Saves the choice, applies it to the running session and tells the windows.
pub(crate) async fn apply(
    state: &AppState,
    thread_id: &str,
    enabled: bool,
    report: Option<FastModeReport>,
) -> AppResult<ThreadSummary> {
    let id = thread_id.to_string();
    let summary = state
        .db
        .call(move |c| {
            threads::set_fast_mode(c, &id, enabled, &report.unwrap_or_default())?;
            threads::get(c, &id)?.ok_or_else(|| AppError::NotFound(id.clone()))
        })
        .await?;
    state.agents.set_fast_live(thread_id, enabled);
    let fast_mode = summary.fast_mode.clone();
    emit_event(state.events.as_ref(), thread_id, AgentEvent::FastModeChanged { fast_mode });
    Ok(summary)
}

/// Turns fast mode on or off for a chat (`None` = the other way round).
pub(crate) async fn set(state: &AppState, thread_id: &str, wanted: Option<bool>) -> AppResult<ThreadSummary> {
    let id = thread_id.to_string();
    let (runtime, is_group) =
        state.db.call(move |c| Ok((threads::runtime(c, &id)?, groups::state(c, &id)?.is_some()))).await?;
    let runtime = runtime.ok_or_else(|| AppError::NotFound(format!("thread {thread_id}")))?;
    if runtime.agent != AgentKind::ClaudeCode || is_group {
        return Err(refused(crate::tr!(
            "il n'existe que dans un chat Claude Code simple.",
            "it only exists in a plain Claude Code chat."
        )));
    }
    let enabled = wanted.unwrap_or(!runtime.fast_mode);
    if !enabled {
        return apply(state, thread_id, false, None).await;
    }
    let report = check(runtime.model.as_deref()).await?;
    // The check takes a few seconds: the model must still be the one it was about.
    let id = thread_id.to_string();
    let now = state.db.call(move |c| threads::runtime(c, &id)).await?;
    if now.is_none_or(|r| r.model != runtime.model) {
        return Err(refused(crate::tr!(
            "le modèle du chat a changé pendant la vérification. Réessaie.",
            "the chat's model changed during the check. Try again."
        )));
    }
    apply(state, thread_id, true, report).await
}

/// `on` / `off` / nothing (toggle). None: not an argument of `/fast`.
fn parse_args(args: &[String]) -> Option<Option<bool>> {
    match args {
        [] => Some(None),
        [a] if a.eq_ignore_ascii_case("on") => Some(Some(true)),
        [a] if a.eq_ignore_ascii_case("off") => Some(Some(false)),
        _ => None,
    }
}

/// `/fast [on|off]` typed in a chat: the text of its card. A refusal is an answer, not a failure of the chat.
pub(crate) async fn run_command(state: &AppState, thread_id: &str, args: &[String]) -> AppResult<String> {
    let Some(wanted) = parse_args(args) else {
        return Ok(crate::tr!(
            "Utilisation : `/fast` (bascule), `/fast on` ou `/fast off`.",
            "Usage: `/fast` (toggle), `/fast on` or `/fast off`."
        ));
    };
    match set(state, thread_id, wanted).await {
        Ok(chat) if chat.fast_mode.enabled => Ok(crate::tr!(
            "**Mode rapide activé** pour ce chat, au plus tard dès le prochain message.\n\nTarif : 2 × le prix standard du modèle, prélevé sur tes crédits d'utilisation même s'il reste du quota dans ton abonnement. La conversation déjà écrite est refacturée une fois à ce tarif. `/fast off` pour l'arrêter.",
            "**Fast mode on** for this chat, from the next message at the latest.\n\nPrice: 2 × the model's standard rate, taken from your usage credits even if your plan has quota left. The conversation so far is billed once again at that rate. `/fast off` to stop it."
        )),
        Ok(_) => Ok(crate::tr!(
            "**Mode rapide désactivé** : retour à la vitesse et au tarif standard.",
            "**Fast mode off**: back to standard speed and price."
        )),
        Err(AppError::Invalid(message)) => Ok(message),
        Err(err) => Err(err),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_what_the_cli_reports() {
        // Shapes of Claude Code 2.1.358.
        let blocked = json!({ "type": "result", "fast_mode_state": "off", "fast_mode_disabled_reason": "extra_usage_disabled",
            "usage": { "output_tokens": 0, "speed": "standard" } });
        let r = read_report(&blocked).unwrap();
        assert_eq!((r.state, r.reason.as_deref()), (Some(FastModeState::Off), Some("extra_usage_disabled")));
        assert_eq!(r.last_speed, None, "a local command says nothing about speed");

        let served = json!({ "fast_mode_state": "on", "usage": { "output_tokens": 12, "speed": "fast" } });
        let r = read_report(&served).unwrap();
        assert_eq!((r.state, r.last_speed.as_deref()), (Some(FastModeState::On), Some("fast")));

        // A session that never asked for it, or an older CLI.
        let plain = json!({ "fast_mode_state": "off", "fast_mode_disabled_reason": "sdk_opt_in_required" });
        assert_eq!(read_report(&plain), None);
        assert_eq!(read_report(&json!({ "type": "result" })), None);
    }

    #[test]
    fn opus_4_8_is_refused_even_when_listed() {
        assert!(supported("claude-opus-5-5", true));
        assert!(!supported("claude-opus-4-8", true));
        assert!(!supported("claude-opus-4-8[1m]", true));
        assert!(!supported("claude-opus-5-6", false));
    }

    #[test]
    fn command_arguments() {
        let args = |s: &str| s.split_whitespace().map(str::to_string).collect::<Vec<_>>();
        assert_eq!(parse_args(&args("")), Some(None));
        assert_eq!(parse_args(&args("ON")), Some(Some(true)));
        assert_eq!(parse_args(&args("off")), Some(Some(false)));
        assert_eq!(parse_args(&args("on please")), None);
    }

    #[test]
    fn lasting_blocks_only() {
        assert!(blocking("extra_usage_disabled"));
        assert!(!blocking("network_error") && !blocking("pending") && !blocking("unknown"));
    }
}
