//! Group chats: participants, shared task board and the state shown by the UI (see `crate::group`).

use rusqlite::{Connection, OptionalExtension, params};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use ts_rs::TS;

use crate::agents::events::{AgentKind, ThreadStatus};
use crate::db::chat::{self, ChatItem};
use crate::db::threads::ThreadSummary;
use crate::error::{AppError, AppResult};

macro_rules! text_enum {
    ($ty:ident { $($variant:ident = $text:literal),+ $(,)? } default $default:ident) => {
        impl $ty {
            pub fn as_str(self) -> &'static str {
                match self { $($ty::$variant => $text),+ }
            }
            pub fn parse(value: &str) -> Self {
                match value { $($text => $ty::$variant,)+ _ => $ty::$default }
            }
        }
    };
}

/// Where a group is in its work.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export)]
pub enum GroupPhase {
    Idle,
    Running,
    /// Turn limit reached, or Neuron closed while the agents worked: the user can resume.
    Paused,
    Done,
    Stopped,
}
text_enum!(GroupPhase { Idle = "idle", Running = "running", Paused = "paused", Done = "done", Stopped = "stopped" } default Idle);

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export)]
pub enum GroupTaskStatus {
    Open,
    Doing,
    Done,
}
text_enum!(GroupTaskStatus { Open = "open", Doing = "doing", Done = "done" } default Open);

/// Who wrote a message of the group.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct GroupAuthor {
    /// The participant's own (hidden) chat.
    pub thread_id: String,
    pub handle: String,
    pub agent: AgentKind,
}

/// What a participant did to write a message: read on demand with `get_group_work`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct GroupWork {
    /// Range of the participant's own timeline (inclusive).
    #[ts(type = "number")]
    pub from_seq: i64,
    #[ts(type = "number")]
    pub to_seq: i64,
    pub tools: u32,
    pub files: u32,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export)]
pub enum GroupNoticeLevel {
    Info,
    Warn,
    Error,
}

/// What became of the user's last message for a participant that was already at work.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export)]
pub enum GroupDelivery {
    /// Handed over during its turn; not answered yet.
    Live,
    /// Waits for the end of its turn.
    Waiting,
}

/// Why a participant of a group working around the clock isn't at work.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export)]
pub enum GroupRestReason {
    /// Its subscription reached the limit: back at the reset.
    Quota,
    /// It failed: tried again later.
    Error,
    /// It found nothing to do: asked again later.
    Idle,
    /// Set aside by the user.
    User,
}
text_enum!(GroupRestReason { Quota = "quota", Error = "error", Idle = "idle", User = "user" } default Idle);

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct GroupRest {
    pub reason: GroupRestReason,
    /// When it goes back to work (Unix ms; 0, for `user`: when they say so).
    #[ts(type = "number")]
    pub until: i64,
}

/// 24/7 work: the group never stops by itself, except while quotas are used up.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct GroupNonstop {
    pub paused: bool,
    #[ts(type = "number")]
    pub since: i64,
    pub goal: String,
    /// Percentage of a subscription window from which a participant rests until its reset.
    pub quota_limit: u32,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export)]
pub enum GroupNonstopMode {
    On,
    Paused,
    Off,
}

#[derive(Debug, Clone, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct GroupNonstopInput {
    pub mode: GroupNonstopMode,
    /// `None`: unchanged (the last message of the user when there was none).
    #[serde(default)]
    #[ts(optional = nullable)]
    pub goal: Option<String>,
    #[serde(default)]
    #[ts(optional = nullable)]
    pub quota_limit: Option<u32>,
}

#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct GroupMember {
    pub thread_id: String,
    pub handle: String,
    pub agent: AgentKind,
    pub model: Option<String>,
    pub effort: Option<String>,
    pub status: ThreadStatus,
    /// Turns taken since the user's last message.
    pub turns: u32,
    /// Only in the state sent while the group works; absent when there is nothing to tell.
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub delivery: Option<GroupDelivery>,
    /// Set aside by the user; or 24/7 work, and it isn't working right now.
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub rest: Option<GroupRest>,
}

#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct GroupTask {
    pub n: u32,
    pub title: String,
    /// Handle of the participant in charge.
    pub owner: Option<String>,
    /// Its chat id.
    pub owner_id: Option<String>,
    pub status: GroupTaskStatus,
    /// Files or folders reserved by the owner while the task is in progress.
    pub files: Vec<String>,
    /// The owner was already reminded of it since its last progress.
    #[serde(skip)]
    #[ts(skip)]
    pub nudged: bool,
    /// Chat id of the participant that wrote it.
    #[serde(skip)]
    #[ts(skip)]
    pub given_by: Option<String>,
}

/// A group as shown by the UI.
#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct GroupState {
    pub phase: GroupPhase,
    pub max_turns: u32,
    /// Continuous work: a new round starts whenever there is nothing left to do, until then (Unix ms).
    #[ts(type = "number | null")]
    pub work_until: Option<i64>,
    /// 24/7 work, on or paused.
    pub nonstop: Option<GroupNonstop>,
    /// In order; the first one coordinates.
    pub members: Vec<GroupMember>,
    pub tasks: Vec<GroupTask>,
}

