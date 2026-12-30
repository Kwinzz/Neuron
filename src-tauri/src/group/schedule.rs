//! Who speaks next in a group chat. Pure state machine: no I/O, no clock (see the tests for the rules).
//!
//! - A user message wakes the agents it is for (all, unless it mentions some) and resets the turn counters.
//! - A user message for some of them takes nothing away from the others: what they were asked before stays due.
//! - Once every agent asked has answered, each one gets the others' answers, once.
//! - After that, an agent only takes a turn when it is mentioned, given a task, or still owns an unfinished task.
//! - Who mentions colleagues reads their answers, once all of them are done.
//! - What a participant reads during its turn (`neuron_group`) doesn't wake it again, unless a mention stays unanswered.
//! - An agent set aside can answer a direct mention from the user or a colleague for one turn.
//! - An agent out of turns waits: the group pauses when nobody else can go on.

use crate::agents::events::AgentKind;
use crate::db::groups::GroupDelivery;

/// Why a participant must take a turn. Stored in `group_members.wake` (0: nothing to do).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Wake {
    /// Messages it hasn't read.
    News,
    /// It owns an unfinished task.
    Task,
    /// The user resumes a paused, stopped or failed agent.
    Resume,
    /// Continuous work: nothing left to do, it starts another round.
    Round,
}

impl Wake {
    pub fn to_db(wake: Option<Wake>) -> u8 {
        match wake {
            None => 0,
            Some(Wake::News) => 1,
            Some(Wake::Task) => 2,
            Some(Wake::Resume) => 3,
            Some(Wake::Round) => 4,
        }
    }

    pub fn from_db(value: u8) -> Option<Wake> {
        match value {
            1 => Some(Wake::News),
            2 => Some(Wake::Task),
            3 => Some(Wake::Resume),
            4 => Some(Wake::Round),
            _ => None,
        }
    }
}

/// A colleague's mention, waiting for an answer.
#[derive(Debug, Clone)]
struct Owed {
    asker: String,
    /// Position of its message.
    at: i64,
    /// Only a message written after this one answers it.
    after: i64,
}

#[derive(Debug, Clone)]
pub struct Member {
    pub id: String,
    pub handle: String,
    pub agent: AgentKind,
    /// Last group message handed to it.
    pub seen: i64,
    /// The same when its current turn started: what came later was read on the way.
    handed: i64,
    /// The same before its current turn.
    seen_before: Option<i64>,
    /// Last group message written by someone else.
    pub last_other: i64,
    pub turns: u32,
    pub wake: Option<Wake>,
    pub running: bool,
    /// Failed or stopped: left alone until the user speaks or resumes it.
    pub benched: bool,
    /// Subscription near its limit: what it must do waits, unless it is asked by name.
    pub resting: bool,
    /// Nothing left of its subscription: even that waits.
    pub spent: bool,
    /// Set aside by the user until then (Unix ms, 0: until they say so).
    pub aside: Option<i64>,
    /// Set aside or resting, but asked by name (by the user or a colleague): it takes one turn.
    called: bool,
    /// Its current turn is that one.
    pub on_call: bool,
    /// Position of the message that announced it, until its first turn: what came before was for the others.
    pub joined_at: Option<i64>,
    /// Reads its message at the end of its turn: it finished the last task handed out by that one.
    reports_to: Option<String>,
    /// Colleagues that mentioned it and wait for its answer.
    owes: Vec<Owed>,
    /// Colleagues that answered its mention since its last turn.
    pub answered_by: Vec<String>,
    /// Its last message in the group.
    last_post: i64,
    /// Asked by the current user message, or still answering an earlier one.
    asked: bool,
    /// Position of the last user message for it.
    asked_at: i64,
    /// Asked, and hasn't answered yet.
    answering: bool,
}

impl Member {
    pub fn new(id: String, handle: String, agent: AgentKind) -> Self {
        Self {
            id,
            handle,
            agent,
            seen: 0,
            handed: 0,
            seen_before: None,
            last_other: 0,
            turns: 0,
            wake: None,
            running: false,
            benched: false,
            resting: false,
            spent: false,
            aside: None,
            called: false,
            on_call: false,
            joined_at: None,
            reports_to: None,
            owes: Vec::new(),
            answered_by: Vec::new(),
            last_post: 0,
            asked: false,
            asked_at: 0,
            answering: false,
        }
    }

    fn has_news(&self) -> bool {
        self.last_other > self.seen
    }

    /// Only works when asked by name.
    pub fn asleep(&self) -> bool {
        self.resting || self.aside.is_some()
    }

