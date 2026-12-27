/**
 * Pure helpers for 24/7 nonstop mode (kept free of React/Tauri imports so `node --test` can test them directly).
 */
import type { ThreadStatus } from "../../../bindings/ThreadStatus.ts";

/** Offered quota limit percentages (default: 95%). */
export const QUOTA_LIMIT_CHOICES = [80, 90, 95, 100] as const;
export const DEFAULT_QUOTA_LIMIT_PCT = 95;

export interface NonstopLike {
  paused: boolean;
  since: number;
  goal: string;
  quotaLimit: number;
}

export interface MemberRestLike {
  reason: "quota" | "error" | "idle" | string;
  until: number | null;
}

export interface NonstopMemberLike {
  status: ThreadStatus;
  rest?: MemberRestLike | null;
}

export function isResting(rest: MemberRestLike, now: number): boolean {
  return rest.until === null || rest.until > now || (rest.reason === "user" && rest.until === 0);
}

/** True while an AI has an active manual rest (`reason === "user"`), even during a one-turn `@` wake-up. */
export function isManuallyResting(rest: MemberRestLike | null | undefined, now: number): boolean {
  return rest != null && rest.reason === "user" && isResting(rest, now);
}

/** True when the chip / dock should show a resting badge (moon / clock) instead of the live working status. */
export function isVisiblyResting(rest: MemberRestLike | null | undefined, status: ThreadStatus, now: number): boolean {
  return rest != null && !ACTIVE.has(status) && isResting(rest, now);
}

/** Avoid offering a redundant "Rest until reset" button when already resting on quota until the same reset. */
export function isSameQuotaReset(rest: MemberRestLike | null | undefined, reset: number, now: number): boolean {
  if (!rest || rest.reason !== "quota" || rest.until == null || !isResting(rest, now)) return false;
  return Math.abs(rest.until - reset) < 120_000;
}

const DAY = 86_400_000;

/** A time alone means within a day; a later reset also says which day. */
export function resetFormat(at: number, now: number): Intl.DateTimeFormatOptions {
  const time: Intl.DateTimeFormatOptions = { hour: "2-digit", minute: "2-digit" };
  if (at - now < DAY) return time;
  return at - now < 6 * DAY ? { ...time, weekday: "short" } : { ...time, day: "numeric", month: "short" };
}

/** Skip expired or unknown resets. On equal usage, prefer the sooner reset. */
export function memberReset(
  windows: readonly { utilization: number; resetsAt: number | null }[],
  now: number,
): number | null {
  let reset: number | null = null;
  let highest = -1;
  for (const { utilization, resetsAt } of windows) {
    if (resetsAt === null || resetsAt <= now) continue;
    if (utilization > highest || (utilization === highest && reset !== null && resetsAt < reset)) {
      highest = utilization;
      reset = resetsAt;
    }
  }
  return reset;
}

const ACTIVE: ReadonlySet<ThreadStatus> = new Set([
  "starting",
  "thinking",
  "reading",
  "editing",
  "running",
  "awaiting_approval",
]);

/** Normalize a quota limit expressed either as a ratio (`0.95`) or a percentage (`95`) into a `0..1` ratio. */
export function normalizeQuotaRatio(limit: number | null | undefined): number | null {
  if (limit == null || !Number.isFinite(limit) || limit <= 0) return null;
  return limit > 1 ? Math.min(1, limit / 100) : Math.min(1, limit);
}

/** Normalize a quota limit into an integer percentage (`80`, `90`, `95`, `100`). */
export function normalizeQuotaPct(limit: number | null | undefined): number {
  const ratio = normalizeQuotaRatio(limit);
  return ratio === null ? DEFAULT_QUOTA_LIMIT_PCT : Math.round(ratio * 100);
}

/** Modes that pause for user confirmation (commands or edits) and would stall unattended 24/7 work. */
export function needsNonstopPermissionWarning(permissionMode: string | null | undefined): boolean {
  return permissionMode === "manual" || permissionMode === "acceptEdits" || permissionMode === "plan";
}

export type NonstopBannerStatus =
  | { kind: "paused" }
  | { kind: "waiting_quota"; until: number | null }
  | { kind: "working"; activeCount: number; restingCount: number };

/** Summarize the overall state of a 24/7 session for the top control banner. */
export function computeNonstopBannerStatus(
  nonstop: NonstopLike,
  members: readonly NonstopMemberLike[],
  now: number,
): NonstopBannerStatus {
  if (nonstop.paused) return { kind: "paused" };

  let activeCount = 0;
  let restingCount = 0;
  let quotaRestingCount = 0;
  let earliestQuotaUntil: number | null = null;

  for (const m of members) {
    if (ACTIVE.has(m.status)) {
      activeCount++;
    }
    const rest = m.rest ?? null;
    if (rest && isResting(rest, now)) {
      restingCount++;
      if (rest.reason === "quota") {
        quotaRestingCount++;
        if (rest.until !== null && (earliestQuotaUntil === null || rest.until < earliestQuotaUntil)) {
          earliestQuotaUntil = rest.until;
        }
      }
    }
  }

  if (activeCount === 0 && members.length > 0 && quotaRestingCount === members.length) {
    return { kind: "waiting_quota", until: earliestQuotaUntil };
  }

  return { kind: "working", activeCount, restingCount };
}
