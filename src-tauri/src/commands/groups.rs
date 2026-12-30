//! Group chats: creation, resuming, settings and the work behind a message (sending, stopping, deleting… go through
//! the ordinary chat commands).

use serde::Deserialize;
use tauri::State;
use ts_rs::TS;

use crate::agents::events::AgentKind;
use crate::app_settings::GROUP_TURNS;
use crate::attachments::Attachment;
use crate::commands::threads::{NewThreadInput, insert_thread};
use crate::db::chat::ChatItem;
use crate::db::groups::{self, GroupNonstopInput, GroupNonstopMode};
use crate::db::threads::{self, ThreadSummary};
use crate::error::{AppError, AppResult};
use crate::group::names;
use crate::state::{AppState, Shared};

#[derive(Debug, Clone, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct GroupMemberInput {
    pub agent: AgentKind,
    pub model: Option<String>,
    pub effort: Option<String>,
}

#[derive(Debug, Clone, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct NewGroupChatInput {
    /// 2 to 4 agents; the first one coordinates.
    pub members: Vec<GroupMemberInput>,
    pub cwd: Option<String>,
    pub project_id: Option<String>,
    pub permission_mode: Option<String>,
    #[serde(default)]
    pub plan_auto_approve: bool,
    pub prompt: Option<String>,
    #[serde(default)]
    pub attachments: Vec<Attachment>,
    /// Work around the clock from the start (then a single agent is enough).
    #[serde(default)]
    #[ts(optional = nullable)]
    pub nonstop: Option<GroupNonstopInput>,
}

fn no_generic(members: &[GroupMemberInput]) -> AppResult<()> {
    if members.iter().any(|m| m.agent == AgentKind::Generic) {
        return Err(AppError::Invalid(crate::tr!(
            "les CLI génériques ne peuvent pas rejoindre un chat de groupe",
            "generic CLIs cannot join a group chat"
        )));
    }
    Ok(())
}

async fn summary(state: &AppState, id: String) -> AppResult<ThreadSummary> {
    state.db.call(move |c| threads::get(c, &id)?.ok_or_else(|| AppError::NotFound(format!("chat {id}")))).await
}

/// The chat as a group: an ordinary one becomes a group of one (between two turns only).
async fn as_group(state: &Shared, thread_id: &str) -> AppResult<ThreadSummary> {
    let chat = summary(state, thread_id.to_string()).await?;
    if chat.group.is_some() {
        return Ok(chat);
    }
    if chat.group_id.is_some() || chat.agent == AgentKind::Generic || chat.workspace.is_some() {
        return Err(AppError::Invalid(crate::tr!(
            "ce chat ne peut pas devenir un chat de groupe",
            "this chat cannot become a group chat"
        )));
    }
    if chat.status.is_active() || state.agents.is_busy(thread_id) {
        return Err(AppError::Invalid(crate::tr!(
            "l'IA travaille : attends la fin de son tour, ou arrête-la",
            "the AI is working: wait for the end of its turn, or stop it"
        )));
    }
    let catalog = crate::agents::catalog::known().await;
    let handle = names::model_name(&catalog, chat.agent, chat.model.as_deref());
    // Its CLI session goes on from the hidden chat.
    state.agents.shutdown(thread_id);
    let (id, member) = (thread_id.to_string(), uuid::Uuid::new_v4().to_string());
    state.db.call(move |c| groups::convert(c, &id, &member, &handle, crate::util::now_ms())).await?;
    state.groups.forgotten(thread_id).await?;
    summary(state, thread_id.to_string()).await
}

pub(crate) async fn add_group_members_inner(
    state: &Shared,
    thread_id: String,
    members: Vec<GroupMemberInput>,
) -> AppResult<ThreadSummary> {
    no_generic(&members)?;
    let chat = summary(state, thread_id.clone()).await?;
    let present = chat.group.as_ref().map_or(1, |g| g.members.len());
    if members.is_empty() || present + members.len() > *crate::group::MEMBERS.end() {
        return Err(AppError::Invalid(crate::tr!(
            "un chat de groupe réunit 4 IA au maximum",
            "a group chat gathers at most 4 AIs"
        )));
    }
    let chat = as_group(state, &thread_id).await?;
    let catalog = crate::agents::catalog::known().await;
    for m in members {
        let base = names::model_name(&catalog, m.agent, m.model.as_deref());
        let input = NewThreadInput {
            agent: m.agent,
            cwd: chat.cwd.clone(),
            model: m.model,
            effort: m.effort,
            permission_mode: Some(chat.permission_mode.clone()),
            plan_auto_approve: chat.plan_auto_approve,
            title: Some(base.clone()),
            project_id: chat.project_id.clone(),
            prompt: None,
            attachments: Vec::new(),
            workspace: None,
        };
        let member = insert_thread(state, input, Some(thread_id.clone())).await?.id;
        if let Err(err) = state.groups.join(&thread_id, &member, &base).await {
            let id = member.clone();
            state.db.call(move |c| threads::delete(c, &id)).await?;
            return Err(err);
        }
    }
    summary(state, thread_id).await
}

