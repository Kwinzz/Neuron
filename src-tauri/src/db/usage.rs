//! Token usage aggregation for Mission Control (buckets in *local* time, computed by SQLite).

use rusqlite::{Connection, Row, params};
use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::agents::events::AgentKind;
use crate::error::AppResult;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export)]
pub enum UsageRange {
    /// Today, hourly buckets.
    Day,
    /// Last 7 days, daily buckets.
    Week,
    /// Last 30 days, daily buckets.
    Month,
}

impl UsageRange {
    fn bucket_count(self) -> i64 {
        match self {
            UsageRange::Day => 24,
            UsageRange::Week => 7,
            UsageRange::Month => 30,
        }
    }

    /// strftime format of a bucket key.
    fn key_format(self) -> &'static str {
        match self {
            UsageRange::Day => "%Y-%m-%d %H",
            UsageRange::Week | UsageRange::Month => "%Y-%m-%d",
        }
    }
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct UsageSums {
    #[ts(type = "number")]
    pub input: i64,
    #[ts(type = "number")]
    pub output: i64,
    #[ts(type = "number")]
    pub cache_read: i64,
    #[ts(type = "number")]
    pub cache_write: i64,
    pub cost_usd: f64,
    /// Number of usage reports (≈ agent turns).
    #[ts(type = "number")]
    pub turns: i64,
}

impl UsageSums {
    fn add(&mut self, o: &UsageSums) {
        self.input += o.input;
        self.output += o.output;
        self.cache_read += o.cache_read;
        self.cache_write += o.cache_write;
        self.cost_usd += o.cost_usd;
        self.turns += o.turns;
    }

    /// Reads the 6 aggregate columns produced by [`SUMS_SQL`] starting at `offset`.
    fn from_row(row: &Row<'_>, offset: usize) -> rusqlite::Result<Self> {
        Ok(Self {
            input: row.get(offset)?,
            output: row.get(offset + 1)?,
            cache_read: row.get(offset + 2)?,
            cache_write: row.get(offset + 3)?,
            cost_usd: row.get(offset + 4)?,
            turns: row.get(offset + 5)?,
        })
    }
}

const SUMS_SQL: &str = "COALESCE(SUM(u.input_tokens),0), COALESCE(SUM(u.output_tokens),0),
     COALESCE(SUM(u.cache_read_tokens),0), COALESCE(SUM(u.cache_write_tokens),0),
     COALESCE(SUM(u.cost_usd),0.0), COALESCE(SUM(u.turns),0)";

/// Same columns for `usage_effective` (one row = one turn).
const OWN_SUMS_SQL: &str = "COALESCE(SUM(u.input_tokens),0), COALESCE(SUM(u.output_tokens),0),
     COALESCE(SUM(u.cache_read_tokens),0), COALESCE(SUM(u.cache_write_tokens),0),
     COALESCE(SUM(u.cost_usd),0.0), COUNT(*)";

#[derive(Debug, Clone, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct AgentUsage {
    pub agent: AgentKind,
    pub sums: UsageSums,
}

#[derive(Debug, Clone, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct UsageBucket {
    /// Local-time key: `YYYY-MM-DD HH` (day range) or `YYYY-MM-DD`.
    pub key: String,
    /// One entry per agent with usage in this bucket, in [`AgentKind::ALL`] order.
    pub by_agent: Vec<AgentUsage>,
}

#[derive(Debug, Clone, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct ProjectUsage {
    pub project_id: Option<String>,
    pub name: String,
    pub sums: UsageSums,
}

#[derive(Debug, Clone, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct DeviceUsage {
    /// Paired host, `None` = this device.
    pub device_id: Option<String>,
    pub name: Option<String>,
    pub sums: UsageSums,
}

/// What this device consumed itself during a [`SLICE_MS`] slice with an agent (sent to the devices merging it).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UsageSlice {
    pub agent: AgentKind,
    /// First usage of the slice.
    pub ts: i64,
    pub sums: UsageSums,
}

