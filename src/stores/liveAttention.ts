import type { GroupState } from "../bindings/GroupState.ts";
import type { ThreadStatus } from "../bindings/ThreadStatus.ts";

/** Why a background thread wants attention. */
export type Attention = "done" | "approval" | "error";

export function attentionFor(status: ThreadStatus): Attention | null {
  if (status === "done") return "done";
  if (status === "awaiting_approval") return "approval";
  if (status === "error") return "error";
  return null;
}

export function isActiveStatus(status: ThreadStatus): boolean {
  return (
    status === "starting" ||
    status === "thinking" ||
    status === "reading" ||
    status === "editing" ||
    status === "running" ||
    status === "awaiting_approval"
  );
}

export function clearThreadAttention(
  attention: Record<string, Attention>,
  threadId: string,
): Record<string, Attention> {
  if (!(threadId in attention)) return attention;
  const next = { ...attention };
  delete next[threadId];
  return next;
}

export function reconcileAttentionOnStatus(
  attention: Record<string, Attention>,
  threadId: string,
  status: ThreadStatus,
  focusedThreadId: string | null,
): Record<string, Attention> {
  const why = attentionFor(status);
  if (why && threadId !== focusedThreadId) {
    if (attention[threadId] === why) return attention;
    return { ...attention, [threadId]: why };
  }
  return clearThreadAttention(attention, threadId);
}

export function reconcileAttentionOnHydrate(
  attention: Record<string, Attention>,
  threadId: string,
  prevStatus: ThreadStatus | undefined,
  nextStatus: ThreadStatus,
  focusedThreadId: string | null,
): Record<string, Attention> {
  const nextWhy = attentionFor(nextStatus);
  if (threadId in attention) {
    if (threadId === focusedThreadId || nextWhy === null) {
      return clearThreadAttention(attention, threadId);
    }
    if (attention[threadId] !== nextWhy) {
      return { ...attention, [threadId]: nextWhy };
    }
    return attention;
  }
  if (
    prevStatus !== undefined &&
    isActiveStatus(prevStatus) &&
    nextStatus !== prevStatus &&
    nextWhy !== null &&
    threadId !== focusedThreadId
  ) {
    return { ...attention, [threadId]: nextWhy };
  }
  return attention;
}

/**
 * True when a DB snapshot (`summary`) is newer than the last live event we saw for this thread — meaning
 * at least one status change or turn completed while events were missed (sleep, disconnect, lag).
 */
export function didSummaryAdvance(
  prev: { status: ThreadStatus; tokens: number; lastEventAt: number } | undefined,
  summary: { status: ThreadStatus; tokens: number; updatedAt: number },
): boolean {
  if (!prev) return false;
  if (summary.updatedAt > prev.lastEventAt) return true;
  if (summary.updatedAt < prev.lastEventAt) return false;
  return summary.status !== prev.status || summary.tokens !== prev.tokens;
}

/**
 * DB snapshots (`list_threads` / `get_thread`) never carry the live-only `GroupMember.delivery` flag
 * (only `GroupStateChanged` events populate it). Preserve it across a same-phase refresh while each
 * member stays active on the same turn so periodic nav reloads don't erase the indicator mid-turn.
 */
export function preserveGroupDelivery(
  next: GroupState | null,
  previous: GroupState | null | undefined,
): GroupState | null {
  if (!next || !previous) return next;
  if (next.members.some((m) => m.delivery !== undefined)) return next;
  if (!previous.members.some((m) => m.delivery !== undefined)) return next;
  let changed = false;
  const members = next.members.map((m) => {
    const prev = previous.members.find((p) => p.threadId === m.threadId);
    if (prev?.delivery !== undefined && isActiveStatus(m.status) && prev.turns === m.turns) {
      changed = true;
      return { ...m, delivery: prev.delivery };
    }
    return m;
  });
  return changed ? { ...next, members } : next;
}
