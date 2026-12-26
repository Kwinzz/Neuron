//! 24/7 work: when a participant rests (subscription used up, failures, nothing to do) and when it goes back to work.
//! Pure decisions, the time is always an argument (see [`super::Rooms::tick`] for what is done with them).

use std::time::Duration;

use crate::agents::catalog::ProviderCatalog;
use crate::agents::events::AgentKind;
use crate::db::groups::{GroupRest, GroupRestReason};
use crate::db::providers::{AgentLiveQuotas, LiveWindow};

pub const TICK: Duration = Duration::from_secs(15);
/// Percentages the user may choose from.
pub const QUOTA_LIMIT: std::ops::RangeInclusive<u32> = 50..=100;

const MINUTE: i64 = 60_000;
/// Unanswered approval or question: refused after that, the participant goes on without it.
pub const APPROVAL_WAIT: i64 = if cfg!(test) { 0 } else { 10 * MINUTE };
/// The same once the user left a request unanswered: they are away, until they show up again.
pub const APPROVAL_WAIT_AWAY: i64 = if cfg!(test) { 0 } else { MINUTE };
/// A turn that shows nothing for that long is stuck (longer than most builds and downloads).
pub const STUCK: i64 = 45 * MINUTE;
/// A rest longer than that gives its tasks to the others.
pub const LONG_REST: i64 = 20 * MINUTE;
/// Used up without a known reset: looked at again then.
const UNKNOWN_RESET: i64 = 15 * MINUTE;
/// Above the limit by that much, a turn under way is interrupted.
const OVERRUN: f64 = 0.04;
const RETRY: [i64; 5] = [MINUTE, 3 * MINUTE, 10 * MINUTE, 20 * MINUTE, 30 * MINUTE];
/// After a turn that found nothing to do. The first delay lets the coordinator hand out the work.
const IDLE: [i64; 4] = [MINUTE, 2 * MINUTE, 5 * MINUTE, 10 * MINUTE];

fn step(delays: &[i64], n: u32) -> i64 {
    delays[(n as usize).min(delays.len() - 1)]
}

/// What is known of a participant while its group works 24/7.
#[derive(Debug, Clone, Default)]
pub struct Watch {
    /// Turns in a row that failed / found nothing to do.
    fails: u32,
    passes: u32,
    /// When it ended its last turn (0: before Neuron started).
    since: i64,
    /// Failed, or interrupted by the watch: goes back to work then.
    pub retry_at: Option<i64>,
    /// Its subscription is used up until then.
    pub quota_until: Option<i64>,
    /// The end of its current turn was asked by the watch, not by the user.
    pub interrupted: bool,
}

impl Watch {
    pub fn new(now: i64) -> Self {
        Self { since: now, ..Self::default() }
    }

    /// Its last failure is the first one since it last answered.
    pub fn first_failure(&self) -> bool {
        self.fails <= 1
    }

    /// `useful`: it did something in this turn.
    pub fn answered(&mut self, now: i64, useful: bool) {
        self.fails = 0;
        self.retry_at = None;
        self.interrupted = false;
        self.passes = if useful { 0 } else { self.passes + 1 };
        self.since = now;
    }

    pub fn failed(&mut self, now: i64) {
        self.retry_at = Some(now + step(&RETRY, self.fails));
        self.fails += 1;
        self.interrupted = false;
        self.since = now;
    }

    /// Stopped: by the user, it stays so until they resume it.
    pub fn stopped(&mut self, now: i64) {
        self.retry_at = std::mem::take(&mut self.interrupted).then_some(now);
        self.since = now;
    }

    /// Something new for it (message of the user, task): it is no longer out of ideas.
    pub fn stirred(&mut self) {
        self.passes = 0;
    }

    /// The work starts (again), or its goal changed.
    pub fn restarted(&mut self, now: i64) {
        *self = Self { quota_until: self.quota_until, ..Self::new(now) };
    }

    /// When it looks for work by itself, if nobody gives it any.
    pub fn idle_until(&self) -> i64 {
        self.since + step(&IDLE, self.passes)
    }