/// Add agents to a conversation under way; an ordinary chat becomes a group.
#[tauri::command]
pub async fn add_group_members(
    state: State<'_, Shared>,
    thread_id: String,
    members: Vec<GroupMemberInput>,
) -> AppResult<ThreadSummary> {
    add_group_members_inner(&state, thread_id, members).await
}

pub(crate) async fn set_group_nonstop_inner(
    state: &Shared,
    thread_id: String,
    input: GroupNonstopInput,
) -> AppResult<ThreadSummary> {
    if input.mode == GroupNonstopMode::On {
        as_group(state, &thread_id).await?;
    }
    state.groups.nonstop(&thread_id, input).await?;
    summary(state, thread_id).await
}

/// 24/7 work: on, paused or off.
#[tauri::command]
pub async fn set_group_nonstop(
    state: State<'_, Shared>,
    thread_id: String,
    input: GroupNonstopInput,
) -> AppResult<ThreadSummary> {
    set_group_nonstop_inner(&state, thread_id, input).await
}

pub(crate) async fn rest_group_member_inner(
    state: &AppState,
    thread_id: String,
    member_id: String,
    until: Option<i64>,
) -> AppResult<()> {
    state.groups.aside(&thread_id, &member_id, until).await
}

/// Set a participant aside until then (Unix ms, 0: until further notice), or take it back (`None`). Meanwhile it only
/// answers messages of the user that name it.
#[tauri::command]
pub async fn rest_group_member(
    state: State<'_, Shared>,
    thread_id: String,
    member_id: String,
    until: Option<i64>,
) -> AppResult<()> {
    rest_group_member_inner(&state, thread_id, member_id, until).await
}

pub(crate) async fn remove_group_member_inner(
    state: &AppState,
    thread_id: String,
    member_id: String,
) -> AppResult<ThreadSummary> {
    state.groups.remove(&thread_id, &member_id).await?;
    summary(state, thread_id).await
}

/// Take a participant out of the group (never the last one). Its messages stay in the conversation.
#[tauri::command]
pub async fn remove_group_member(
    state: State<'_, Shared>,
    thread_id: String,
    member_id: String,
) -> AppResult<ThreadSummary> {
    remove_group_member_inner(&state, thread_id, member_id).await
}

