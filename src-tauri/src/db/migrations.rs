//! Embedded, append-only SQL migrations tracked with `PRAGMA user_version`.

use rusqlite::Connection;

use crate::error::{AppError, AppResult};

/// Ordered list of migrations. Index + 1 == schema version. Never reorder or edit released entries.
const MIGRATIONS: &[(&str, &str)] = &[
    ("0001_init", include_str!("../../migrations/0001_init.sql")),
    ("0002_default_providers", include_str!("../../migrations/0002_default_providers.sql")),
    ("0003_thread_runtime", include_str!("../../migrations/0003_thread_runtime.sql")),
    ("0004_thread_effort", include_str!("../../migrations/0004_thread_effort.sql")),
    ("0005_thread_context", include_str!("../../migrations/0005_thread_context.sql")),
    ("0006_tool_changes", include_str!("../../migrations/0006_tool_changes.sql")),
    ("0007_cli_usage_logs", include_str!("../../migrations/0007_cli_usage_logs.sql")),
    ("0008_claude_turn_costs", include_str!("../../migrations/0008_claude_turn_costs.sql")),
    ("0009_remote_devices", include_str!("../../migrations/0009_remote_devices.sql")),
    ("0010_thread_organization", include_str!("../../migrations/0010_thread_organization.sql")),
    ("0011_remote_workspace", include_str!("../../migrations/0011_remote_workspace.sql")),
    ("0012_device_kind", include_str!("../../migrations/0012_device_kind.sql")),
    ("0013_thread_title_source", include_str!("../../migrations/0013_thread_title_source.sql")),
    ("0014_thread_context_usage", include_str!("../../migrations/0014_thread_context_usage.sql")),
    ("0015_thread_task_plan", include_str!("../../migrations/0015_thread_task_plan.sql")),
    ("0016_subagent_graph", include_str!("../../migrations/0016_subagent_graph.sql")),
    ("0017_security_perf_subagent_model", include_str!("../../migrations/0017_security_perf_subagent_model.sql")),
    ("0018_thread_plan_auto_approve", include_str!("../../migrations/0018_thread_plan_auto_approve.sql")),
    ("0019_drop_probe_subagents", include_str!("../../migrations/0019_drop_probe_subagents.sql")),
    ("0020_group_chats", include_str!("../../migrations/0020_group_chats.sql")),
    ("0021_group_task_author", include_str!("../../migrations/0021_group_task_author.sql")),
    ("0022_group_work_until", include_str!("../../migrations/0022_group_work_until.sql")),
    ("0023_group_nonstop", include_str!("../../migrations/0023_group_nonstop.sql")),
    ("0024_codex_turn_usage", include_str!("../../migrations/0024_codex_turn_usage.sql")),
    ("0025_merged_usage", include_str!("../../migrations/0025_merged_usage.sql")),
    ("0026_thread_fast_mode", include_str!("../../migrations/0026_thread_fast_mode.sql")),
];

/// Schema version after all embedded migrations are applied.
pub const LATEST_VERSION: u32 = MIGRATIONS.len() as u32;

pub fn current_version(conn: &Connection) -> AppResult<u32> {
    Ok(conn.pragma_query_value(None, "user_version", |r| r.get(0))?)
}

/// Apply every pending migration, each in its own transaction. Returns the resulting version.
pub fn apply(conn: &mut Connection) -> AppResult<u32> {
    let current = current_version(conn)?;
    if current > LATEST_VERSION {
        return Err(AppError::Other(format!(
            "database schema v{current} is newer than this build (v{LATEST_VERSION})"
        )));
    }

    for (index, (name, sql)) in MIGRATIONS.iter().enumerate() {
        let version = index as u32 + 1;
        if version <= current {
            continue;
        }
        // `BEGIN IMMEDIATE` acquires the write lock up front (honoring `busy_timeout`) instead of failing
        // on a DEFERRED read→write upgrade when two processes open an unmigrated DB simultaneously.
        let tx = conn.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)?;
        if current_version(&tx)? >= version {
            tx.commit()?;
            continue;
        }
        tx.execute_batch(sql)?;
        #[cfg(feature = "desktop")]
        if version == 24 {
            reprice_codex_model_changes(&tx)?;
        }
        tx.pragma_update(None, "user_version", version)?;
        tx.commit()?;
        tracing::info!(version, name, "applied migration");
    }

    current_version(conn)
}