/// Scheduling fields of a participant.
#[derive(Debug, Clone)]
pub struct MemberRow {
    pub thread_id: String,
    pub handle: String,
    pub agent: AgentKind,
    pub seen_seq: i64,
    pub turns: u32,
    pub wake: u8,
    /// Last group message not written by this participant.
    pub last_other: i64,
    /// Set aside by the user until then (0: until further notice).
    pub aside: Option<i64>,
}

pub fn create(conn: &Connection, group_id: &str, max_turns: u32) -> AppResult<()> {
    conn.execute("INSERT INTO group_chats (thread_id, max_turns) VALUES (?1, ?2)", params![group_id, max_turns])?;
    Ok(())
}

pub fn add_member(conn: &Connection, group_id: &str, thread_id: &str, position: usize, handle: &str) -> AppResult<()> {
    conn.execute(
        "INSERT INTO group_members (thread_id, group_id, position, handle) VALUES (?1, ?2, ?3, ?4)",
        params![thread_id, group_id, position as i64, handle],
    )?;
    Ok(())
}

pub fn set_handle(conn: &Connection, thread_id: &str, handle: &str) -> AppResult<()> {
    conn.execute("UPDATE group_members SET handle = ?2 WHERE thread_id = ?1", params![thread_id, handle])?;
    Ok(())
}

pub fn is_group(conn: &Connection, thread_id: &str) -> AppResult<bool> {
    Ok(conn.query_row("SELECT 1 FROM group_chats WHERE thread_id = ?1", [thread_id], |_| Ok(())).optional()?.is_some())
}

/// Group a hidden participant belongs to.
pub fn group_of(conn: &Connection, thread_id: &str) -> AppResult<Option<String>> {
    Ok(conn
        .query_row("SELECT group_id FROM threads WHERE id = ?1 AND deleted_at IS NULL", [thread_id], |r| r.get(0))
        .optional()?
        .flatten())
}

/// Participants' chat ids, in order (empty when `group_id` is not a group).
pub fn member_ids(conn: &Connection, group_id: &str) -> AppResult<Vec<String>> {
    let mut stmt = conn.prepare_cached("SELECT thread_id FROM group_members WHERE group_id = ?1 ORDER BY position")?;
    let rows = stmt.query_map([group_id], |r| r.get(0))?;
    Ok(rows.collect::<Result<_, _>>()?)
}

pub fn author(conn: &Connection, member_id: &str) -> AppResult<GroupAuthor> {
    conn.query_row(
        "SELECT m.handle, t.agent FROM group_members m JOIN threads t ON t.id = m.thread_id WHERE m.thread_id = ?1",
        [member_id],
        |r| Ok(GroupAuthor { thread_id: member_id.to_string(), handle: r.get(0)?, agent: r.get(1)? }),
    )
    .optional()?
    .ok_or_else(|| AppError::NotFound(crate::tr!("participant introuvable", "participant not found")))
}

pub fn tasks(conn: &Connection, group_id: &str) -> AppResult<Vec<GroupTask>> {
    let mut stmt = conn.prepare_cached(
        "SELECT k.n, k.title, COALESCE(m.handle, t.title), k.owner, k.status, k.files_json, k.nudged, k.given_by
         FROM group_tasks k LEFT JOIN group_members m ON m.thread_id = k.owner
         LEFT JOIN threads t ON t.id = k.owner
         WHERE k.group_id = ?1 ORDER BY k.n",
    )?;
    let rows = stmt.query_map([group_id], |r| {
        Ok(GroupTask {
            n: r.get(0)?,
            title: r.get(1)?,
            owner: r.get(2)?,
            owner_id: r.get(3)?,
            status: GroupTaskStatus::parse(&r.get::<_, String>(4)?),
            files: serde_json::from_str(&r.get::<_, String>(5)?).unwrap_or_default(),
            nudged: r.get(6)?,
            given_by: r.get(7)?,
        })
    })?;
    Ok(rows.collect::<Result<_, _>>()?)
}

pub fn state(conn: &Connection, group_id: &str) -> AppResult<Option<GroupState>> {
    let head: Option<(String, u32, Option<i64>)> = conn
        .query_row("SELECT phase, max_turns, work_until FROM group_chats WHERE thread_id = ?1", [group_id], |r| {
            Ok((r.get(0)?, r.get(1)?, r.get(2)?))
        })
        .optional()?;
    let Some((phase, max_turns, work_until)) = head else { return Ok(None) };
    let mut stmt = conn.prepare_cached(
        "SELECT m.thread_id, m.handle, t.agent, t.model, t.effort, t.status, m.turns, m.rest_reason, m.rest_until
         FROM group_members m JOIN threads t ON t.id = m.thread_id
         WHERE m.group_id = ?1 ORDER BY m.position",
    )?;
    let members = stmt
        .query_map([group_id], |r| {
            Ok(GroupMember {
                thread_id: r.get(0)?,
                handle: r.get(1)?,
                agent: r.get(2)?,
                model: r.get(3)?,
                effort: r.get(4)?,
                status: r.get(5)?,
                turns: r.get(6)?,
                delivery: None,
                rest: match r.get::<_, Option<String>>(7)? {
                    Some(reason) => Some(GroupRest { reason: GroupRestReason::parse(&reason), until: r.get(8)? }),
                    None => None,
                },
            })
        })?
        .collect::<Result<_, _>>()?;
    Ok(Some(GroupState {
        phase: GroupPhase::parse(&phase),
        max_turns,
        work_until,
        nonstop: nonstop(conn, group_id)?,
        members,
        tasks: tasks(conn, group_id)?,
    }))
}

