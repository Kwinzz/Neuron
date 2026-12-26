//! `neuron_group`: the MCP tool of a group's participants (conversation and shared tasks). Runs in the app, through the
//! control channel; the caller is the chat its session token was issued for, never an argument.

use serde::Deserialize;

use crate::db::groups::{self, GroupTaskStatus};
use crate::db::threads;
use crate::error::{AppError, AppResult};
use crate::group::names::{Named, mentions};
use crate::state::Shared;
use crate::util::now_ms;

const READ_DEFAULT: u32 = 20;
const READ_MAX: u32 = 60;

#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct GroupToolInput {
    pub action: String,
    pub text: Option<String>,
    pub title: Option<String>,
    /// Handle of a participant.
    pub assignee: Option<String>,
    pub id: Option<u32>,
    pub files: Vec<String>,
    pub limit: Option<u32>,
}

/// Finished tasks still listed: the board comes with every answer of the tool, a long work would fill the agent's context.
const DONE_SHOWN: usize = 5;

/// Unfinished tasks and the last finished ones.
pub(super) fn board(tasks: &[groups::GroupTask]) -> String {
    if tasks.is_empty() {
        return crate::tr!("Aucune tâche.", "No tasks.");
    }
    let done = tasks.iter().filter(|t| t.status == GroupTaskStatus::Done).count();
    let mut hidden = done.saturating_sub(DONE_SHOWN);
    let mut lines = Vec::new();
    if hidden > 0 {
        lines.push(crate::tr!("({hidden} tâches plus anciennes terminées)", "({hidden} older finished tasks)"));
    }
    for t in tasks {
        if hidden > 0 && t.status == GroupTaskStatus::Done {
            hidden -= 1;
        } else {
            lines.push(super::task_line(t));
        }
    }
    lines.join("\n")
}

/// The result of an action, with what the others said meanwhile: no need of another turn to read it.
async fn with_news(state: &Shared, caller: &str, text: String) -> String {
    match state.groups.catch_up(caller).await {
        Ok(news) if !news.is_empty() => {
            let news = news.iter().map(super::quoted).collect::<Vec<_>>().join("\n\n");
            crate::tr!(
                "{text}\n\nMessages arrivés pendant ton tour (tiens-en compte dans ta réponse) :\n\n{news}",
                "{text}\n\nMessages received during your turn (take them into account in your answer):\n\n{news}"
            )
        }
        Ok(_) => text,
        Err(err) => {
            tracing::warn!("group messages not handed over: {err}");
            text
        }
    }
}

/// Runs one action of the participant `caller` and returns the text for its agent.
pub async fn run(state: &Shared, caller: &str, input: GroupToolInput) -> AppResult<String> {
    let me = caller.to_string();
    let (group, cwd) = state
        .db
        .call(move |c| {
            let group = groups::group_of(c, &me)?.ok_or_else(super::not_a_member)?;
            Ok((group, threads::runtime(c, &me)?.and_then(|r| r.cwd)))
        })
        .await?;
    let (me, gid) = (caller.to_string(), group.clone());
    let action = input.action.trim().to_string();
    match action.as_str() {
        "post" => {
            state.groups.post(caller, input.text.as_deref().unwrap_or_default()).await?;
            Ok(crate::tr!(
                "Message publié dans le chat de groupe. Ne le redis pas à la fin de ton tour : si tu n'as rien de \
                 nouveau à dire, termine par `<!-- neuron: pass -->` seul.",
                "Message posted in the group chat. Don't say it again at the end of your turn: with nothing new to \
                 say, end with `<!-- neuron: pass -->` alone."
            ))
        }
        "read" => {
            let limit = input.limit.unwrap_or(READ_DEFAULT).clamp(1, READ_MAX);
            let unread = state.groups.catch_up(caller).await?;
            let messages = state.db.call(move |c| groups::messages_since(c, &gid, 0, None, limit)).await?;
            // Unread ones beyond the limit are shown too: they won't be handed to it again.
            let first = messages.first().map_or(0, |m| m.seq);
            let older = unread.iter().filter(|m| m.seq < first);
            let lines: Vec<String> = older.chain(&messages).map(super::quoted).collect();
            Ok(lines.join("\n\n"))
        }
        "tasks" => {
            let text = board(&state.db.call(move |c| groups::tasks(c, &gid)).await?);
            let quotas = state.groups.ask(|reply| super::Cmd::Quotas { group, member: me, reply }).await?;
            Ok(with_news(state, caller, format!("{text}\n\n{quotas}")).await)
        }
        "add_task" | "claim" | "complete" | "release" => {
            let act = action.clone();
            let (text, assigned, boss) = state
                .db
                .call(move |c| {
                    let now = now_ms();
                    let need_id = || input.id.ok_or_else(|| AppError::Invalid(crate::tr!("id manquant", "missing id")));
                    let title = input.title.as_deref().unwrap_or_default();
                    let (mut assigned, mut boss) = (None, None);
                    let done = match act.as_str() {
                        "add_task" => {
                            let owner = match input.assignee.as_deref().map(|a| a.trim().trim_start_matches('@')) {
                                Some(name) if !name.is_empty() => {
                                    let members: Vec<Named> = groups::member_rows(c, &gid)?
                                        .into_iter()
                                        .map(|m| Named { id: m.thread_id, handle: m.handle, agent: m.agent })
                                        .collect();
                                    let found = mentions(&format!("@{name}"), &members);
                                    match found.as_slice() {
                                        [one] => Some(one.clone()),
                                        _ => {
                                            let known: Vec<String> = members.into_iter().map(|m| m.handle).collect();
                                            return Err(AppError::Invalid(crate::tr!(
                                                "participant inconnu : {name} (participants : {})",
                                                "unknown participant: {name} (participants: {})",
                                                known.join(", ")
                                            )));
                                        }
                                    }
                                }
                                _ => None,
                            };
                            let n =
                                groups::add_task(c, &gid, title, owner.as_deref(), &input.files, cwd.as_deref(), now)?;
                            groups::set_given_by(c, &gid, n, &me)?;
                            assigned = owner.filter(|o| *o != me);
                            crate::tr!("Tâche #{n} ajoutée.", "Task #{n} added.")
                        }
                        "claim" => {
                            // With a title: a new task, created and taken at once (or not at all).
                            let tx = c.transaction()?;
                            let n = match input.id {
                                Some(n) => n,
                                None => groups::add_task(&tx, &gid, title, None, &input.files, cwd.as_deref(), now)?,
                            };
                            let t = groups::claim_task(&tx, &gid, &me, n, &input.files, cwd.as_deref(), now)?;
                            tx.commit()?;
                            crate::tr!("Tâche prise : {}", "Task taken: {}", super::task_line(&t))
                        }
                        done_or_release => {
                            let done = done_or_release == "complete";
                            let t = groups::close_task(c, &gid, &me, need_id()?, done, now)?;
                            if done {
                                boss = groups::reports_to(c, &gid, t.n, &me)?;
                            }
                            super::task_line(&t)
                        }
                    };
                    Ok((format!("{done}\n\n{}", board(&groups::tasks(c, &gid)?)), assigned, boss))
                })
                .await?;
            state.groups.tasks_changed(&group, assigned, boss.map(|boss| (caller.to_string(), boss)));
            Ok(with_news(state, caller, text).await)
        }
        other => Err(AppError::Invalid(crate::tr!("action inconnue : {other}", "unknown action: {other}"))),
    }
}
