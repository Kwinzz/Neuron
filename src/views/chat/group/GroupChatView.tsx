import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { cn } from "cn";
import type { ChatItem } from "@/bindings/ChatItem";
import type { GroupMember } from "@/bindings/GroupMember";
import { AgentAccessNotice } from "@/components/chat/AgentAccessNotice";
import { MentionContext } from "@/components/markdown/mentions";
import { useScrollRoot } from "@/components/shell/ScrollRoot";
import { ChatLogo } from "@/components/ui/ChatLogo";
import { t } from "@/i18n";
import { deviceOfThread } from "@/lib/deviceRouting";
import { GROUP_AGENTS, type MentionTarget } from "@/lib/group";
import { IS_PHONE_APP } from "@/lib/platform";
import { statusMeta } from "@/lib/status";
import { useChat } from "@/stores/chat";
import { useLive } from "@/stores/live";
import { Composer } from "../Composer";
import { HistoryError } from "../HistoryError";
import { PlanFollowUp } from "../PlanFollowUp";
import { ThreadHeader } from "../ThreadHeader";
import { Timeline } from "../Timeline";
import { TimelineSkeleton } from "../TimelineSkeleton";
import { useStickToBottom } from "../useStickToBottom";
import { useStopOnEscape } from "../useStopOnEscape";
import { GroupMembersBar } from "./GroupMembersBar";
import { MemberLiveCard } from "./MemberLiveCard";
import { foldGroupWork } from "./groupPosts";
import { computeGroupMessageDelivery } from "./messageDelivery";
import "../chat.css";

const EMPTY_ITEMS: ChatItem[] = [];
const EMPTY_MEMBERS: GroupMember[] = [];
/** Hold a finished live card briefly if its `group_post` hasn't landed yet, so the slot swaps without collapsing. */
const HANDOFF_MS = 300;

interface SettlingEntry {
  member: GroupMember;
  seenItemId: string | null;
}

/** `agent handle` lines, as compared between renders (a new array would parse every message again). */
function mentionTargets(names: string): MentionTarget[] {
  return names.split("\n").flatMap((line) => {
    const [agent, handle] = line.split(" ");
    const kind = GROUP_AGENTS.find((a) => a === agent);
    return kind && handle ? [{ agent: kind, handle }] : [];
  });
}