/// Fills `group` on the group chats of a list; their tokens and cost are their participants'.
pub fn attach(conn: &Connection, list: &mut [ThreadSummary]) -> AppResult<()> {
    let groups: std::collections::HashSet<String> = conn
        .prepare_cached("SELECT thread_id FROM group_chats")?
        .query_map([], |r| r.get(0))?
        .collect::<Result<_, _>>()?;
    if groups.is_empty() {
        return Ok(());
    }
    for t in list.iter_mut().filter(|t| groups.contains(&t.id)) {
        t.group = state(conn, &t.id)?;
        (t.tokens, t.cost_usd) = conn.query_row(
            "SELECT COALESCE(SUM(input_tokens + output_tokens), 0), COALESCE(SUM(cost_usd), 0.0) FROM token_usage
             WHERE thread_id IN (SELECT id FROM threads WHERE group_id = ?1)",
            [&t.id],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )?;
    }
    Ok(())
}

pub fn member_rows(conn: &Connection, group_id: &str) -> AppResult<Vec<MemberRow>> {
    let mut stmt = conn.prepare_cached(
        "SELECT m.thread_id, m.handle, t.agent, m.seen_seq, m.turns, m.wake,
                COALESCE((SELECT MAX(seq) FROM messages g WHERE g.thread_id = m.group_id
                          AND COALESCE(json_extract(g.meta_json, '$.group.author.threadId'), '') != m.thread_id), 0),
                CASE m.rest_reason WHEN 'user' THEN m.rest_until END
         FROM group_members m JOIN threads t ON t.id = m.thread_id WHERE m.group_id = ?1 ORDER BY m.position",
    )?;
    let rows = stmt.query_map([group_id], |r| {
        Ok(MemberRow {
            thread_id: r.get(0)?,
            handle: r.get(1)?,
            agent: r.get(2)?,
            seen_seq: r.get(3)?,
            turns: r.get(4)?,
            wake: r.get(5)?,
            last_other: r.get(6)?,
            aside: r.get(7)?,
        })
    })?;
    Ok(rows.collect::<Result<_, _>>()?)
}

/// Participants set aside until a time that has come: `(group, participant)`.
pub fn rested(conn: &Connection, now: i64) -> AppResult<Vec<(String, String)>> {
    let mut stmt = conn.prepare_cached(
        "SELECT m.group_id, m.thread_id FROM group_members m JOIN threads g ON g.id = m.group_id
         WHERE m.rest_reason = 'user' AND m.rest_until > 0 AND m.rest_until <= ?1 AND g.deleted_at IS NULL",
    )?;
    let rows = stmt.query_map([now], |r| Ok((r.get(0)?, r.get(1)?)))?;
    Ok(rows.collect::<Result<_, _>>()?)
}

/// `(phase, max_turns, round_seq)`.
pub fn head(conn: &Connection, group_id: &str) -> AppResult<Option<(GroupPhase, u32, i64)>> {
    Ok(conn
        .query_row("SELECT phase, max_turns, round_seq FROM group_chats WHERE thread_id = ?1", [group_id], |r| {
            Ok((GroupPhase::parse(&r.get::<_, String>(0)?), r.get(1)?, r.get(2)?))
        })
        .optional()?)
}

pub fn save_member(
    conn: &Connection,
    thread_id: &str,
    seen_seq: i64,
    turns: u32,
    wake: u8,
    rest: Option<GroupRest>,
) -> AppResult<()> {
    conn.execute(
        "UPDATE group_members SET seen_seq = ?2, turns = ?3, wake = ?4, rest_reason = ?5, rest_until = ?6
         WHERE thread_id = ?1",
        params![thread_id, seen_seq, turns, wake, rest.map(|r| r.reason.as_str()), rest.map_or(0, |r| r.until)],
    )?;
    Ok(())
}

/// Not while the group is deleted: agents being stopped would undo [`pause`].
pub fn save_head(conn: &Connection, group_id: &str, phase: GroupPhase, round_seq: i64) -> AppResult<()> {
    conn.execute(
        "UPDATE group_chats SET phase = ?2, round_seq = ?3
         WHERE thread_id = ?1 AND EXISTS (SELECT 1 FROM threads WHERE id = ?1 AND deleted_at IS NULL)",
        params![group_id, phase.as_str(), round_seq],
    )?;
    Ok(())
}