    /// It can start a round at once, without waiting for its delay.
    pub fn eager(&self) -> bool {
        self.passes == 0
    }

    /// Why it doesn't work, for the UI.
    pub fn rest(&self, benched: bool) -> Option<GroupRest> {
        let rest = |reason, until| Some(GroupRest { reason, until });
        match (self.quota_until, benched, self.retry_at) {
            (Some(until), ..) => rest(GroupRestReason::Quota, until),
            (None, true, Some(at)) => rest(GroupRestReason::Error, at),
            (None, true, None) => None,
            (None, false, _) => rest(GroupRestReason::Idle, self.idle_until()),
        }
    }
}

/// Windows of the subscription a participant uses. Same rule as `chatQuotas.ts`: the quota group of its model, else the
/// windows of every model, else the first group.
pub fn windows_of<'a>(
    quotas: &'a [AgentLiveQuotas],
    catalog: &[ProviderCatalog],
    agent: AgentKind,
    model: Option<&str>,
) -> Vec<&'a LiveWindow> {
    let Some(all) = quotas.iter().find(|q| q.agent == agent).map(|q| &q.windows) else { return Vec::new() };
    let provider = catalog.iter().find(|p| p.agent == agent);
    let id = model.filter(|m| !m.is_empty()).or_else(|| provider.and_then(|p| p.default_model.as_deref()));
    let label = id
        .and_then(|id| {
            provider?
                .models
                .iter()
                .find(|m| m.id == id || m.effort_models.as_ref().is_some_and(|levels| levels.values().any(|v| v == id)))
        })
        .map(|m| m.label.to_lowercase())
        .or_else(|| id.map(str::to_lowercase))
        .unwrap_or_default();
    let matched = all
        .iter()
        .filter(|w| w.group.is_some())
        .find(|w| {
            w.models.iter().any(|m| label.starts_with(&m.to_lowercase()))
                // Claude: a weekly window for one model, named after it (« Opus »).
                || (agent == AgentKind::ClaudeCode
                    && w.group.as_ref().is_some_and(|g| label.contains(&g.to_lowercase())))
        })
        .and_then(|w| w.group.as_deref());
    let shared = all.iter().any(|w| w.group.is_none());
    let group = matched.or_else(|| if shared { None } else { all.first().and_then(|w| w.group.as_deref()) });
    all.iter().filter(|w| w.group.is_none() || w.group.as_deref() == group).collect()
}

/// Until when a participant must rest, `limit` in %.
pub fn quota_rest(windows: &[&LiveWindow], limit: u32, now: i64) -> Option<i64> {
    let limit = f64::from(limit) / 100.0;
    windows.iter().filter(|w| w.utilization >= limit - 1e-6).map(|w| w.resets_at.unwrap_or(now + UNKNOWN_RESET)).max()
}

/// The limit is well passed: even a turn under way stops.
pub fn overrun(windows: &[&LiveWindow], limit: u32) -> bool {
    let limit = f64::from(limit) / 100.0 + OVERRUN;
    limit < 1.0 && windows.iter().any(|w| w.utilization >= limit)
}

/// Nothing left at all: even a colleague's request would fail.
pub fn spent(windows: &[&LiveWindow]) -> bool {
    windows.iter().any(|w| w.utilization >= 0.995)
}

/// `5 h 46 %, semaine 20 %`.
pub fn describe(windows: &[&LiveWindow]) -> String {
    let name = |w: &str| match w {
        "five_hour" => "5 h".to_string(),
        "seven_day" => crate::i18n::pick("semaine", "week").to_string(),
        "thirty_day" => crate::i18n::pick("30 jours", "30 days").to_string(),
        other => other.to_string(),
    };
    let parts: Vec<String> =
        windows.iter().map(|w| format!("{} {:.0} %", name(&w.window), w.utilization * 100.0)).collect();
    parts.join(", ")
}