/** A conversation between the user and several agents: one thread, the work of each one folded. */
export function GroupChatView({ threadId, onBack }: { threadId: string; onBack?: () => void }) {
  const thread = useChat((s) => s.threads[threadId]);
  const status = useLive((s) => s.threads[threadId]?.status ?? "idle");
  const agent = useLive((s) => s.threads[threadId]?.agent ?? "claude_code");
  const group = useLive((s) => s.threads[threadId]?.group ?? null);
  const projectId = useLive((s) => s.threads[threadId]?.projectId ?? null);
  const planMode = useLive((s) => s.threads[threadId]?.permissionMode === "plan");
  const known = useLive((s) => s.threads[threadId] !== undefined);
  const active = statusMeta(status).active;
  const members = group?.members ?? EMPTY_MEMBERS;
  const leadThreadId = members[0]?.threadId ?? null;
  const working = useMemo(() => members.filter((m) => statusMeta(m.status).active), [members]);

  const scrollRoot = useScrollRoot();
  const [contentEl, setContentEl] = useState<HTMLDivElement | null>(null);
  const { showPill, scrollToBottom, release } = useStickToBottom(scrollRoot, contentEl);
  const confirmStop = useStopOnEscape(threadId, active);

  useEffect(() => {
    void useChat.getState().load(threadId);
  }, [threadId]);

  const loaded = thread?.loaded ?? false;
  const items = thread?.items ?? EMPTY_ITEMS;
  const visibleItems = useMemo(() => foldGroupWork(items), [items]);

  // Latest published post/notice per participant so we can detect the exact render a live turn lands in the timeline.
  const latestItemByMember = useMemo(() => {
    const map = new Map<string, { id: string; text: string | null }>();
    for (let i = items.length - 1; i >= 0; i--) {
      const it = items[i]!;
      if (it.kind === "group_post") {
        if (!map.has(it.author.threadId)) map.set(it.author.threadId, { id: it.id, text: it.text.trim() });
      } else if (it.kind === "group_notice" && it.author) {
        if (!map.has(it.author.threadId)) map.set(it.author.threadId, { id: it.id, text: null });
      }
    }
    return map;
  }, [items]);

  // Smooth live -> published handoff: if a member leaves `active` a tick before its `group_post` arrives, keep its
  // card in place (faded) until the post arrives (or HANDOFF_MS elapses on a `pass`), preventing a collapse/jump.
  const [settling, setSettling] = useState<Record<string, SettlingEntry>>({});
  const prevActiveRef = useRef<Map<string, { member: GroupMember; seenItemId: string | null }>>(new Map());
  const timersRef = useRef<Map<string, number>>(new Map());

  useEffect(() => {
    prevActiveRef.current.clear();
    for (const timer of timersRef.current.values()) window.clearTimeout(timer);
    timersRef.current.clear();
    setSettling({});
  }, [threadId]);

  useEffect(() => {
    const currentActive = new Map<string, GroupMember>();
    for (const m of working) currentActive.set(m.threadId, m);

    const toAdd: Array<[string, SettlingEntry]> = [];
    const toRemove: string[] = [];

    for (const [id, prev] of prevActiveRef.current) {
      if (currentActive.has(id)) continue;
      const latestId = latestItemByMember.get(id)?.id ?? null;
      if (latestId === prev.seenItemId) {
        toAdd.push([id, { member: prev.member, seenItemId: prev.seenItemId }]);
      }
    }

    for (const id of currentActive.keys()) {
      toRemove.push(id);
    }

    if (toAdd.length > 0 || toRemove.length > 0) {
      setSettling((prev) => {
        let changed = false;
        const next = { ...prev };
        for (const id of toRemove) {
          if (id in next) {
            delete next[id];
            changed = true;
            const timer = timersRef.current.get(id);
            if (timer !== undefined) {
              window.clearTimeout(timer);
              timersRef.current.delete(id);
            }
          }
        }
        for (const [id, entry] of toAdd) {
          next[id] = entry;
          changed = true;
          const oldTimer = timersRef.current.get(id);
          if (oldTimer !== undefined) window.clearTimeout(oldTimer);
          timersRef.current.set(
            id,
            window.setTimeout(() => {
              timersRef.current.delete(id);
              setSettling((curr) => {
                if (!(id in curr)) return curr;
                const copy = { ...curr };
                delete copy[id];
                return copy;
              });
            }, HANDOFF_MS),
          );
        }
        return changed ? next : prev;
      });
    }

    const nextPrev = new Map<string, { member: GroupMember; seenItemId: string | null }>();
    for (const m of working) {
      const existing = prevActiveRef.current.get(m.threadId);
      nextPrev.set(m.threadId, {
        member: m,
        seenItemId: existing ? existing.seenItemId : (latestItemByMember.get(m.threadId)?.id ?? null),
      });
    }
    prevActiveRef.current = nextPrev;
  }, [working, latestItemByMember]);

  useEffect(() => {
    return () => {
      for (const timer of timersRef.current.values()) window.clearTimeout(timer);
      timersRef.current.clear();
    };
  }, []);

  // Derive visible live cards synchronously: if a settling member's post already arrived in `items` on this render,
  // drop its settling card immediately so the swap happens in the exact same frame.
  const visibleSettling = useMemo(
    () =>
      Object.entries(settling)
        .filter(
          ([id, entry]) =>
            !working.some((m) => m.threadId === id) && (latestItemByMember.get(id)?.id ?? null) === entry.seenItemId,
        )
        .map(([, entry]) => entry.member),
    [settling, working, latestItemByMember],
  );

  // Names used so far included: a participant is renamed when its model changes.
  const names = useMemo(
    () =>
      [
        ...new Set([
          ...members.map((m) => `${m.agent} ${m.handle}`),
          ...items.flatMap((i) => (i.kind === "group_post" ? [`${i.author.agent} ${i.author.handle}`] : [])),
        ]),
      ].join("\n"),
    [members, items],
  );
  const targets = useMemo(() => mentionTargets(names), [names]);
  const delivery = useMemo(() => computeGroupMessageDelivery(items, members), [items, members]);

  // Avoid popping up "Run the plan" when the user merely toggles Plan mode or sends `/plan` after a non-plan turn.
  // Adjusted synchronously during render (not in an effect) so `PlanFollowUp` never flashes for a frame on transition.
  const lastItem = visibleItems.at(-1);
  const lastPostId = lastItem?.kind === "group_post" ? lastItem.id : null;
  // A mode that merely arrives with the thread's details (`known`) is not a switch: its plan can still be run.
  const [planGuard, setPlanGuard] = useState<{
    threadId: string;
    known: boolean;
    planMode: boolean;
    suppressedPostId: string | null;
  }>(() => ({ threadId, known, planMode, suppressedPostId: null }));
  let suppressedPlanPostId = planGuard.suppressedPostId;
  if (planGuard.threadId !== threadId || planGuard.known !== known) {
    suppressedPlanPostId = null;
    setPlanGuard({ threadId, known, planMode, suppressedPostId: null });
  } else if (planGuard.planMode !== planMode) {
    suppressedPlanPostId = planMode ? lastPostId : null;
    setPlanGuard({ threadId, known, planMode, suppressedPostId: suppressedPlanPostId });
  }
  useEffect(() => {
    if (loaded) scrollToBottom(false);
  }, [threadId, loaded, scrollToBottom]);
  const toBottom = useCallback(() => scrollToBottom(true), [scrollToBottom]);
  const bar = useMemo(() => <GroupMembersBar threadId={threadId} />, [threadId]);
  const isLocal = !IS_PHONE_APP && deviceOfThread(threadId) === null;
  const liveCardsCount = working.length + visibleSettling.length;

  return (
    <div className="flex min-h-full min-w-0 flex-col gap-4 px-4 md:px-6">
      <ThreadHeader threadId={threadId} onBack={onBack} />
      <MentionContext value={targets}>
        <div
          ref={setContentEl}
          className={cn(
            "relative mx-auto flex w-full min-w-0 max-w-3xl flex-col gap-5",
            loaded && (visibleItems.length > 0 || liveCardsCount > 0) ? "mb-auto" : "flex-1",
          )}
        >
          {!loaded && thread?.error ? (
            <HistoryError threadId={threadId} error={thread.error} />
          ) : !loaded ? (
            <TimelineSkeleton />
          ) : visibleItems.length === 0 && liveCardsCount === 0 ? (
            <div className="my-auto flex flex-col items-center justify-center py-12 text-center">
              <ChatLogo agent={agent} group={group} size={32} className="gap-2" />
              <h2 className="mt-3 text-base font-semibold text-foreground">{t("chat.emptyTitle")}</h2>
              <p className="mt-1 text-sm text-muted-foreground">{t("chat.groupEmptyHint")}</p>
            </div>
          ) : (
            <Timeline
              items={visibleItems}
              threadId={threadId}
              agent={agent}
              active={active}
              groupDelivery={delivery}
              onJump={release}
            />
          )}
          {loaded && liveCardsCount > 0 && (
            <div className="flex min-w-0 flex-col gap-4">
              {working.map((m) => (
                <MemberLiveCard
                  key={m.threadId}
                  member={m}
                  isLead={m.threadId === leadThreadId}
                  lastPublishedText={latestItemByMember.get(m.threadId)?.text ?? null}
                />
              ))}
              {visibleSettling.map((m) => (
                <MemberLiveCard key={m.threadId} member={m} isLead={m.threadId === leadThreadId} settling />
              ))}
            </div>
          )}
          {loaded && planMode && status === "done" && lastPostId !== null && lastPostId !== suppressedPlanPostId && (
            <PlanFollowUp threadId={threadId} />
          )}
        </div>
      </MentionContext>

      {isLocal && [...new Set(members.map((m) => m.agent))].map((a) => <AgentAccessNotice key={a} agent={a} />)}

      <Composer
        threadId={threadId}
        projectId={projectId}
        active={active}
        onSent={toBottom}
        showPill={showPill}
        onPillClick={toBottom}
        placeholder={t("chat.groupPlaceholder")}
        above={bar}
        stopConfirm={confirmStop}
      />
    </div>
  );
}