pub fn set_max_turns(conn: &Connection, group_id: &str, max_turns: u32) -> AppResult<()> {
    conn.execute("UPDATE group_chats SET max_turns = ?2 WHERE thread_id = ?1", params![group_id, max_turns])?;
    Ok(())
}

pub fn work_until(conn: &Connection, group_id: &str) -> AppResult<Option<i64>> {
    Ok(conn
        .query_row("SELECT work_until FROM group_chats WHERE thread_id = ?1", [group_id], |r| r.get(0))
        .optional()?
        .flatten())
}

pub fn set_work_until(conn: &Connection, group_id: &str, until: Option<i64>) -> AppResult<()> {
    conn.execute("UPDATE group_chats SET work_until = ?2 WHERE thread_id = ?1", params![group_id, until])?;
    Ok(())
}

pub fn nonstop(conn: &Connection, group_id: &str) -> AppResult<Option<GroupNonstop>> {
    Ok(conn
        .query_row(
            "SELECT nonstop, COALESCE(nonstop_since, 0), goal, quota_limit FROM group_chats
             WHERE thread_id = ?1 AND nonstop != 0",
            [group_id],
            |r| {
                Ok(GroupNonstop {
                    paused: r.get::<_, u8>(0)? == 2,
                    since: r.get(1)?,
                    goal: r.get(2)?,
                    quota_limit: r.get(3)?,
                })
            },
        )
        .optional()?)
}

/// `None`: off (the goal and the limit are kept for the next time).
pub fn set_nonstop(conn: &Connection, group_id: &str, nonstop: Option<&GroupNonstop>) -> AppResult<()> {
    match nonstop {
        Some(n) => conn.execute(
            "UPDATE group_chats SET nonstop = ?2, nonstop_since = ?3, goal = ?4, quota_limit = ?5, work_until = NULL
             WHERE thread_id = ?1",
            params![group_id, if n.paused { 2 } else { 1 }, n.since, n.goal, n.quota_limit],
        )?,
        None => conn.execute("UPDATE group_chats SET nonstop = 0 WHERE thread_id = ?1", [group_id])?,
    };
    Ok(())
}

/// Goal and limit of the last 24/7 work.
pub fn last_nonstop(conn: &Connection, group_id: &str) -> AppResult<(String, u32)> {
    Ok(conn.query_row("SELECT goal, quota_limit FROM group_chats WHERE thread_id = ?1", [group_id], |r| {
        Ok((r.get(0)?, r.get(1)?))
    })?)
}

/// Groups that must be at work now.
pub fn nonstop_ids(conn: &Connection) -> AppResult<Vec<String>> {
    let mut stmt = conn.prepare_cached(
        "SELECT g.thread_id FROM group_chats g JOIN threads t ON t.id = g.thread_id
         WHERE g.nonstop = 1 AND t.deleted_at IS NULL",
    )?;
    let rows = stmt.query_map([], |r| r.get(0))?;
    Ok(rows.collect::<Result<_, _>>()?)
}

/// Whether this participant still has to be told that it is in a group; told from now on.
pub fn take_unbriefed(conn: &Connection, member_id: &str) -> AppResult<bool> {
    Ok(conn.execute("UPDATE group_members SET briefed = 1 WHERE thread_id = ?1 AND briefed = 0", [member_id])? > 0)
}

/// Gives back the unfinished tasks of a participant that is away. Returns how many.
pub fn release_tasks(conn: &Connection, group_id: &str, member_id: &str, now: i64) -> AppResult<usize> {
    Ok(conn.execute(
        "UPDATE group_tasks SET status = 'open', owner = NULL, nudged = 0, updated_at = ?3
         WHERE group_id = ?1 AND owner = ?2 AND status != 'done'",
        params![group_id, member_id, now],
    )?)
}

/// Adds a participant after the others, with the last messages of the conversation to read.
pub fn join(conn: &Connection, group_id: &str, thread_id: &str, base: &str) -> AppResult<String> {
    const READS: i64 = 25;
    let rows = member_rows(conn, group_id)?;
    let taken: Vec<String> = rows.iter().map(|r| r.handle.clone()).collect();
    let handle = crate::group::names::free_name(base, &taken);
    let position: usize = conn.query_row(
        "SELECT COALESCE(MAX(position), -1) + 1 FROM group_members WHERE group_id = ?1",
        [group_id],
        |r| r.get::<_, i64>(0).map(|n| n as usize),
    )?;
    add_member(conn, group_id, thread_id, position, &handle)?;
    conn.execute(
        "UPDATE group_members SET seen_seq = COALESCE((
             SELECT seq FROM messages WHERE thread_id = ?2 AND role IN ('user', 'assistant', 'group_notice')
             ORDER BY seq DESC LIMIT 1 OFFSET ?3), 0)
         WHERE thread_id = ?1",
        params![thread_id, group_id, READS],
    )?;
    crate::db::threads::rename(conn, thread_id, &handle)?;
    Ok(handle)
}