// 0024 subtracts the old cumulative cost. Across models those totals were priced at different
// rates, so price the corrected tokens at the new rate. Match turn metadata only when its
// timestamp, order within that millisecond and token counts agree with the ledger.
#[cfg(feature = "desktop")]
fn reprice_codex_model_changes(conn: &Connection) -> AppResult<()> {
    let mut stmt = conn.prepare(
        "WITH ledger AS (
           SELECT *, ROW_NUMBER() OVER (PARTITION BY thread_id, ts ORDER BY id) AS pos
           FROM token_usage WHERE agent='codex' AND source IS NULL AND thread_id IS NOT NULL
         ), priced AS (
           SELECT *, LAG(model) OVER (PARTITION BY thread_id ORDER BY ts, id) AS previous
           FROM ledger WHERE input_tokens + output_tokens + cache_read_tokens + cache_write_tokens > 0
         )
         SELECT id, thread_id, ts, pos, model, input_tokens, output_tokens, cache_read_tokens, cache_write_tokens
         FROM priced WHERE model <> previous",
    )?;
    let changes = stmt
        .query_map([], |r| {
            let usage: [i64; 4] = [r.get(5)?, r.get(6)?, r.get(7)?, r.get(8)?];
            Ok((
                r.get::<_, i64>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, i64>(2)?,
                r.get::<_, i64>(3)?,
                r.get::<_, String>(4)?,
                usage,
            ))
        })?
        .collect::<Result<Vec<_>, _>>()?;
    for (id, thread, ts, pos, model, counts) in changes {
        let [input, output, cache_read, cache_write] = counts.map(|n| u64::try_from(n).unwrap_or(0));
        let usage = crate::agents::events::TokenUsage { input, output, cache_read, cache_write, cost_usd: 0.0 };
        let Some(cost) = crate::pricing::estimate(&model, &usage) else { continue };
        conn.execute("UPDATE token_usage SET cost_usd=?1 WHERE id=?2", (cost, id))?;
        conn.execute(
            "UPDATE messages SET meta_json=json_set(meta_json,'$.usage.costUsd',?1)
             WHERE id=(SELECT id FROM messages WHERE thread_id=?2 AND role='turn' AND created_at=?3
                       ORDER BY seq LIMIT 1 OFFSET ?4)
               AND json_valid(meta_json)
               AND json_extract(meta_json,'$.usage.input')=?5 AND json_extract(meta_json,'$.usage.output')=?6
               AND json_extract(meta_json,'$.usage.cacheRead')=?7 AND json_extract(meta_json,'$.usage.cacheWrite')=?8",
            (cost, thread, ts, pos - 1, counts[0], counts[1], counts[2], counts[3]),
        )?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    const EXPECTED_TABLES: &[&str] = &[
        "projects",
        "threads",
        "messages",
        "messages_fts",
        "tool_calls",
        "token_usage",
        "providers",
        "memories",
        "memories_fts",
        "agent_configs",
        "settings",
        "prompt_history",
        "remote_clients",
        "remote_hosts",
        "workspace_grants",
        "thread_subagents",
        "group_chats",
        "group_members",
        "group_tasks",
        "remote_usage",
    ];

    fn fresh() -> Connection {
        let mut conn = Connection::open_in_memory().expect("open");
        conn.execute_batch("PRAGMA foreign_keys = ON;").expect("fk");
        apply(&mut conn).expect("migrate");
        conn
    }

    #[test]
    fn applies_all_migrations_and_is_idempotent() {
        let mut conn = fresh();
        assert_eq!(current_version(&conn).unwrap(), LATEST_VERSION);
        assert_eq!(apply(&mut conn).unwrap(), LATEST_VERSION);
    }

    #[cfg(feature = "desktop")]
    #[test]
    fn model_change_at_same_timestamp_uses_new_price_and_keeps_turn_metadata() {
        let mut c = Connection::open_in_memory().unwrap();
        for (_, sql) in &MIGRATIONS[..23] {
            c.execute_batch(sql).unwrap();
        }
        c.execute_batch(
            r#"
          PRAGMA user_version=23;
          INSERT INTO threads (id,agent,title,status,created_at,updated_at) VALUES ('t','codex','t','done',0,0);
          INSERT INTO token_usage (thread_id,agent,model,input_tokens,cost_usd,ts) VALUES
            ('t','codex','gpt-5.6-terra',1000000,2.0,1), ('t','codex','gpt-6-luna',2000000,0.2,1);
          INSERT INTO messages (id,thread_id,seq,role,content,meta_json,created_at) VALUES
            ('z','t',1,'turn','','{"usage":{"input":1000000,"costUsd":2.0}}',1),
            ('a','t',2,'turn','','{"durationMs":12,"usage":{"input":2000000,"costUsd":0.2}}',1);
        "#,
        )
        .unwrap();
        apply(&mut c).unwrap();
        let result: (f64, f64, i64) = c
            .query_row(
                "SELECT cost_usd,json_extract(meta_json,'$.usage.costUsd'),json_extract(meta_json,'$.durationMs')
             FROM token_usage, messages WHERE messages.id='a' AND token_usage.model='gpt-6-luna'",
                [],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
            )
            .unwrap();
        assert_eq!(result, (0.1, 0.1, 12));
    }

    #[test]
    fn codex_running_totals_become_the_usage_of_each_turn() {
        let conn = fresh();
        conn.execute_batch(
            "INSERT INTO threads (id, agent, title, status, created_at, updated_at) VALUES ('x', 'codex', 'x', 'done', 0, 0);
             INSERT INTO token_usage (thread_id, agent, model, input_tokens, output_tokens, cache_read_tokens, cache_write_tokens, cost_usd, ts)
             VALUES ('x', 'codex', 'm', 100, 10, 1000, 0, 1.0, 1), ('x', 'codex', 'm', 0, 0, 0, 0, 0, 2),
                    ('x', 'codex', 'm', 150, 30, 5000, 0, 3.5, 3), ('x', 'codex', 'm', 20, 5, 100, 0, 0.2, 4);
             INSERT INTO messages (id, thread_id, seq, role, content, meta_json, created_at) VALUES
             ('a', 'x', 1, 'turn', '', '{\"usage\":{\"input\":100,\"output\":10,\"cacheRead\":1000,\"cacheWrite\":0,\"costUsd\":1.0}}', 1),
             ('b', 'x', 2, 'turn', '', '{\"usage\":{\"input\":150,\"output\":30,\"cacheRead\":5000,\"cacheWrite\":0,\"costUsd\":3.5}}', 2);",
        )
        .unwrap();
        conn.execute_batch(include_str!("../../migrations/0024_codex_turn_usage.sql")).unwrap();
        let mut stmt = conn
            .prepare("SELECT input_tokens, output_tokens, cache_read_tokens, cost_usd FROM token_usage ORDER BY ts")
            .unwrap();
        let rows: Vec<(i64, i64, i64, f64)> = stmt
            .query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)))
            .unwrap()
            .collect::<Result<_, _>>()
            .unwrap();
        assert_eq!(rows, [(100, 10, 1000, 1.0), (0, 0, 0, 0.0), (50, 20, 4000, 2.5), (20, 5, 100, 0.2)]);
        let turn: (i64, f64) = conn
            .query_row(
                "SELECT json_extract(meta_json, '$.usage.cacheRead'), json_extract(meta_json, '$.usage.costUsd')
                 FROM messages WHERE id = 'b'",
                [],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .unwrap();
        assert_eq!(turn, (4000, 2.5));
    }

    #[test]
    fn creates_every_table() {
        let conn = fresh();
        for table in EXPECTED_TABLES {
            let found: i64 =
                conn.query_row("SELECT COUNT(*) FROM sqlite_master WHERE name = ?1", [table], |r| r.get(0)).unwrap();
            assert_eq!(found, 1, "missing table {table}");
        }
    }

    #[test]
    fn memories_fts_stays_in_sync() {
        let conn = fresh();
        let search = |q: &str| -> i64 {
            conn.query_row("SELECT COUNT(*) FROM memories_fts WHERE memories_fts MATCH ?1", [q], |r| r.get(0)).unwrap()
        };

        conn.execute(
            "INSERT INTO memories (id, category, content, created_at, updated_at)
             VALUES ('m1', 'code_style', 'Toujours préférer Rust strict', 0, 0)",
            [],
        )
        .unwrap();
        assert_eq!(search("rust"), 1);
        assert_eq!(search("preferer"), 1, "diacritics should be folded");

        conn.execute("UPDATE memories SET content = 'TypeScript strict' WHERE id = 'm1'", []).unwrap();
        assert_eq!(search("rust"), 0);
        assert_eq!(search("typescript"), 1);

        conn.execute("DELETE FROM memories WHERE id = 'm1'", []).unwrap();
        assert_eq!(search("typescript"), 0);
    }

    #[test]
    fn claude_turn_costs_become_per_turn() {
        // Schema v7, with costs stored as Claude's running totals.
        let mut conn = Connection::open_in_memory().unwrap();
        for (_, sql) in &MIGRATIONS[..7] {
            conn.execute_batch(sql).unwrap();
        }
        conn.pragma_update(None, "user_version", 7).unwrap();
        conn.execute_batch(
            r#"INSERT INTO threads (id, agent, title, status, created_at, updated_at)
                 VALUES ('c', 'claude_code', '', 'done', 0, 0), ('x', 'codex', '', 'done', 0, 0);
               INSERT INTO token_usage (thread_id, agent, cost_usd, ts) VALUES
                 ('c', 'claude_code', 1.0, 1), ('c', 'claude_code', 1.5, 2), ('c', 'claude_code', 0.25, 3),
                 ('c', 'claude_code', 0.75, 4), ('x', 'codex', 1.0, 1), ('x', 'codex', 2.0, 2);
               INSERT INTO messages (id, thread_id, seq, role, meta_json, created_at) VALUES
                 ('t1', 'c', 1, 'turn', '{"usage":{"costUsd":1.0},"durationMs":5}', 1),
                 ('t2', 'c', 2, 'turn', '{"usage":{"costUsd":1.5},"durationMs":5}', 2),
                 ('u3', 'c', 3, 'user', NULL, 3),
                 ('t4', 'c', 4, 'turn', '{"usage":{"costUsd":0.25},"durationMs":5}', 4);"#,
        )
        .unwrap();
        apply(&mut conn).unwrap();

        let costs = |sql: &str| -> Vec<f64> {
            let mut stmt = conn.prepare(sql).unwrap();
            stmt.query_map([], |r| r.get(0)).unwrap().collect::<Result<_, _>>().unwrap()
        };
        // 0.25 < 1.5: a new process, kept; then its own running total again.
        assert_eq!(costs("SELECT cost_usd FROM token_usage WHERE thread_id = 'c' ORDER BY ts"), [1.0, 0.5, 0.25, 0.5]);
        assert_eq!(costs("SELECT cost_usd FROM token_usage WHERE thread_id = 'x' ORDER BY ts"), [1.0, 2.0]);
        assert_eq!(
            costs("SELECT json_extract(meta_json, '$.usage.costUsd') FROM messages WHERE role = 'turn' ORDER BY seq"),
            [1.0, 0.5, 0.25]
        );
        let duration: i64 = conn
            .query_row("SELECT json_extract(meta_json, '$.durationMs') FROM messages WHERE id = 't2'", [], |r| r.get(0))
            .unwrap();
        assert_eq!(duration, 5);
    }

    #[test]
    fn messages_fts_stays_in_sync() {
        let conn = fresh();
        let search = |q: &str| -> i64 {
            conn.query_row("SELECT COUNT(*) FROM messages_fts WHERE messages_fts MATCH ?1", [q], |r| r.get(0)).unwrap()
        };

        conn.execute(
            "INSERT INTO threads (id, agent, title, status, created_at, updated_at) VALUES ('t1', 'claude_code', 'Test', 'idle', 1, 1)",
            [],
        )
        .unwrap();
        conn.execute(
            "INSERT INTO messages (id, thread_id, seq, role, content, created_at)
             VALUES ('m1', 't1', 1, 'user', 'Préparer le déploiement', 1)",
            [],
        )
        .unwrap();
        assert_eq!(search("deploiement"), 1, "diacritics should be folded");

        conn.execute("UPDATE messages SET content = 'Migration terminée' WHERE id = 'm1'", []).unwrap();
        assert_eq!(search("deploiement"), 0);
        assert_eq!(search("terminee"), 1);

        // Cascade delete from threads must keep messages_fts in sync.
        conn.execute("DELETE FROM threads WHERE id = 't1'", []).unwrap();
        assert_eq!(search("terminee"), 0);
        conn.execute("INSERT INTO messages_fts(messages_fts) VALUES('integrity-check')", []).unwrap();
    }

    #[cfg(feature = "desktop")]
    #[test]
    fn migrates_v9_to_v10_and_rebuilds_messages_fts() {
        let mut conn = Connection::open_in_memory().unwrap();
        conn.execute_batch("PRAGMA foreign_keys = ON;").unwrap();
        for (_, sql) in &MIGRATIONS[..9] {
            conn.execute_batch(sql).unwrap();
        }
        conn.pragma_update(None, "user_version", 9).unwrap();
        conn.execute_batch(
            "INSERT INTO threads (id, agent, title, status, created_at, updated_at)
               VALUES ('t1', 'claude_code', 'Infra', 'done', 10, 20);
             INSERT INTO messages (id, thread_id, seq, role, content, created_at) VALUES
               ('m1', 't1', 1, 'user', 'Lancer le déploiement en préproduction', 11),
               ('m2', 't1', 2, 'assistant', 'Déploiement réussi sans erreur.', 12),
               ('m3', 't1', 3, 'thinking', 'vérification déploiement', 13);",
        )
        .unwrap();

        assert_eq!(apply(&mut conn).unwrap(), LATEST_VERSION);
        assert_eq!(LATEST_VERSION, 26);

        let flags: (Option<i64>, Option<i64>, Option<i64>) = conn
            .query_row("SELECT pinned_at, archived_at, deleted_at FROM threads WHERE id = 't1'", [], |r| {
                Ok((r.get(0)?, r.get(1)?, r.get(2)?))
            })
            .unwrap();
        assert_eq!(flags, (None, None, None));

        let ctx: (Option<i64>, Option<i64>, Option<i64>) = conn
            .query_row(
                "SELECT context_tokens, context_window, context_compacted_at FROM threads WHERE id = 't1'",
                [],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
            )
            .unwrap();
        assert_eq!(ctx, (None, None, None));

        let hits = crate::db::chat::search_messages(&conn, "deploiement", 30).unwrap();
        assert_eq!(hits.len(), 2, "only user + assistant messages are returned");
        assert!(hits.iter().all(|h| h.snippet.contains('\u{2}') && h.snippet.contains('\u{3}')));
        conn.execute("INSERT INTO messages_fts(messages_fts) VALUES('integrity-check')", []).unwrap();
    }

    #[test]
    fn migrates_v13_to_v14_context_usage_columns() {
        let mut conn = Connection::open_in_memory().unwrap();
        conn.execute_batch("PRAGMA foreign_keys = ON;").unwrap();
        for (_, sql) in &MIGRATIONS[..13] {
            conn.execute_batch(sql).unwrap();
        }
        conn.pragma_update(None, "user_version", 13).unwrap();
        conn.execute(
            "INSERT INTO threads (id, agent, title, status, created_at, updated_at)
             VALUES ('t1', 'claude_code', 'Context', 'done', 10, 20)",
            [],
        )
        .unwrap();

        assert_eq!(apply(&mut conn).unwrap(), LATEST_VERSION);

        let before: (Option<i64>, Option<i64>, Option<i64>) = conn
            .query_row(
                "SELECT context_tokens, context_window, context_compacted_at FROM threads WHERE id = 't1'",
                [],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
            )
            .unwrap();
        assert_eq!(before, (None, None, None));

        conn.execute(
            "UPDATE threads SET context_tokens = 124000, context_window = 200000, context_compacted_at = 999 WHERE id = 't1'",
            [],
        )
        .unwrap();
        let after: (Option<i64>, Option<i64>, Option<i64>) = conn
            .query_row(
                "SELECT context_tokens, context_window, context_compacted_at FROM threads WHERE id = 't1'",
                [],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
            )
            .unwrap();
        assert_eq!(after, (Some(124_000), Some(200_000), Some(999)));
    }

    #[test]
    fn rejects_newer_schema() {
        let mut conn = Connection::open_in_memory().unwrap();
        conn.pragma_update(None, "user_version", LATEST_VERSION + 1).unwrap();
        assert!(apply(&mut conn).is_err());
    }

    #[test]
    fn migrates_and_adds_thread_task_plan_column() {
        let mut conn = Connection::open_in_memory().unwrap();
        conn.execute_batch("PRAGMA foreign_keys = ON;").unwrap();
        let before = MIGRATIONS.len() - 1;
        for (_, sql) in &MIGRATIONS[..before] {
            conn.execute_batch(sql).unwrap();
        }
        conn.pragma_update(None, "user_version", before as u32).unwrap();
        conn.execute(
            "INSERT INTO threads (id, agent, title, status, created_at, updated_at)
             VALUES ('t1', 'claude_code', 'Plan chat', 'done', 10, 20)",
            [],
        )
        .unwrap();

        assert_eq!(apply(&mut conn).unwrap(), LATEST_VERSION);
        let plan: Option<String> =
            conn.query_row("SELECT task_plan_json FROM threads WHERE id = 't1'", [], |r| r.get(0)).unwrap();
        assert_eq!(plan, None);

        conn.execute(
            "UPDATE threads SET task_plan_json = ?1 WHERE id = 't1'",
            [r#"[{"id":"1","title":"Write a.txt","activeLabel":"Writing a.txt","status":"completed","startedAt":100,"endedAt":200}]"#],
        )
        .unwrap();
        let stored: Option<String> =
            conn.query_row("SELECT task_plan_json FROM threads WHERE id = 't1'", [], |r| r.get(0)).unwrap();
        assert!(stored.as_deref().is_some_and(|s| s.contains("Write a.txt")));
    }

    #[test]
    fn migrates_v16_to_v17_security_perf_and_subagent_model() {
        let mut conn = Connection::open_in_memory().unwrap();
        conn.execute_batch("PRAGMA foreign_keys = ON;").unwrap();
        for (_, sql) in &MIGRATIONS[..16] {
            conn.execute_batch(sql).unwrap();
        }
        conn.pragma_update(None, "user_version", 16).unwrap();
        conn.execute(
            "INSERT INTO workspace_grants (id, peer_node_id, peer_name, root_cwd, scope, created_at)
             VALUES ('g1', 'peer1', 'Host', '/repo', 'project_only', 100)",
            [],
        )
        .unwrap();

        assert_eq!(apply(&mut conn).unwrap(), LATEST_VERSION);

        let (expires_at, read_only): (Option<i64>, i64) = conn
            .query_row("SELECT expires_at, read_only FROM workspace_grants WHERE id = 'g1'", [], |r| {
                Ok((r.get(0)?, r.get(1)?))
            })
            .unwrap();
        assert_eq!((expires_at, read_only), (None, 0));

        let dup_idx: i64 = conn
            .query_row("SELECT COUNT(*) FROM sqlite_master WHERE name = 'idx_messages_thread_seq'", [], |r| r.get(0))
            .unwrap();
        assert_eq!(dup_idx, 0);

        let fk_idx: i64 = conn
            .query_row("SELECT COUNT(*) FROM sqlite_master WHERE name = 'idx_tool_calls_message'", [], |r| r.get(0))
            .unwrap();
        assert_eq!(fk_idx, 1);
    }

    #[test]
    fn migrates_v17_to_v18_thread_plan_auto_approve() {
        let mut conn = Connection::open_in_memory().unwrap();
        conn.execute_batch("PRAGMA foreign_keys = ON;").unwrap();
        for (_, sql) in &MIGRATIONS[..17] {
            conn.execute_batch(sql).unwrap();
        }
        conn.pragma_update(None, "user_version", 17).unwrap();
        conn.execute(
            "INSERT INTO threads (id, agent, title, status, created_at, updated_at, permission_mode)
             VALUES ('t1', 'claude_code', 'Plan chat', 'idle', 1, 1, 'plan')",
            [],
        )
        .unwrap();

        assert_eq!(apply(&mut conn).unwrap(), LATEST_VERSION);
        let flag: i64 =
            conn.query_row("SELECT plan_auto_approve FROM threads WHERE id = 't1'", [], |r| r.get(0)).unwrap();
        assert_eq!(flag, 0);
    }
}