pub(crate) async fn create_group_chat_inner(state: &Shared, input: NewGroupChatInput) -> AppResult<ThreadSummary> {
    let nonstop = input.nonstop.clone().filter(|n| n.mode == GroupNonstopMode::On);
    let alone = nonstop.is_some() && input.members.len() == 1;
    if !alone && !crate::group::MEMBERS.contains(&input.members.len()) {
        return Err(AppError::Invalid(crate::tr!(
            "un chat de groupe réunit 2 à 4 agents",
            "a group chat gathers 2 to 4 agents"
        )));
    }
    no_generic(&input.members)?;
    let root = crate::attachments::root(&state.paths.data_dir);
    let attachments = crate::attachments::validate(&root, &input.attachments)?;
    let catalog = crate::agents::catalog::known().await;
    let names: Vec<String> =
        input.members.iter().map(|m| names::model_name(&catalog, m.agent, m.model.as_deref())).collect();
    let thread = |agent, model, effort, title| NewThreadInput {
        agent,
        cwd: input.cwd.clone(),
        model,
        effort,
        permission_mode: input.permission_mode.clone(),
        plan_auto_approve: input.plan_auto_approve,
        title,
        project_id: input.project_id.clone(),
        prompt: None,
        attachments: Vec::new(),
        workspace: None,
    };
    let group = insert_thread(state, thread(input.members[0].agent, None, None, None), None).await?;
    let id = group.id;
    let filled = async {
        let gid = id.clone();
        state
            .db
            .call(move |c| {
                let max_turns = crate::app_settings::load(c)?.group_chat.max_turns;
                groups::create(c, &gid, max_turns)
            })
            .await?;
        for (position, (m, handle)) in input.members.iter().zip(names::unique(&names)).enumerate() {
            let own = thread(m.agent, m.model.clone(), m.effort.clone(), Some(handle.clone()));
            let member = insert_thread(state, own, Some(id.clone())).await?;
            let gid = id.clone();
            state.db.call(move |c| groups::add_member(c, &gid, &member.id, position, &handle)).await?;
        }
        AppResult::Ok(())
    }
    .await;
    if let Err(err) = filled {
        // All or nothing (its participants go with it).
        let gid = id.clone();
        state.db.call(move |c| threads::delete(c, &gid)).await?;
        return Err(err);
    }
    let prompt = input.prompt.unwrap_or_default();
    if !prompt.trim().is_empty() || !attachments.is_empty() {
        state.groups.send_user(&id, &prompt, attachments, None).await?;
    }
    if let Some(nonstop) = nonstop {
        state.groups.nonstop(&id, nonstop).await?;
    }
    state.db.call(move |c| threads::get(c, &id)?.ok_or_else(|| AppError::NotFound(id.clone()))).await
}

/// Create a chat shared by several agents, and send it its first message.
#[tauri::command]
pub async fn create_group_chat(state: State<'_, Shared>, input: NewGroupChatInput) -> AppResult<ThreadSummary> {
    create_group_chat_inner(&state, input).await
}

pub(crate) async fn continue_group_inner(
    state: &AppState,
    thread_id: String,
    member_id: Option<String>,
) -> AppResult<()> {
    state.groups.resume(&thread_id, member_id).await
}

/// Resume a paused or stopped group, or only one of its participants.
#[tauri::command]
pub async fn continue_group(state: State<'_, Shared>, thread_id: String, member_id: Option<String>) -> AppResult<()> {
    continue_group_inner(&state, thread_id, member_id).await
}

pub(crate) async fn set_group_turns_inner(state: &AppState, thread_id: String, max_turns: u32) -> AppResult<()> {
    let max = max_turns.clamp(*GROUP_TURNS.start(), *GROUP_TURNS.end());
    let id = thread_id.clone();
    state.db.call(move |c| groups::set_max_turns(c, &id, max)).await?;
    state.groups.refresh(&thread_id, Some(max));
    Ok(())
}

/// Turns each participant may take after a message of the user (0: no limit).
#[tauri::command]
pub async fn set_group_turns(state: State<'_, Shared>, thread_id: String, max_turns: u32) -> AppResult<()> {
    set_group_turns_inner(&state, thread_id, max_turns).await
}

/// Longest continuous work (minutes).
const MAX_WORK_MINUTES: u32 = 12 * 60;

pub(crate) async fn set_group_work_inner(state: &AppState, thread_id: String, minutes: Option<u32>) -> AppResult<()> {
    let until = minutes.filter(|m| *m > 0).map(|m| crate::util::now_ms() + i64::from(m.min(MAX_WORK_MINUTES)) * 60_000);
    state.groups.work_until(&thread_id, until).await
}

/// Continuous work for `minutes`: the group starts another round whenever it has nothing left to do (`None`: off).
#[tauri::command]
pub async fn set_group_work(state: State<'_, Shared>, thread_id: String, minutes: Option<u32>) -> AppResult<()> {
    set_group_work_inner(&state, thread_id, minutes).await
}

pub(crate) async fn get_group_work_inner(
    state: &AppState,
    member_id: String,
    from_seq: i64,
    to_seq: i64,
) -> AppResult<Vec<ChatItem>> {
    state.db.call(move |c| groups::work_items(c, &member_id, from_seq, to_seq)).await
}

/// Tools, thinking and intermediate texts behind a participant's message.
#[tauri::command]
pub async fn get_group_work(
    state: State<'_, Shared>,
    member_id: String,
    from_seq: i64,
    to_seq: i64,
) -> AppResult<Vec<ChatItem>> {
    get_group_work_inner(&state, member_id, from_seq, to_seq).await
}