/// Takes a participant out. Its hidden chat stays, for the steps behind its messages and what it consumed; its
/// unfinished tasks are given back. Returns how many.
pub fn remove_member(conn: &mut Connection, group_id: &str, member_id: &str, now: i64) -> AppResult<usize> {
    let tx = conn.transaction()?;
    let handle = author(&tx, member_id)?.handle;
    let left = release_tasks(&tx, group_id, member_id, now)?;
    // Still names it on the tasks it finished.
    crate::db::threads::rename(&tx, member_id, &handle)?;
    tx.execute("DELETE FROM group_members WHERE thread_id = ?1 AND group_id = ?2", params![member_id, group_id])?;
    // The group is shown with the agent of its first participant.
    tx.execute(
        "UPDATE threads SET agent = COALESCE((
             SELECT t.agent FROM group_members m JOIN threads t ON t.id = m.thread_id
             WHERE m.group_id = ?1 ORDER BY m.position LIMIT 1), agent)
         WHERE id = ?1",
        [group_id],
    )?;
    tx.commit()?;
    Ok(left)
}

/// Turns an ordinary chat into a group: `member_id`, a new hidden chat, takes over its agent, session, steps and usage;
/// the chat keeps its id and shows the same conversation (the user's messages, the answer of each turn and the work
/// behind it).
pub fn convert(conn: &mut Connection, chat_id: &str, member_id: &str, handle: &str, now: i64) -> AppResult<()> {
    let max_turns = crate::app_settings::load(conn)?.group_chat.max_turns;
    let tx = conn.transaction()?;
    let columns: Vec<String> = tx
        .prepare("SELECT name FROM pragma_table_info('threads')")?
        .query_map([], |r| r.get(0))?
        .collect::<Result<_, _>>()?;
    let values: Vec<&str> = columns
        .iter()
        .map(|c| match c.as_str() {
            "id" => "?1",
            "group_id" => "?2",
            "title" => "?3",
            "pinned_at" | "archived_at" => "NULL",
            other => other,
        })
        .collect();
    tx.execute(
        &format!(
            "INSERT INTO threads ({}) SELECT {} FROM threads WHERE id = ?2",
            columns.join(", "),
            values.join(", ")
        ),
        params![member_id, chat_id, handle],
    )?;
    for table in ["messages", "tool_calls", "token_usage", "thread_subagents"] {
        tx.execute(&format!("UPDATE {table} SET thread_id = ?1 WHERE thread_id = ?2"), params![member_id, chat_id])?;
    }
    // Its model, session and plan are now its participant's.
    tx.execute(
        "UPDATE threads SET model = NULL, effort = NULL, session_ref = NULL, task_plan_json = NULL WHERE id = ?1",
        [chat_id],
    )?;
    create(&tx, chat_id, max_turns)?;
    add_member(&tx, chat_id, member_id, 0, handle)?;

    let author = author(&tx, member_id)?;
    let rows: Vec<(i64, String, String, Option<String>, i64)> = tx
        .prepare("SELECT seq, role, content, meta_json, created_at FROM messages WHERE thread_id = ?1 ORDER BY seq")?
        .query_map([member_id], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?)))?
        .collect::<Result<_, _>>()?;
    let end = chat::next_seq(&tx, member_id)?;
    let is_user = |role: &str, text: &str| {
        role == "user" && crate::agents::claude::parser::parse_task_notifications(text).is_empty()
    };
    let mut starts: Vec<usize> = (0..rows.len()).filter(|i| is_user(&rows[*i].1, &rows[*i].2)).collect();
    if starts.first() != Some(&0) && !rows.is_empty() {
        starts.insert(0, 0);
    }
    for (k, &start) in starts.iter().enumerate() {
        let (seq, role, text, meta, ts) = &rows[start];
        let stop = starts.get(k + 1).copied().unwrap_or(rows.len());
        let mut from = *seq;
        if is_user(role, text) {
            let meta: Option<Value> = meta.as_deref().and_then(|m| serde_json::from_str(m).ok());
            chat::insert_message(&tx, &uuid::Uuid::new_v4().to_string(), chat_id, "user", text, meta.as_ref(), *ts)?;
            from += 1;
        }
        let answer = rows[start..stop].iter().rfind(|r| r.1 == "assistant" && !r.2.trim().is_empty());
        let to = rows.get(stop).map_or(end, |r| r.0) - 1;
        let work = turn_work(&tx, member_id, from, to)?;
        if answer.is_none() && work.tools == 0 {
            continue;
        }
        let text = answer.map(|r| crate::agents::summary::strip_marker(&r.2).trim().to_string()).unwrap_or_default();
        insert_post(&tx, chat_id, &author, &text, Some(&work), answer.map_or(*ts, |r| r.4))?;
    }
    let seen = chat::next_seq(&tx, chat_id)? - 1;
    tx.execute(
        "UPDATE group_members SET published_seq = ?2, seen_seq = ?3, briefed = 0 WHERE thread_id = ?1",
        params![member_id, end - 1, seen],
    )?;
    tx.execute("UPDATE threads SET updated_at = ?2 WHERE id = ?1", params![chat_id, now])?;
    tx.commit()?;
    Ok(())
}