/// Fits every time zone offset, so days are cut right on the receiving device.
const SLICE_MS: i64 = 15 * 60 * 1000;

pub fn slice_start(ts: i64) -> i64 {
    ts - ts.rem_euclid(SLICE_MS)
}

#[derive(Debug, Clone, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct UsageReport {
    pub range: UsageRange,
    /// Start of the range (Unix ms, local midnight).
    #[ts(type = "number")]
    pub since: i64,
    pub buckets: Vec<UsageBucket>,
    /// Totals per agent, in [`AgentKind::ALL`] order (agents without usage omitted).
    pub by_agent: Vec<AgentUsage>,
    /// This device then each merged host; empty when no host is merged.
    pub by_device: Vec<DeviceUsage>,
    /// Top projects of this device by input+output tokens (max 8).
    pub by_project: Vec<ProjectUsage>,
    pub totals: UsageSums,
    /// Same elapsed duration in the previous period (e.g. yesterday 00:00 → same time), for deltas.
    pub previous: UsageSums,
}

/// This device's own usage since `since` (rounded down to a slice), without the hosts it merges.
pub fn slices(conn: &Connection, since: i64) -> AppResult<Vec<UsageSlice>> {
    let sql = format!(
        "SELECT u.agent, MIN(u.ts), {OWN_SUMS_SQL} FROM usage_effective u WHERE u.ts >= ?1
         GROUP BY u.ts / {SLICE_MS}, u.agent"
    );
    let mut stmt = conn.prepare_cached(&sql)?;
    let rows = stmt.query_map([slice_start(since)], |r| {
        Ok(UsageSlice { agent: r.get(0)?, ts: r.get(1)?, sums: UsageSums::from_row(r, 2)? })
    })?;
    Ok(rows.collect::<Result<_, _>>()?)
}

/// Replaces the copy of a host's usage from `since` (start of a slice) on. `false` when it is no longer merged.
pub fn replace_remote(conn: &Connection, device: &str, since: i64, slices: &[UsageSlice], now: i64) -> AppResult<bool> {
    let tx = conn.unchecked_transaction()?;
    let merged = tx.execute(
        "UPDATE remote_hosts SET usage_synced_at = ?2 WHERE node_id = ?1 AND merge_usage",
        params![device, now],
    )?;
    if merged == 0 {
        return Ok(false);
    }
    tx.execute("DELETE FROM remote_usage WHERE device_id = ?1 AND ts >= ?2", params![device, since])?;
    {
        let mut stmt = tx.prepare_cached(
            "INSERT INTO remote_usage (device_id, agent, input_tokens, output_tokens, cache_read_tokens,
                                       cache_write_tokens, cost_usd, turns, ts)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
        )?;
        for s in slices.iter().filter(|s| s.ts >= since) {
            let u = &s.sums;
            stmt.execute(params![
                device,
                s.agent,
                u.input,
                u.output,
                u.cache_read,
                u.cache_write,
                u.cost_usd,
                u.turns,
                s.ts
            ])?;
        }
    }
    tx.commit()?;
    Ok(true)
}

/// Totals of this device and of each merged host (those without usage included).
fn by_device(conn: &Connection, since: i64, now: i64) -> AppResult<Vec<DeviceUsage>> {
    let hosts: Vec<(String, String)> = conn
        .prepare_cached("SELECT node_id, name FROM remote_hosts WHERE merge_usage ORDER BY created_at")?
        .query_map([], |r| Ok((r.get(0)?, r.get(1)?)))?
        .collect::<Result<_, _>>()?;
    if hosts.is_empty() {
        return Ok(Vec::new());
    }
    let sql =
        format!("SELECT u.device_id, {SUMS_SQL} FROM usage_merged u WHERE u.ts BETWEEN ?1 AND ?2 GROUP BY u.device_id");
    let mut sums: std::collections::HashMap<Option<String>, UsageSums> = conn
        .prepare_cached(&sql)?
        .query_map([since, now], |r| Ok((r.get(0)?, UsageSums::from_row(r, 1)?)))?
        .collect::<Result<_, _>>()?;
    let mut devices = vec![DeviceUsage { device_id: None, name: None, sums: sums.remove(&None).unwrap_or_default() }];
    for (id, name) in hosts {
        let sums = sums.remove(&Some(id.clone())).unwrap_or_default();
        devices.push(DeviceUsage { device_id: Some(id), name: Some(name), sums });
    }
    Ok(devices)
}