    /// Asleep, but asked by name.
    pub fn is_called(&self) -> bool {
        self.called && self.asleep()
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TurnEnd {
    Answered,
    Failed,
    Stopped,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Step {
    /// These participants take a turn now.
    Start(Vec<(String, Wake)>),
    /// Agents are at work, nobody else to start.
    Working,
    /// Everyone still wanted is out of turns.
    Paused,
    /// Nothing left to do.
    Settled,
}

#[derive(Debug, Clone)]
pub struct Schedule {
    pub members: Vec<Member>,
    /// 0: no limit.
    pub max_turns: u32,
    /// Position of the user message being answered.
    pub round_seq: i64,
    /// First answers were passed around.
    shared: bool,
    /// Stopped by the user, or not resumed since Neuron started: nobody starts by itself.
    pub held: bool,
    /// 24/7 work: no turn limit.
    pub endless: bool,
}

impl Schedule {
    pub fn new(members: Vec<Member>, max_turns: u32) -> Self {
        Self { members, max_turns, round_seq: 0, shared: true, held: true, endless: false }
    }

    pub fn member(&self, id: &str) -> Option<&Member> {
        self.members.iter().find(|m| m.id == id)
    }

    fn member_mut(&mut self, id: &str) -> Option<&mut Member> {
        self.members.iter_mut().find(|m| m.id == id)
    }

    pub fn running(&self) -> usize {
        self.members.iter().filter(|m| m.running).count()
    }

    /// Who a message of the user is for (empty: everyone): those it names, else those awake. Everyone asleep: the
    /// first one that still can, the user must get an answer.
    pub fn audience(&self, named: Vec<String>) -> Vec<String> {
        if !named.is_empty() || !self.members.iter().any(Member::asleep) {
            return named;
        }
        let awake: Vec<String> = self.members.iter().filter(|m| !m.asleep()).map(|m| m.id.clone()).collect();
        if !awake.is_empty() {
            return awake;
        }
        let first = self.members.iter().find(|m| !m.spent).or(self.members.first());
        first.map(|m| m.id.clone()).into_iter().collect()
    }

    /// A participant leaves the group: nobody waits for it any more.
    pub fn remove(&mut self, id: &str) {
        let Some(m) = self.member_mut(id) else { return };
        m.aside = None;
        m.asked_at = 0;
        // Like a stopped turn: those waiting only for its answer go on.
        self.ended(id, TurnEnd::Stopped);
        self.members.retain(|m| m.id != id);
        for m in &mut self.members {
            m.owes.retain(|o| o.asker != id);
            m.answered_by.retain(|a| a != id);
            m.reports_to = m.reports_to.take().filter(|b| b != id);
        }
    }

    /// The user sets a participant aside, or takes it back (`None`).
    pub fn set_aside(&mut self, id: &str, aside: Option<i64>) {
        let busy = !self.held && self.running() > 0;
        if let Some(m) = self.member_mut(id) {
            m.aside = aside;
            m.called = false;
            if aside.is_none() {
                m.benched = false;
                // The others are at work: it catches up with them.
                m.wake = (busy && !m.running && m.has_news()).then_some(Wake::News);
            }
        }
    }

    /// A message of the user at `seq`, for `targets` (empty: everyone).
    pub fn user_message(&mut self, seq: i64, targets: &[String]) {
        let held = std::mem::replace(&mut self.held, false);
        self.round_seq = seq;
        for m in &mut self.members {
            m.last_other = seq;
            m.turns = 0;
            m.benched = false;
            if !held && !targets.is_empty() && !targets.contains(&m.id) {
                // Not for it: it still has to read what it was asked meanwhile, by the user or a colleague.
                let due = (m.answering && m.asked_at > m.seen)
                    || m.owes.iter().any(|o| o.at > m.seen)
                    || !m.answered_by.is_empty();
                m.wake = m.wake.filter(|w| due || *w == Wake::Task);
                m.asked = m.answering;
                continue;
            }
            // Whoever isn't answering a colleague right now turns to the user's message.
            let (running, seen) = (m.running, m.seen);
            m.owes.retain(|o| running && o.at <= seen);
            m.answered_by.clear();
            m.asked = targets.is_empty() || targets.contains(&m.id);
            m.called = m.asked;
            m.answering = m.asked;
            if m.asked {
                m.asked_at = seq;
            }
            m.wake = m.asked.then_some(Wake::News);
        }
        self.shared = self.members.iter().filter(|m| m.asked_at == seq).count() < 2;
    }

    /// A message of a participant (`None`: Neuron itself), waking those it mentions.
    pub fn post(&mut self, seq: i64, author: Option<&str>, mentions: &[String]) {
        for m in self.members.iter_mut().filter(|m| Some(m.id.as_str()) != author) {
            m.last_other = seq;
            if mentions.contains(&m.id) {
                m.wake = m.wake.or(Some(Wake::News));
                if let Some(author) = author {
                    m.called = true;
                    m.owes.push(Owed { asker: author.to_string(), at: seq, after: seq });
                }
            }
        }
        if let Some(m) = author.and_then(|id| self.member_mut(id)) {
            m.last_post = seq;
        }
    }

    /// A colleague gave it a task.
    pub fn assigned(&mut self, id: &str) {
        if let Some(m) = self.member_mut(id) {
            m.wake = m.wake.or(Some(Wake::Task));
        }
    }

    /// `worker` finished the last task handed out by `boss`.
    pub fn reports(&mut self, worker: &str, boss: String) {
        if let Some(m) = self.member_mut(worker) {
            m.reports_to = Some(boss);
        }
    }

    /// The participant takes its turn, with every message up to `latest`.
    pub fn started(&mut self, id: &str, latest: i64) {
        if let Some(m) = self.member_mut(id) {
            m.running = true;
            m.on_call = m.is_called();
            m.called = false;
            m.turns += 1;
            m.joined_at = None;
            m.wake = None;
            m.answered_by.clear();
            m.seen_before = Some(std::mem::replace(&mut m.seen, latest));
            m.handed = latest;
        }
    }

    /// It read every message up to `latest` during its turn.
    pub fn caught_up(&mut self, id: &str, latest: i64) {
        if let Some(m) = self.member_mut(id).filter(|m| m.running && latest > m.seen) {
            // What it wrote before reading a mention doesn't answer it.
            for o in m.owes.iter_mut().filter(|o| o.at > m.seen) {
                o.after = o.after.max(m.last_post);
            }
            m.seen = latest;
            m.called = false;
            m.answered_by.clear();
        }
    }

    /// A message handed to it during its turn (at `seq`) never reached it: it waits for the next one.
    pub fn missed(&mut self, id: &str, seq: i64) {
        if let Some(m) = self.member_mut(id).filter(|m| m.seen >= seq) {
            m.seen = seq - 1;
            m.called = true;
            m.wake = m.wake.or(Some(Wake::News));
        }
    }

    /// What became of the user's last message, for a participant that was at work when it came.
    pub fn delivery(&self, id: &str) -> Option<GroupDelivery> {
        let m = self.member(id).filter(|m| m.running && m.asked_at == self.round_seq)?;
        if m.asked_at > m.seen {
            Some(GroupDelivery::Waiting)
        } else {
            (m.asked_at > m.handed && m.last_post < m.asked_at).then_some(GroupDelivery::Live)
        }
    }

    /// `busy`: participants with an unfinished task. The others have nothing to be reminded of.
    pub fn tasks_left(&mut self, busy: &[String]) {
        for m in self.members.iter_mut().filter(|m| m.wake == Some(Wake::Task) && !busy.contains(&m.id)) {
            m.wake = m.has_news().then_some(Wake::News);
        }
    }

    /// Its turn failed before the agent did anything: what it was handed is handed again when it resumes.
    pub fn unread(&mut self, id: &str) {
        if let Some(m) = self.member_mut(id)
            && let Some(before) = m.seen_before.take()
        {
            m.seen = before;
        }
    }

    /// Its agent started working by itself (a background task ended…).
    pub fn self_started(&mut self, id: &str) {
        if let Some(m) = self.member_mut(id) {
            m.running = true;
        }
    }

    pub fn ended(&mut self, id: &str, end: TurnEnd) {
        let mut boss = None;
        let mut answered = Vec::new();
        if let Some(m) = self.member_mut(id) {
            boss = m.reports_to.take();
            m.running = false;
            m.on_call = false;
            // The end of a turn started before the user's message answers something else.
            // `handed` too: what a failed turn was handed counts as unread again.
            let asked_since = m.answering && m.asked_at > m.seen.max(m.handed);
            m.answering = asked_since;
            if end != TurnEnd::Answered && asked_since {
                // The user wrote after stopping it (or before it failed): it takes that turn.
            } else if end != TurnEnd::Answered {
                // Set aside in the middle of a turn: it can still be asked by name.
                m.benched = m.aside.is_none();
                m.wake = m.wake.filter(|_| m.aside.is_some() && m.called);
            } else {
                // A mention posted during the turn is for the next one; « nothing to add » answers nobody.
                let (seen, last_post) = (m.seen, m.last_post);
                let (read, mut later): (Vec<_>, Vec<_>) = m.owes.drain(..).partition(|o| o.at <= seen);
                for o in read {
                    if last_post > o.after {
                        answered.push(o.asker);
                    } else if o.at > m.handed {
                        // Read on the way and left unanswered: handed to it again, once.
                        m.seen = m.seen.min(o.at - 1);
                        m.called = true;
                        m.wake = m.wake.or(Some(Wake::News));
                        later.push(o);
                    }
                }
                m.owes = later;
            }
        }
        for asker in answered {
            if let Some(m) = self.member_mut(&asker).filter(|m| !m.answered_by.iter().any(|a| a == id)) {
                m.answered_by.push(id.to_string());
            }
        }
        // Several colleagues mentioned at once: their answers are read together (a failed one isn't waited for).
        let awaited: Vec<String> =
            self.members.iter().filter(|m| !m.benched).flat_map(|m| m.owes.iter().map(|o| o.asker.clone())).collect();
        if !self.held {
            for m in self.members.iter_mut().filter(|m| !m.answered_by.is_empty() && !awaited.contains(&m.id)) {
                m.wake = m.wake.or(Some(Wake::News));
            }
        }
        if let Some(m) = boss.filter(|_| !self.held).and_then(|b| self.member_mut(&b)) {
            m.wake = m.wake.or(Some(Wake::News));
        }
        if !self.shared && !self.members.iter().any(|m| m.answering) {
            self.shared = true;
            for m in self.members.iter_mut().filter(|m| m.asked && m.has_news()) {
                m.wake = m.wake.or(Some(Wake::News));
            }
        }
    }

    pub fn stop_all(&mut self) {
        self.held = true;
        self.shared = true;
        for m in &mut self.members {
            m.wake = None;
            m.called = false;
            m.answering = false;
            m.owes.clear();
            m.answered_by.clear();
        }
    }

    /// Continuous work: the first participant able to work starts another round. `false`: none is.
    pub fn new_round(&mut self) -> bool {
        for m in &mut self.members {
            m.turns = 0;
        }
        let Some(lead) = self.members.iter_mut().find(|m| !m.benched && !m.asleep()) else { return false };
        lead.wake = Some(Wake::Round);
        true
    }

    /// 24/7 work starts: whoever failed or was stopped is available again.
    pub fn unhold(&mut self) {
        self.held = false;
        for m in &mut self.members {
            m.benched = false;
        }
    }

    /// 24/7 work: this one, idle, looks for something to do.
    pub fn look_for_work(&mut self, id: &str) {
        if let Some(m) = self.member_mut(id).filter(|m| !m.running && !m.benched) {
            m.wake = m.wake.or(Some(Wake::Round));
        }
    }

    pub fn set_resting(&mut self, id: &str, resting: bool, spent: bool) {
        let busy = !self.held && self.running() > 0;
        if let Some(m) = self.member_mut(id) {
            if m.resting && !resting && busy && !m.running && !m.benched && m.has_news() {
                // Back while the others work: it catches up with them.
                m.wake = m.wake.or(Some(Wake::News));
            }
            (m.resting, m.spent) = (resting, resting && spent);
        }
    }

    /// Interrupted or failed because of its subscription: it goes on at the reset, or answers if asked by name.
    pub fn park(&mut self, id: &str) {
        self.resume(Some(id));
        if let Some(m) = self.member_mut(id) {
            m.called = false;
        }
    }

    /// Quotas no longer hold anyone back. What waited for a reset is dropped: nobody asked for it by name.
    pub fn forget_rests(&mut self) {
        for m in self.members.iter_mut().filter(|m| m.resting) {
            (m.resting, m.spent) = (false, false);
            m.wake = m.wake.filter(|_| m.called);
        }
    }

    /// Continuous work: nobody can start a round now, but someone is only resting.
    pub fn all_resting(&self) -> bool {
        !self.members.iter().any(|m| !m.benched && !m.asleep())
            && self.members.iter().any(|m| m.resting && m.aside.is_none())
    }

    /// Position to save for a participant: an interrupted turn is handed its messages again after a restart.
    pub fn saved_seen(m: &Member) -> i64 {
        if m.running { m.seen_before.unwrap_or(m.seen) } else { m.seen }
    }

    /// The user resumes the group, or only `id`.
    pub fn resume(&mut self, id: Option<&str>) {
        // Only that one: whatever waited since a stop stays put.
        if id.is_some() && self.held {
            for m in &mut self.members {
                m.wake = None;
            }
        }
        self.held = false;
        let everyone_idle = self.members.iter().all(|m| m.wake.is_none() && !m.benched && !m.has_news());
        for m in &mut self.members {
            if id.is_some_and(|id| id != m.id) {
                continue;
            }
            m.turns = 0;
            if id.is_some() || m.benched || everyone_idle {
                m.wake = Some(Wake::Resume);
                m.called = id.is_some();
            } else if m.has_news() {
                m.wake = m.wake.or(Some(Wake::News));
            }
            // Stopped before it said anything: its CLI may not have kept what it was handed.
            if m.benched
                && m.last_post <= m.handed
                && let Some(before) = m.seen_before.take()
            {
                m.seen = m.seen.min(before);
            }
            m.benched = false;
        }
    }

    /// What to do now. `task_owners`: participants with an unfinished task they weren't reminded of.
    pub fn next(&mut self, task_owners: &[String]) -> Step {
        if self.held {
            return if self.running() > 0 { Step::Working } else { Step::Settled };
        }
        for m in &mut self.members {
            if m.aside.is_some() && !m.called {
                // Nobody waits for it either.
                m.wake = None;
                m.answered_by.clear();
                if !m.running {
                    m.owes.clear();
                }
            }
            if m.benched || (m.wake == Some(Wake::News) && !m.has_news()) {
                m.wake = None;
                m.answered_by.clear();
            }
        }
        // A turn parked until a quota reset must not block reminders to other task owners.
        let available = |m: &Member| !m.resting || (m.called && !m.spent);
        if self.running() == 0 && !self.members.iter().any(|m| m.wake.is_some() && available(m)) {
            for m in self
                .members
                .iter_mut()
                .filter(|m| m.wake.is_none() && !m.benched && m.aside.is_none() && task_owners.contains(&m.id))
            {
                m.wake = Some(Wake::Task);
            }
        }
        let max = if self.endless { 0 } else { self.max_turns };
        let ready: Vec<_> = self
            .members
            .iter()
            .filter(|m| !m.running && available(m) && (max == 0 || m.turns < max))
            .filter_map(|m| m.wake.map(|w| (m.id.clone(), w)))
            .collect();
        if !ready.is_empty() {
            Step::Start(ready)
        } else if self.running() > 0 {
            Step::Working
        } else if self.members.iter().any(|m| m.wake.is_some()) {
            Step::Paused
        } else {
            Step::Settled
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn trio(max: u32) -> Schedule {
        let m = |id: &str| Member::new(id.into(), id.to_uppercase(), AgentKind::Codex);
        Schedule::new(vec![m("a"), m("b"), m("c")], max)
    }

    fn started(step: Step) -> Vec<String> {
        match step {
            Step::Start(list) => list.into_iter().map(|(id, _)| id).collect(),
            other => panic!("expected a start, got {other:?}"),
        }
    }

    /// Runs `next` and starts whoever it returns.
    fn go(s: &mut Schedule, latest: i64) -> Vec<String> {
        let ids = started(s.next(&[]));
        for id in &ids {
            s.started(id, latest);
        }
        ids
    }

    #[test]
    fn nobody_waits_for_a_removed_participant() {
        let mut s = trio(6);
        s.user_message(1, &[]);
        go(&mut s, 1);
        s.post(2, Some("a"), &[]);
        s.ended("a", TurnEnd::Answered);
        s.post(3, Some("b"), &[]);
        s.ended("b", TurnEnd::Answered);
        assert_eq!(s.next(&[]), Step::Working);
        s.remove("c");
        assert_eq!(go(&mut s, 3), ["a", "b"], "the first answers are shared without it");
        assert!(s.member("c").is_none());
    }

    #[test]
    fn everyone_answers_then_reads_the_others_once() {
        let mut s = trio(6);
        s.user_message(1, &[]);
        assert_eq!(go(&mut s, 1), ["a", "b", "c"]);
        s.post(2, Some("a"), &[]);
        s.ended("a", TurnEnd::Answered);
        assert_eq!(s.next(&[]), Step::Working, "the first answers are shared together");
        s.post(3, Some("b"), &[]);
        s.ended("b", TurnEnd::Answered);
        s.post(4, Some("c"), &[]);
        s.ended("c", TurnEnd::Answered);
        assert_eq!(go(&mut s, 4), ["a", "b", "c"]);
        // Nothing to add from anyone: the group is done.
        for id in ["a", "b", "c"] {
            s.ended(id, TurnEnd::Answered);
        }
        assert_eq!(s.next(&[]), Step::Settled);
    }

    #[test]
    fn a_message_read_during_the_turn_needs_no_other_one_unless_it_got_lost() {
        for lost in [false, true] {
            let mut s = trio(6);
            s.user_message(1, &["a".into()]);
            go(&mut s, 1);
            assert_eq!(s.delivery("a"), None, "its turn is about that message");
            s.user_message(2, &["a".into()]);
            assert_eq!(s.delivery("a"), Some(GroupDelivery::Waiting));
            s.caught_up("a", 2);
            assert_eq!(s.delivery("a"), Some(GroupDelivery::Live));
            if lost {
                s.missed("a", 2);
                assert_eq!(s.delivery("a"), Some(GroupDelivery::Waiting));
            }
            s.post(3, Some("a"), &[]);
            assert_eq!(s.delivery("a"), lost.then_some(GroupDelivery::Waiting));
            s.ended("a", TurnEnd::Answered);
            if lost {
                assert_eq!(go(&mut s, 3), ["a"]);
            } else {
                assert_eq!(s.next(&[]), Step::Settled);
            }
        }
    }

    #[test]
    fn a_plain_message_wakes_nobody_after_the_first_exchange_but_a_mention_does() {
        let mut s = trio(6);
        s.user_message(1, &["a".into()]);
        assert_eq!(go(&mut s, 1), ["a"], "only the mentioned one, and no exchange to share");
        s.post(2, Some("a"), &[]);
        s.ended("a", TurnEnd::Answered);
        assert_eq!(s.next(&[]), Step::Settled);

        s.user_message(3, &["a".into()]);
        go(&mut s, 3);
        s.post(4, Some("a"), &["b".into()]);
        assert_eq!(go(&mut s, 4), ["b"], "without waiting for a to finish");
        s.ended("a", TurnEnd::Answered);
        s.ended("b", TurnEnd::Answered);
        assert_eq!(s.next(&[]), Step::Settled);
    }

    #[test]
    fn asleep_it_answers_whoever_calls_it_then_sleeps_again() {
        let mut s = trio(6);
        s.set_resting("c", true, false);
        s.user_message(1, &s.audience(vec![]));
        assert_eq!(go(&mut s, 1), ["a", "b"]);
        s.post(2, Some("a"), &["c".into()]);
        assert_eq!(go(&mut s, 2), ["c"]);
        assert!(s.member("c").unwrap().on_call);
        s.post(3, Some("c"), &["b".into()]);
        s.ended("c", TurnEnd::Answered);
        // A task or an answer to its own question waits for the reset.
        s.assigned("c");
        s.post(4, Some("b"), &[]);
        assert_eq!(s.next(&[]), Step::Working);
        // Nothing left at all: a call waits too.
        s.set_resting("c", true, true);
        s.post(5, Some("a"), &["c".into()]);
        assert_eq!(s.next(&[]), Step::Working);
        s.set_resting("c", false, false);
        assert_eq!(go(&mut s, 5), ["c"]);
        assert!(!s.member("c").unwrap().on_call);
    }

    #[test]
    fn everyone_asleep_one_still_answers_the_user() {
        let mut s = trio(6);
        s.set_aside("a", Some(0));
        s.set_resting("a", true, true);
        s.set_aside("b", Some(0));
        s.set_resting("c", true, false);
        assert!(s.all_resting() && !s.new_round());
        let one = s.audience(vec![]);
        assert_eq!(one, ["b"]);
        s.user_message(1, &one);
        assert_eq!(go(&mut s, 1), ["b"]);
        s.ended("b", TurnEnd::Answered);
        assert_eq!(s.next(&[]), Step::Settled);
    }

    #[test]
    fn interrupted_by_its_quota_it_goes_on_at_the_reset() {
        let mut s = trio(6);
        s.user_message(1, &["a".into()]);
        go(&mut s, 1);
        s.ended("a", TurnEnd::Stopped);
        s.set_resting("a", true, false);
        s.park("a");
        assert_eq!(s.next(&[]), Step::Paused);
        s.set_resting("a", false, false);
        assert_eq!(go(&mut s, 1), ["a"]);
    }

    #[test]
    fn set_aside_it_only_works_when_called() {
        let mut s = trio(6);
        s.set_aside("c", Some(0));
        let everyone = s.audience(vec![]);
        assert_eq!(everyone, ["a", "b"]);
        s.user_message(1, &everyone);
        assert_eq!(go(&mut s, 1), ["a", "b"]);
        // Neither the messages of the others nor a task wake it.
        s.post(2, Some("a"), &["b".into()]);
        s.assigned("c");
        assert_eq!(s.next(&["c".into()]), Step::Working);
        s.ended("a", TurnEnd::Answered);
        s.post(3, Some("b"), &[]);
        s.ended("b", TurnEnd::Answered);
        assert!(!go(&mut s, 3).contains(&"c".to_string()));
        s.ended("a", TurnEnd::Answered);
        s.ended("b", TurnEnd::Answered);
        // By name: one turn, and it is aside again.
        s.user_message(4, &s.audience(vec!["c".into()]));
        assert!(go(&mut s, 4).contains(&"c".to_string()));
        s.post(5, Some("c"), &[]);
        s.ended("c", TurnEnd::Answered);
        s.user_message(6, &s.audience(vec![]));
        assert!(!go(&mut s, 6).contains(&"c".to_string()));
        s.post(7, Some("a"), &[]);
        // Taken back while the others work: it catches up.
        s.set_aside("c", None);
        assert_eq!(go(&mut s, 6), ["c"]);
        assert!(s.audience(vec![]).is_empty());
    }

    #[test]
    fn a_busy_agent_reads_the_new_message_at_the_end_of_its_turn() {
        let mut s = trio(6);
        s.user_message(1, &[]);
        go(&mut s, 1);
        s.user_message(2, &[]);
        assert_eq!(s.next(&[]), Step::Working);
        s.ended("a", TurnEnd::Answered);
        assert_eq!(go(&mut s, 2), ["a"], "its previous turn did not answer the new message");
        s.ended("b", TurnEnd::Answered);
        s.ended("c", TurnEnd::Answered);
        assert_eq!(go(&mut s, 2), ["b", "c"]);
    }

    #[test]
    fn the_turn_limit_pauses_and_resume_goes_on() {
        let mut s = trio(1);
        s.user_message(1, &[]);
        go(&mut s, 1);
        for (seq, id) in [(2, "a"), (3, "b"), (4, "c")] {
            s.post(seq, Some(id), &[]);
            s.ended(id, TurnEnd::Answered);
        }
        assert_eq!(s.next(&[]), Step::Paused);
        s.resume(None);
        assert_eq!(go(&mut s, 4), ["a", "b", "c"]);
    }

    #[test]
    fn a_failed_agent_is_left_alone_and_the_others_go_on() {
        let mut s = trio(6);
        s.user_message(1, &[]);
        go(&mut s, 1);
        s.ended("a", TurnEnd::Failed);
        s.post(2, Some("b"), &["a".into()]);
        s.ended("b", TurnEnd::Answered);
        s.post(3, Some("c"), &[]);
        s.ended("c", TurnEnd::Answered);
        assert_eq!(go(&mut s, 3), ["b", "c"]);
        s.ended("b", TurnEnd::Answered);
        s.ended("c", TurnEnd::Answered);
        assert_eq!(s.next(&["a".into()]), Step::Settled, "its tasks do not wake it either");
        s.resume(Some("a"));
        assert_eq!(s.next(&[]), Step::Start(vec![("a".into(), Wake::Resume)]));
    }

    #[test]
    fn stop_holds_everyone_until_the_user_speaks() {
        let mut s = trio(6);
        s.user_message(1, &[]);
        go(&mut s, 1);
        s.stop_all();
        s.post(2, Some("a"), &["b".into()]);
        assert_eq!(s.next(&[]), Step::Working);
        for id in ["a", "b", "c"] {
            s.ended(id, TurnEnd::Stopped);
        }
        assert_eq!(s.next(&["a".into()]), Step::Settled);
        s.user_message(3, &[]);
        assert_eq!(started(s.next(&[])).len(), 3);
    }

    #[test]
    fn a_parked_turn_does_not_block_an_available_task_owner() {
        let mut s = trio(6);
        s.user_message(1, &["a".into()]);
        go(&mut s, 1);
        s.ended("a", TurnEnd::Stopped);
        s.set_resting("a", true, false);
        s.park("a");
        assert_eq!(s.next(&["b".into()]), Step::Start(vec![("b".into(), Wake::Task)]));
        s.started("b", 1);
        s.ended("b", TurnEnd::Answered);
        s.set_resting("a", false, false);
        assert_eq!(started(s.next(&[])), ["a"]);
    }

    #[test]
    fn unfinished_tasks_wake_their_owner_when_the_group_is_quiet() {
        let mut s = trio(6);
        s.user_message(1, &["a".into()]);
        go(&mut s, 1);
        assert_eq!(s.next(&["b".into()]), Step::Working);
        s.ended("a", TurnEnd::Answered);
        assert_eq!(s.next(&["b".into()]), Step::Start(vec![("b".into(), Wake::Task)]));
        s.assigned("c");
        assert_eq!(started(s.next(&[])), ["b", "c"]);
    }

    #[test]
    fn resume_after_a_restart_wakes_interrupted_agents_or_everyone() {
        let mut s = trio(6);
        s.members[1].wake = Some(Wake::Resume);
        assert_eq!(s.next(&[]), Step::Settled, "nothing starts by itself after a restart");
        s.resume(None);
        assert_eq!(started(s.next(&[])), ["b"]);
        let mut s = trio(6);
        s.resume(None);
        assert_eq!(started(s.next(&[])).len(), 3);
    }

    #[test]
    fn who_hands_out_the_work_reads_the_result() {
        let mut s = trio(6);
        s.user_message(1, &["a".into()]);
        s.started("a", 1);
        s.assigned("b");
        s.ended("a", TurnEnd::Answered);
        assert_eq!(started(s.next(&[])), ["b"]);
        s.started("b", 1);
        s.reports("b", "a".into());
        s.post(2, Some("b"), &[]);
        assert_eq!(s.next(&[]), Step::Working);
        s.ended("b", TurnEnd::Answered);
        assert_eq!(started(s.next(&[])), ["a"]);
    }

    #[test]
    fn who_mentions_a_colleague_reads_its_answer() {
        let mut s = trio(0);
        s.user_message(1, &["a".into()]);
        go(&mut s, 1);
        s.post(2, Some("a"), &["b".into()]);
        s.ended("a", TurnEnd::Answered);
        assert_eq!(go(&mut s, 2), ["b"]);
        s.post(3, Some("b"), &[]);
        assert_eq!(s.next(&[]), Step::Working, "not before the end of its turn");
        s.ended("b", TurnEnd::Answered);
        assert_eq!(s.member("a").unwrap().answered_by, ["b"]);
        assert_eq!(go(&mut s, 3), ["a"]);
        // The conclusion mentions nobody: over.
        s.post(4, Some("a"), &[]);
        s.ended("a", TurnEnd::Answered);
        assert_eq!(s.next(&[]), Step::Settled);
    }

    #[test]
    fn answers_of_several_colleagues_are_read_together() {
        for last in [TurnEnd::Answered, TurnEnd::Failed] {
            let mut s = trio(0);
            s.user_message(1, &["a".into()]);
            go(&mut s, 1);
            s.post(2, Some("a"), &["b".into(), "c".into()]);
            s.ended("a", TurnEnd::Answered);
            assert_eq!(go(&mut s, 2), ["b", "c"]);
            s.post(3, Some("b"), &[]);
            s.ended("b", TurnEnd::Answered);
            assert_eq!(s.next(&[]), Step::Working);
            s.ended("c", last);
            assert_eq!(go(&mut s, 3), ["a"], "even if the last one passes or fails");
        }
    }

    #[test]
    fn a_message_for_one_agent_does_not_cancel_what_another_was_asked() {
        let mut s = trio(0);
        s.user_message(1, &[]);
        go(&mut s, 1);
        s.user_message(2, &["b".into()]);
        s.user_message(3, &["c".into()]);
        for id in ["a", "b", "c"] {
            s.ended(id, TurnEnd::Answered);
        }
        assert_eq!(go(&mut s, 3), ["b", "c"]);
        // The same for a colleague's mention.
        s.post(4, Some("b"), &["c".into()]);
        s.user_message(5, &["a".into()]);
        assert_eq!(go(&mut s, 5), ["a"]);
        s.ended("c", TurnEnd::Answered);
        assert_eq!(go(&mut s, 5), ["c"]);
    }

    #[test]
    fn a_message_written_right_after_a_stop_is_answered() {
        for end in [TurnEnd::Stopped, TurnEnd::Failed] {
            let mut s = trio(0);
            s.user_message(1, &[]);
            go(&mut s, 1);
            s.stop_all();
            s.user_message(2, &[]);
            assert_eq!(s.next(&[]), Step::Working, "still stopping");
            for id in ["a", "b", "c"] {
                s.ended(id, end);
            }
            assert_eq!(go(&mut s, 2), ["a", "b", "c"]);
        }
    }

    #[test]
    fn a_turn_that_failed_at_once_does_not_hold_the_others() {
        let mut s = trio(0);
        s.user_message(1, &[]);
        go(&mut s, 1);
        s.unread("a");
        s.ended("a", TurnEnd::Failed);
        assert!(s.member("a").unwrap().benched);
        for (seq, id) in [(2, "b"), (3, "c")] {
            s.post(seq, Some(id), &[]);
            s.ended(id, TurnEnd::Answered);
        }
        assert_eq!(go(&mut s, 3), ["b", "c"]);
    }

    #[test]
    fn a_message_for_one_agent_lets_the_others_finish_their_answer() {
        let mut s = trio(0);
        s.user_message(1, &["a".into()]);
        go(&mut s, 1);
        s.user_message(2, &["b".into()]);
        go(&mut s, 2);
        s.ended("a", TurnEnd::Answered);
        s.ended("b", TurnEnd::Answered);
        assert!(s.members.iter().all(|m| !m.answering));
    }

    /// `a` gave work to `b`, already at work on the same user message.
    fn mentioned_while_working() -> Schedule {
        let mut s = trio(0);
        s.user_message(1, &["a".into(), "b".into()]);
        go(&mut s, 1);
        s.assigned("b");
        s.post(2, Some("a"), &["b".into()]);
        s
    }

    #[test]
    fn a_mention_read_and_answered_during_the_turn_does_not_wake_again() {
        let mut s = mentioned_while_working();
        s.caught_up("b", 2);
        s.tasks_left(&[]);
        s.post(3, Some("b"), &[]);
        s.ended("b", TurnEnd::Answered);
        assert_eq!(s.next(&[]), Step::Working);
        s.ended("a", TurnEnd::Answered);
        assert_eq!(go(&mut s, 3), ["a"], "who asked reads the answer, b has nothing left to do");
        s.ended("a", TurnEnd::Answered);
        assert_eq!(s.next(&[]), Step::Settled);
    }

    #[test]
    fn a_mention_read_but_left_unanswered_is_handed_again_once() {
        let mut s = mentioned_while_working();
        // Written before reading the mention: not an answer to it.
        s.post(3, Some("b"), &[]);
        s.caught_up("b", 3);
        s.tasks_left(&[]);
        s.ended("b", TurnEnd::Answered);
        assert_eq!(s.member("b").unwrap().seen, 1);
        assert_eq!(go(&mut s, 3), ["b"]);
        s.ended("b", TurnEnd::Answered);
        s.ended("a", TurnEnd::Answered);
        assert_eq!(go(&mut s, 3), ["a"]);
        s.ended("a", TurnEnd::Answered);
        assert_eq!(s.next(&[]), Step::Settled);
    }

    #[test]
    fn a_mention_not_read_yet_still_wakes_after_the_task_is_done() {
        let mut s = mentioned_while_working();
        s.tasks_left(&[]);
        s.post(3, Some("b"), &[]);
        s.ended("b", TurnEnd::Answered);
        assert_eq!(go(&mut s, 3), ["b"]);
    }

    #[test]
    fn without_a_limit_nobody_waits_for_the_user() {
        let mut s = trio(0);
        s.user_message(1, &["a".into()]);
        for seq in 2..60 {
            assert_eq!(started(s.next(&[])), ["a"]);
            s.started("a", seq);
            s.ended("a", TurnEnd::Answered);
            s.post(seq + 1, Some("b"), &["a".into()]);
        }
    }
}