/// At startup no agent runs: groups that were working wait for the user to resume them.
pub fn pause_interrupted(conn: &Connection) -> AppResult<usize> {
    Ok(conn.execute("UPDATE group_chats SET phase = 'paused' WHERE phase = 'running'", [])?)
}

/// A deleted group no longer works; restored, it can be resumed.
pub fn pause(conn: &Connection, group_id: &str) -> AppResult<()> {
    conn.execute("UPDATE group_chats SET phase = 'paused' WHERE thread_id = ?1 AND phase = 'running'", [group_id])?;
    conn.execute("UPDATE group_chats SET nonstop = 2 WHERE thread_id = ?1 AND nonstop = 1", [group_id])?;
    Ok(())
}

// ---- messages ---------------------------------------------------------------------------------

/// A message of the group as handed to a participant.
#[derive(Debug, Clone)]
pub struct GroupMessage {
    pub seq: i64,
    /// `None`: the user, or Neuron itself (`notice`).
    pub author: Option<GroupAuthor>,
    pub notice: bool,
    pub text: String,
    pub attachments: Vec<crate::attachments::Attachment>,
    /// Sent by the agent of another chat: not the user, even without an `author`.
    pub from_chat: bool,
    /// Inter-chat delegation depth of a message sent by another chat.
    pub depth: u32,
}

/// Messages after `after` (exclusive), oldest first, without those of `except`; the last `limit` ones.
pub fn messages_since(
    conn: &Connection,
    group_id: &str,
    after: i64,
    except: Option<&str>,
    limit: u32,
) -> AppResult<Vec<GroupMessage>> {
    let mut stmt = conn.prepare_cached(
        "SELECT seq, role, content, meta_json FROM messages
         WHERE thread_id = ?1 AND seq > ?2 AND role IN ('user', 'assistant', 'group_notice')
           AND COALESCE(json_extract(meta_json, '$.group.author.threadId'), '') != ?3
         ORDER BY seq DESC LIMIT ?4",
    )?;
    let mut list: Vec<GroupMessage> = stmt
        .query_map(params![group_id, after, except.unwrap_or("-"), limit], |r| {
            let meta: Value =
                r.get::<_, Option<String>>(3)?.and_then(|s| serde_json::from_str(&s).ok()).unwrap_or(Value::Null);
            let notice = r.get::<_, String>(1)? == "group_notice";
            Ok(GroupMessage {
                seq: r.get(0)?,
                author: meta
                    .pointer("/group/author")
                    .filter(|_| !notice)
                    .and_then(|a| serde_json::from_value(a.clone()).ok()),
                notice,
                text: r.get(2)?,
                attachments: meta
                    .get("attachments")
                    .and_then(|a| serde_json::from_value(a.clone()).ok())
                    .unwrap_or_default(),
                from_chat: meta.get("interChat").is_some_and(|o| !o.is_null()),
                depth: meta.pointer("/interChat/depth").and_then(Value::as_u64).unwrap_or(0) as u32,
            })
        })?
        .collect::<Result<_, _>>()?;
    list.reverse();
    Ok(list)
}

/// Adds a participant's message to the group. Returns the timeline item and its position.
pub fn insert_post(
    conn: &Connection,
    group_id: &str,
    author: &GroupAuthor,
    text: &str,
    work: Option<&GroupWork>,
    now: i64,
) -> AppResult<(ChatItem, i64)> {
    let id = uuid::Uuid::new_v4().to_string();
    let seq = chat::next_seq(conn, group_id)?;
    let meta = json!({ "group": { "author": author, "work": work } });
    chat::insert_message(conn, &id, group_id, "assistant", text, Some(&meta), now)?;
    let item = ChatItem::GroupPost { id, author: author.clone(), text: text.to_string(), work: work.cloned(), ts: now };
    Ok((item, seq))
}

pub fn insert_notice(
    conn: &Connection,
    group_id: &str,
    level: GroupNoticeLevel,
    author: Option<&GroupAuthor>,
    text: &str,
    now: i64,
) -> AppResult<(ChatItem, i64)> {
    let id = uuid::Uuid::new_v4().to_string();
    let seq = chat::next_seq(conn, group_id)?;
    let meta = json!({ "notice": { "level": level, "author": author } });
    chat::insert_message(conn, &id, group_id, "group_notice", text, Some(&meta), now)?;
    let item = ChatItem::GroupNotice { id, level, author: author.cloned(), text: text.to_string(), ts: now };
    Ok((item, seq))
}

/// What a participant produced since its last published message.
#[derive(Debug, Default)]
pub struct TurnOutput {
    pub text: String,
    pub error: Option<String>,
    pub work: Option<GroupWork>,
}

