//! Agents left behind by a Neuron that crashed or was killed.
//!
//! Claude Code and Antigravity end when Neuron's end of their stdin closes. `codex exec` has its whole prompt already:
//! it goes on changing files with nobody watching, and keeps its conversation locked (« already has an active writer »),
//! so the chat can't resume. They are recognized by the chat id every agent gets in its environment.

use std::collections::HashSet;

use sysinfo::{ProcessRefreshKind, ProcessesToUpdate, System, UpdateKind};

use crate::agents::kill_process_tree;
use crate::agents::process::THREAD_ID_ENV;
use crate::state::Shared;

/// A turn started by Neuron (`codex exec … --json`), directly or through npm's shim; not what the agent itself opened
/// (editor, server…), which has the same environment.
fn is_codex_turn(cmd: &[String]) -> bool {
    let has = |word: &str| cmd.iter().any(|a| a.split_whitespace().any(|w| w.trim_matches('"') == word));
    cmd.iter().take(5).any(|a| a.to_lowercase().contains("codex")) && has("exec") && has("--json")
}

/// Unix: the process orphans are handed to — PID 1 whatever its name, the session's systemd, WSL's relay.
fn adopts_orphans(pid: u32, name: &str) -> bool {
    pid == 1 || matches!(name, "systemd" | "init") || name.starts_with("Relay(")
}

/// The chat a process works for.
fn chat_of(environ: &[String]) -> Option<&str> {
    environ.iter().find_map(|v| v.strip_prefix(THREAD_ID_ENV)?.strip_prefix('='))
}

/// Roots of the turns of `chats` whose Neuron is gone.
fn find(chats: &HashSet<String>) -> Vec<u32> {
    let mut system = System::new();
    let kind = ProcessRefreshKind::nothing().without_tasks();
    system.refresh_processes_specifics(
        ProcessesToUpdate::All,
        true,
        kind.with_cmd(UpdateKind::Always).with_environ(UpdateKind::Always),
    );
    let text = |list: &[std::ffi::OsString]| list.iter().map(|a| a.to_string_lossy().into_owned()).collect::<Vec<_>>();
    system
        .processes()
        .iter()
        .filter(|(_, p)| {
            // Its parent is alive: a shim, or another program that has nothing to do with the crash. Under Unix an
            // orphan is handed to init (or the session's systemd), a parent that isn't Neuron.
            let parent = p.parent().and_then(|id| system.process(id));
            let orphan = match parent {
                None => true,
                Some(parent) => {
                    // Windows keeps the number of a dead parent, maybe given to a newer process since.
                    parent.start_time() > p.start_time()
                        || (cfg!(unix) && adopts_orphans(parent.pid().as_u32(), &parent.name().to_string_lossy()))
                }
            };
            orphan
                && is_codex_turn(&text(p.cmd()))
                && chat_of(&text(p.environ())).is_some_and(|chat| chats.contains(chat))
        })
        .map(|(pid, _)| pid.as_u32())
        .collect()
}

/// Ends the turns left by the previous run on this data folder (it is locked: no other Neuron owns them).
pub fn spawn_cleanup(state: &Shared) {
    let state = state.clone();
    tauri::async_runtime::spawn(async move {
        let chats = state
            .db
            .call(|c| {
                let mut stmt = c.prepare("SELECT id FROM threads WHERE agent = 'codex'")?;
                let ids = stmt.query_map([], |r| r.get::<_, String>(0))?.collect::<Result<HashSet<_>, _>>()?;
                Ok(ids)
            })
            .await;
        let chats = match chats {
            Ok(chats) if !chats.is_empty() => chats,
            Ok(_) => return,
            Err(err) => return tracing::warn!("orphan agents not looked for: {err}"),
        };
        let done = tokio::task::spawn_blocking(move || {
            for pid in find(&chats) {
                tracing::info!(pid, "ending a Codex turn left by the previous run");
                kill_process_tree(pid);
            }
        });
        if let Err(err) = done.await {
            tracing::warn!("orphan agents not looked for: {err}");
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    fn cmd(line: &[&str]) -> Vec<String> {
        line.iter().map(ToString::to_string).collect()
    }

    #[test]
    fn only_codex_turns_are_recognized() {
        assert!(is_codex_turn(&cmd(&["C:\\bin\\codex.exe", "exec", "--json", "-"])));
        assert!(is_codex_turn(&cmd(&["node", "/usr/lib/codex/bin/codex.js", "exec", "--sandbox", "x", "--json"])));
        assert!(is_codex_turn(&cmd(&["cmd.exe", "/d", "/c", "\"codex.cmd\" exec --json -"])));
        assert!(!is_codex_turn(&cmd(&["codex", "resume"])));
        assert!(!is_codex_turn(&cmd(&["code", "C:\\codex\\notes.txt"])));
        assert!(!is_codex_turn(&cmd(&["npm", "exec", "--json"])));
    }

    #[test]
    fn orphans_are_recognized_by_their_new_parent() {
        assert!(adopts_orphans(1, "runit"));
        assert!(adopts_orphans(1234, "systemd"));
        assert!(adopts_orphans(1234, "Relay(1235)"));
        assert!(!adopts_orphans(1234, "node"));
        assert!(!adopts_orphans(1234, "neuron"));
    }

    #[test]
    fn the_chat_is_read_from_the_environment() {
        assert_eq!(chat_of(&cmd(&["PATH=x", "NEURON_THREAD_ID=abc"])), Some("abc"));
        assert_eq!(chat_of(&cmd(&["NEURON_THREAD_ID_X=abc"])), None);
    }
}