fn agent_order(agent: AgentKind) -> usize {
    AgentKind::ALL.iter().position(|a| *a == agent).unwrap_or(usize::MAX)
}

pub fn report(conn: &Connection, range: UsageRange, now: i64) -> AppResult<UsageReport> {
    let count = range.bucket_count();
    let now_s = now / 1000;

    // Start of the range = local midnight (count-1) days ago (today for Day), converted back to UTC.
    let back_days = if range == UsageRange::Day { 0 } else { count - 1 };
    let since: i64 = conn.query_row(
        "SELECT CAST(strftime('%s', ?1, 'unixepoch', 'localtime', 'start of day', ?2, 'utc') AS INTEGER) * 1000",
        params![now_s, format!("-{back_days} days")],
        |r| r.get(0),
    )?;

    // Expected bucket keys, oldest first, so empty buckets are still present.
    let keys: Vec<String> = {
        let sql = match range {
            UsageRange::Day => {
                "WITH RECURSIVE seq(n) AS (SELECT 0 UNION ALL SELECT n + 1 FROM seq WHERE n < ?2 - 1)
                 SELECT strftime(?3, ?1, 'unixepoch', 'localtime', 'start of day', '+' || n || ' hours') FROM seq"
            }
            UsageRange::Week | UsageRange::Month => {
                "WITH RECURSIVE seq(n) AS (SELECT 0 UNION ALL SELECT n + 1 FROM seq WHERE n < ?2 - 1)
                 SELECT strftime(?3, ?1, 'unixepoch', 'localtime', 'start of day', '-' || (?2 - 1 - n) || ' days') FROM seq"
            }
        };
        let mut stmt = conn.prepare_cached(sql)?;
        let rows = stmt.query_map(params![now_s, count, range.key_format()], |r| r.get(0))?;
        rows.collect::<Result<_, _>>()?
    };

    let mut buckets: Vec<UsageBucket> = keys.into_iter().map(|key| UsageBucket { key, by_agent: Vec::new() }).collect();

    {
        let sql = format!(
            "SELECT strftime(?2, u.ts / 1000, 'unixepoch', 'localtime') AS k, u.agent, {SUMS_SQL}
             FROM usage_merged u WHERE u.ts BETWEEN ?1 AND ?3
             GROUP BY k, u.agent"
        );
        let mut stmt = conn.prepare_cached(&sql)?;
        let rows = stmt.query_map(params![since, range.key_format(), now], |r| {
            Ok((r.get::<_, String>(0)?, r.get::<_, AgentKind>(1)?, UsageSums::from_row(r, 2)?))
        })?;
        for row in rows {
            let (key, agent, sums) = row?;
            if let Some(bucket) = buckets.iter_mut().find(|b| b.key == key) {
                match bucket.by_agent.iter_mut().find(|a| a.agent == agent) {
                    Some(existing) => existing.sums.add(&sums),
                    None => bucket.by_agent.push(AgentUsage { agent, sums }),
                }
            }
        }
    }
    for bucket in &mut buckets {
        bucket.by_agent.sort_by_key(|a| agent_order(a.agent));
    }

    let mut by_agent: Vec<AgentUsage> = Vec::new();
    for bucket in &buckets {
        for slice in &bucket.by_agent {
            match by_agent.iter_mut().find(|a| a.agent == slice.agent) {
                Some(total) => total.sums.add(&slice.sums),
                None => by_agent.push(slice.clone()),
            }
        }
    }
    by_agent.sort_by_key(|a| agent_order(a.agent));

    let mut totals = UsageSums::default();
    for a in &by_agent {
        totals.add(&a.sums);
    }

    let by_project = {
        let sql = format!(
            "SELECT u.project_id, COALESCE(p.name, 'Hors projet'), {OWN_SUMS_SQL}
             FROM usage_effective u LEFT JOIN projects p ON p.id = u.project_id
             WHERE u.ts BETWEEN ?1 AND ?2
             GROUP BY u.project_id
             ORDER BY SUM(u.input_tokens + u.output_tokens) DESC
             LIMIT 8"
        );
        let mut stmt = conn.prepare_cached(&sql)?;
        let rows = stmt.query_map([since, now], |r| {
            Ok(ProjectUsage { project_id: r.get(0)?, name: r.get(1)?, sums: UsageSums::from_row(r, 2)? })
        })?;
        rows.collect::<Result<Vec<_>, _>>()?
    };

    // Previous period: starts `count` days (or 1 day for Day) before `since`, local calendar,
    // and covers the same elapsed duration as the current one.
    let previous = {
        let period_days = if range == UsageRange::Day { 1 } else { count };
        let prev_since: i64 = conn.query_row(
            "SELECT CAST(strftime('%s', ?1 / 1000, 'unixepoch', 'localtime', ?2, 'utc') AS INTEGER) * 1000",
            params![since, format!("-{period_days} days")],
            |r| r.get(0),
        )?;
        // A clock change can make this period longer than the previous one. Never count today's rows twice.
        let prev_until = (prev_since + (now - since).max(0)).min(since);
        let sql = format!("SELECT {SUMS_SQL} FROM usage_merged u WHERE u.ts >= ?1 AND u.ts < ?2");
        let mut stmt = conn.prepare_cached(&sql)?;
        stmt.query_row(params![prev_since, prev_until], |r| UsageSums::from_row(r, 0))?
    };

    let by_device = by_device(conn, since, now)?;
    Ok(UsageReport { range, since, buckets, by_agent, by_device, by_project, totals, previous })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::Db;
    use crate::util::{DAY_MS, HOUR_MS, now_ms};

    #[tokio::test]
    async fn buckets_are_complete_and_sum_correctly() {
        let db = Db::open_in_memory().unwrap();
        db.call(|conn| {
            let now = now_ms();
            conn.execute(
                "INSERT INTO projects (id, name, path, created_at) VALUES ('p1', 'Neuron', '/tmp/neuron', 0)",
                [],
            )?;
            let ins = |agent: &str, project: Option<&str>, input: i64, ts: i64| {
                conn.execute(
                    "INSERT INTO token_usage (agent, project_id, input_tokens, output_tokens, cost_usd, ts)
                     VALUES (?1, ?2, ?3, 10, 0.25, ?4)",
                    params![agent, project, input, ts],
                )
            };
            ins("claude_code", Some("p1"), 100, now)?;
            ins("codex", None, 50, now)?;
            ins("claude_code", Some("p1"), 1000, now - 3 * DAY_MS)?;
            ins("claude_code", Some("p1"), 7, now - 40 * DAY_MS)?; // outside every range
            ins("codex", None, 2000, now + 1)?; // clock skew, potentially still in today's bucket
            ins("codex", None, 3000, now + 2 * DAY_MS)?;

            let week = report(conn, UsageRange::Week, now)?;
            assert_eq!(week.buckets.len(), 7);
            assert!(week.since <= now && week.since > now - 7 * DAY_MS - HOUR_MS);
            assert_eq!(week.totals.input, 1150);
            assert_eq!(week.totals.turns, 3);
            assert_eq!(week.by_agent[0].agent, AgentKind::ClaudeCode, "fixed agent order");
            assert_eq!(week.by_agent[0].sums.input, 1100);
            assert_eq!(week.by_project[0].name, "Neuron");
            assert_eq!(week.by_project[1].name, "Hors projet");
            assert_eq!(week.by_project.iter().map(|p| p.sums.input).sum::<i64>(), week.totals.input);
            let today = week.buckets.last().unwrap();
            assert_eq!(today.by_agent.len(), 2);

            let day = report(conn, UsageRange::Day, now)?;
            assert_eq!(day.buckets.len(), 24);
            assert_eq!(day.totals.input, 150);

            let month = report(conn, UsageRange::Month, now)?;
            assert_eq!(month.buckets.len(), 30);
            assert_eq!(month.totals.input, 1150);
            assert_eq!(month.previous.input, 7, "row 40 days ago falls in the previous 30-day window");
            assert_eq!(week.previous.input, 0);
            Ok(())
        })
        .await
        .unwrap();
    }

    #[tokio::test]
    async fn a_merged_host_counts_until_it_is_turned_off() {
        let host = Db::open_in_memory().unwrap();
        let now = now_ms();
        let slices = host
            .call(move |c| {
                for (agent, ts) in [("claude_code", now), ("claude_code", now), ("codex", now - 40 * DAY_MS)] {
                    c.execute(
                        "INSERT INTO token_usage (agent, input_tokens, output_tokens, cost_usd, ts)
                         VALUES (?1, 100, 10, 0.5, ?2)",
                        params![agent, ts],
                    )?;
                }
                assert_eq!(slices(c, now - DAY_MS)?.len(), 1);
                slices(c, 0)
            })
            .await
            .unwrap();
        assert_eq!(slices.len(), 2);
        assert_eq!((slices[1].sums.input, slices[1].sums.turns, slices[1].ts), (200, 2, now));

        let db = Db::open_in_memory().unwrap();
        db.call(move |c| {
            use crate::db::remote as store;
            c.execute("INSERT INTO token_usage (agent, input_tokens, ts) VALUES ('claude_code', 7, ?1)", [now])?;
            store::upsert_host(c, "srv", "serveur", 0)?;
            assert!(!replace_remote(c, "srv", 0, &slices, now)?, "not merged");
            assert!(report(c, UsageRange::Day, now)?.by_device.is_empty());

            store::set_merge_usage(c, "srv", true)?;
            assert_eq!(store::merged_usage_state(c, "srv")?, Some(None));
            // Copied twice: replaced, not added.
            assert!(replace_remote(c, "srv", 0, &slices, now)?);
            assert!(replace_remote(c, "srv", slice_start(now - DAY_MS), &slices, now)?);
            assert_eq!(store::merged_usage_state(c, "srv")?, Some(Some(now)));

            let day = report(c, UsageRange::Day, now)?;
            assert_eq!((day.totals.input, day.totals.turns), (207, 3));
            assert_eq!(day.by_device.iter().map(|d| d.sums.input).collect::<Vec<_>>(), [7, 200]);
            assert_eq!(day.by_device[1].name.as_deref(), Some("serveur"));
            assert_eq!(report(c, UsageRange::Month, now)?.previous.input, 100);
            assert_eq!(super::slices(c, 0)?.iter().map(|s| s.sums.input).sum::<i64>(), 7, "only its own usage is sent");

            store::set_merge_usage(c, "srv", false)?;
            assert_eq!(report(c, UsageRange::Day, now)?.totals.input, 7);
            store::set_merge_usage(c, "srv", true)?;
            replace_remote(c, "srv", 0, &slices, now)?;
            store::delete_host(c, "srv")?;
            assert_eq!(report(c, UsageRange::Day, now)?.totals.input, 7, "forgotten device");
            Ok(())
        })
        .await
        .unwrap();
    }
}