/// Reads (and marks as published) what `member_id` produced since the last call.
pub fn take_output(conn: &Connection, member_id: &str) -> AppResult<TurnOutput> {
    let from: i64 =
        conn.query_row("SELECT published_seq FROM group_members WHERE thread_id = ?1", [member_id], |r| r.get(0))?;
    let to = chat::next_seq(conn, member_id)? - 1;
    if to <= from {
        return Ok(TurnOutput::default());
    }
    let last = |role: &str| -> AppResult<Option<String>> {
        Ok(conn
            .query_row(
                "SELECT content FROM messages WHERE thread_id = ?1 AND role = ?2 AND seq > ?3 AND TRIM(content) != ''
                 ORDER BY seq DESC LIMIT 1",
                params![member_id, role, from],
                |r| r.get(0),
            )
            .optional()?)
    };
    let text = last("assistant")?.unwrap_or_default();
    let error = last("error")?;
    let work = turn_work(conn, member_id, from + 1, to)?;
    conn.execute("UPDATE group_members SET published_seq = ?2 WHERE thread_id = ?1", params![member_id, to])?;
    Ok(TurnOutput { text, error, work: Some(work) })
}

/// Tools used and files changed in this range of a participant's timeline (inclusive).
fn turn_work(conn: &Connection, member_id: &str, from_seq: i64, to_seq: i64) -> AppResult<GroupWork> {
    let mut tools = 0u32;
    let mut files = std::collections::HashSet::new();
    let mut stmt =
        conn.prepare_cached("SELECT changes_json FROM tool_calls WHERE thread_id = ?1 AND seq >= ?2 AND seq <= ?3")?;
    let rows = stmt.query_map(params![member_id, from_seq, to_seq], |r| r.get::<_, Option<String>>(0))?;
    for row in rows {
        tools += 1;
        let changes: Vec<Value> = row?.and_then(|s| serde_json::from_str(&s).ok()).unwrap_or_default();
        files.extend(changes.iter().filter_map(|c| c.get("path").and_then(Value::as_str)).map(str::to_string));
    }
    Ok(GroupWork { from_seq, to_seq, tools, files: files.len() as u32 })
}

/// The steps behind a message of the group: tools, thinking and intermediate texts, without the message itself.
pub fn work_items(conn: &Connection, member_id: &str, from_seq: i64, to_seq: i64) -> AppResult<Vec<ChatItem>> {
    let mut items = chat::history_range(conn, member_id, from_seq, to_seq)?;
    if let Some(last) = items.iter().rposition(|i| matches!(i, ChatItem::Text { text, .. } if !text.trim().is_empty()))
    {
        items.remove(last);
    }
    items.retain(|i| !matches!(i, ChatItem::User { .. } | ChatItem::Turn { .. }));
    Ok(items)
}

// ---- shared tasks -----------------------------------------------------------------------------

/// `./src\ui/**` → `src/ui` (a file, or a folder and everything in it). Absolute paths are made relative to `cwd`.
pub fn normalize_path(raw: &str, cwd: Option<&str>) -> String {
    let slashed = |s: &str| s.trim().replace('\\', "/");
    let mut path = slashed(raw);
    if let Some(root) = cwd.map(slashed) {
        let root = root.trim_end_matches('/');
        if let (Some(head), Some(rest)) = (path.get(..root.len()), path.get(root.len()..))
            && !root.is_empty()
            && head.eq_ignore_ascii_case(root)
            && rest.starts_with('/')
        {
            path = rest[1..].to_string();
        }
    }
    let path = path.trim_start_matches("./").trim_end_matches("/**").trim_end_matches("/*").trim_end_matches('/');
    if cfg!(windows) { path.to_lowercase() } else { path.to_string() }
}

/// Whether two normalized reservations share a file.
pub fn overlaps(a: &str, b: &str) -> bool {
    let inside = |file: &str, dir: &str| file.strip_prefix(dir).is_some_and(|rest| rest.starts_with('/'));
    !a.is_empty() && !b.is_empty() && (a == b || inside(a, b) || inside(b, a))
}

fn normalize_files(files: &[String], cwd: Option<&str>) -> Vec<String> {
    let mut out: Vec<String> = files.iter().map(|f| normalize_path(f, cwd)).filter(|f| !f.is_empty()).collect();
    out.sort();
    out.dedup();
    out
}

pub fn add_task(
    conn: &Connection,
    group_id: &str,
    title: &str,
    owner: Option<&str>,
    files: &[String],
    cwd: Option<&str>,
    now: i64,
) -> AppResult<u32> {
    let title = title.trim();
    if title.is_empty() {
        return Err(AppError::Invalid(crate::tr!("title manquant", "missing title")));
    }
    let n: u32 =
        conn.query_row("SELECT COALESCE(MAX(n), 0) + 1 FROM group_tasks WHERE group_id = ?1", [group_id], |r| {
            r.get(0)
        })?;
    conn.execute(
        "INSERT INTO group_tasks (group_id, n, title, owner, files_json, created_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?6)",
        params![group_id, n, title, owner, serde_json::to_string(&normalize_files(files, cwd))?, now],
    )?;
    Ok(n)
}