/// Keeps the computer awake for the next minute or so: a sleeping PC works for nobody.
pub fn keep_awake() {
    #[cfg(windows)]
    {
        #[link(name = "kernel32")]
        unsafe extern "system" {
            fn SetThreadExecutionState(flags: u32) -> u32;
        }
        const ES_SYSTEM_REQUIRED: u32 = 1;
        // SAFETY: plain call without pointers. Without ES_CONTINUOUS it only resets the idle timer once.
        unsafe {
            SetThreadExecutionState(ES_SYSTEM_REQUIRED);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn window(name: &str, used: f64, resets_at: Option<i64>, group: Option<&str>, models: &[&str]) -> LiveWindow {
        LiveWindow {
            window: name.into(),
            utilization: used,
            resets_at,
            group: group.map(str::to_string),
            models: models.iter().map(|m| m.to_string()).collect(),
        }
    }

    #[test]
    fn rests_until_the_last_used_up_window_resets() {
        let (short, week) =
            (window("five_hour", 0.96, Some(100), None, &[]), window("seven_day", 0.5, Some(900), None, &[]));
        assert_eq!(quota_rest(&[&short, &week], 95, 0), Some(100));
        assert_eq!(quota_rest(&[&short, &week], 100, 0), None);
        assert_eq!(quota_rest(&[&short, &week], 50, 0), Some(900));
        let unknown = window("five_hour", 1.0, None, None, &[]);
        assert_eq!(quota_rest(&[&unknown], 100, 5), Some(5 + UNKNOWN_RESET));
        assert!(!spent(&[&short, &week]) && spent(&[&short, &unknown]));
        assert!(!overrun(&[&short], 95) && overrun(&[&short], 90) && !overrun(&[&unknown], 100));
    }

    #[test]
    fn only_the_windows_of_its_model_count() {
        let quotas = [
            AgentLiveQuotas {
                agent: AgentKind::Antigravity,
                reported_at: 0,
                windows: vec![
                    window("five_hour", 0.1, None, Some("Gemini Models"), &["Gemini Neon"]),
                    window("five_hour", 1.0, None, Some("Others"), &["Claude Opus"]),
                ],
            },
            AgentLiveQuotas {
                agent: AgentKind::ClaudeCode,
                reported_at: 0,
                windows: vec![
                    window("five_hour", 0.2, None, None, &[]),
                    window("seven_day", 1.0, None, Some("Opus"), &[]),
                ],
            },
        ];
        let used =
            |agent, model| windows_of(&quotas, &[], agent, model).iter().map(|w| w.utilization).collect::<Vec<_>>();
        assert_eq!(used(AgentKind::Antigravity, None), [0.1]);
        assert_eq!(used(AgentKind::Antigravity, Some("claude opus 5")), [1.0]);
        assert_eq!(used(AgentKind::ClaudeCode, Some("claude-opus-5-6")), [0.2, 1.0]);
        assert_eq!(used(AgentKind::ClaudeCode, Some("claude-haiku-5-5")), [0.2]);
        assert!(used(AgentKind::Codex, None).is_empty(), "nothing reported: it works");
    }

    #[test]
    fn failures_and_empty_rounds_wait_longer_and_longer_but_never_long() {
        let mut w = Watch::default();
        let mut last = 0;
        for _ in 0..20 {
            w.failed(0);
            let at = w.retry_at.unwrap();
            assert!(at >= last && at <= 30 * MINUTE);
            last = at;
        }
        w.answered(0, false);
        assert_eq!((w.retry_at, w.eager()), (None, false));
        for _ in 0..20 {
            w.answered(0, false);
            assert!(w.idle_until() <= 10 * MINUTE);
        }
        w.answered(0, true);
        assert!(w.eager() && w.idle_until() == MINUTE);
    }

    #[test]
    fn a_stop_of_the_user_is_final_but_not_one_of_the_watch() {
        let mut w = Watch::default();
        w.stopped(5);
        assert_eq!((w.retry_at, w.rest(true)), (None, None));
        w.interrupted = true;
        w.stopped(5);
        assert_eq!(w.retry_at, Some(5));
        w.stopped(6);
        assert_eq!(w.retry_at, None);
    }
}