pub fn set_given_by(conn: &Connection, group_id: &str, n: u32, member: &str) -> AppResult<()> {
    conn.execute("UPDATE group_tasks SET given_by = ?3 WHERE group_id = ?1 AND n = ?2", params![group_id, n, member])?;
    Ok(())
}

/// `worker` finished task `n`: who gets its report, once everything that participant handed out is done.
pub fn reports_to(conn: &Connection, group_id: &str, n: u32, worker: &str) -> AppResult<Option<String>> {
    let tasks = tasks(conn, group_id)?;
    let boss = tasks.iter().find(|t| t.n == n).and_then(|t| t.given_by.clone()).filter(|b| b != worker);
    let left = |b: &str| {
        tasks.iter().any(|t| {
            t.given_by.as_deref() == Some(b) && t.owner_id.as_deref() != Some(b) && t.status != GroupTaskStatus::Done
        })
    };
    Ok(boss.filter(|b| !left(b)))
}

fn task(conn: &Connection, group_id: &str, n: u32) -> AppResult<GroupTask> {
    tasks(conn, group_id)?
        .into_iter()
        .find(|t| t.n == n)
        .ok_or_else(|| AppError::NotFound(crate::tr!("aucune tâche #{n}", "no task #{n}")))
}

/// Someone else's work in progress on one of `files`.
pub fn reserved_by_other(
    conn: &Connection,
    group_id: &str,
    member_id: &str,
    files: &[String],
) -> AppResult<Option<(GroupTask, String)>> {
    for t in tasks(conn, group_id)? {
        if t.status != GroupTaskStatus::Doing || t.owner_id.as_deref() == Some(member_id) {
            continue;
        }
        if let Some(file) = files.iter().find(|f| t.files.iter().any(|r| overlaps(r, f))) {
            let file = file.clone();
            return Ok(Some((t, file)));
        }
    }
    Ok(None)
}

/// Takes a task and reserves its files (in one step: the whole call holds the database).
pub fn claim_task(
    conn: &Connection,
    group_id: &str,
    member_id: &str,
    n: u32,
    files: &[String],
    cwd: Option<&str>,
    now: i64,
) -> AppResult<GroupTask> {
    let current = task(conn, group_id, n)?;
    if current.status == GroupTaskStatus::Done {
        return Err(AppError::Invalid(crate::tr!("la tâche #{n} est déjà terminée", "task #{n} is already done")));
    }
    if let Some(owner) = current.owner.as_deref().filter(|_| current.owner_id.as_deref() != Some(member_id)) {
        return Err(AppError::Invalid(crate::tr!(
            "la tâche #{n} est déjà prise par {owner}",
            "task #{n} is already taken by {owner}"
        )));
    }
    let files = if files.is_empty() { current.files } else { normalize_files(files, cwd) };
    if let Some((other, file)) = reserved_by_other(conn, group_id, member_id, &files)? {
        let owner = other.owner.unwrap_or_default();
        return Err(AppError::Invalid(crate::tr!(
            "« {file} » est réservé par {owner} (tâche #{}) : vois avec {owner} ou choisis d'autres fichiers",
            "“{file}” is reserved by {owner} (task #{}): agree with {owner} or pick other files",
            other.n
        )));
    }
    conn.execute(
        "UPDATE group_tasks SET owner = ?3, status = 'doing', files_json = ?4, nudged = 0, updated_at = ?5
         WHERE group_id = ?1 AND n = ?2",
        params![group_id, n, member_id, serde_json::to_string(&files)?, now],
    )?;
    task(conn, group_id, n)
}

/// Ends (`done`) or gives back a task; only its owner can, or anyone when it has none.
pub fn close_task(
    conn: &Connection,
    group_id: &str,
    member_id: &str,
    n: u32,
    done: bool,
    now: i64,
) -> AppResult<GroupTask> {
    let current = task(conn, group_id, n)?;
    if let Some(owner) = current.owner.as_deref().filter(|_| current.owner_id.as_deref() != Some(member_id)) {
        return Err(AppError::Invalid(crate::tr!(
            "la tâche #{n} appartient à {owner}",
            "task #{n} belongs to {owner}"
        )));
    }
    if done {
        conn.execute(
            "UPDATE group_tasks SET status = 'done', owner = ?3, nudged = 0, updated_at = ?4
             WHERE group_id = ?1 AND n = ?2",
            params![group_id, n, member_id, now],
        )?;
    } else {
        conn.execute(
            "UPDATE group_tasks SET status = 'open', owner = NULL, nudged = 0, updated_at = ?3
             WHERE group_id = ?1 AND n = ?2",
            params![group_id, n, now],
        )?;
    }
    task(conn, group_id, n)
}

pub fn mark_nudged(conn: &Connection, group_id: &str, member_id: &str) -> AppResult<()> {
    conn.execute(
        "UPDATE group_tasks SET nudged = 1 WHERE group_id = ?1 AND owner = ?2 AND status != 'done'",
        params![group_id, member_id],
    )?;
    Ok(())
}
