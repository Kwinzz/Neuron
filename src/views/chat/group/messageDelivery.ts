/**
 * Pure delivery-status classifier for the latest user message in a group chat (tested with `node --test`).
 *
 * Uses the backend's authoritative `GroupMember.delivery` field (`src-tauri/src/group/schedule.rs`):
 * - `undefined`: nothing to display (first message of a group, member already replied, or member was idle).
 * - `"live"`: participant received the user's follow-up message live between two steps.
 * - `"waiting"` + `status === "awaiting_approval"`: message waits for the user's pending approval/question.
 * - `"waiting"` otherwise: participant waits until the end of its current turn to read the message.
 */
import type { ChatItem } from "../../../bindings/ChatItem.ts";
import type { GroupMember } from "../../../bindings/GroupMember.ts";

export interface GroupMessageDelivery {
  /** Timeline id of the latest user message this status belongs to. */
  userItemId: string;
  /** Handles of participants that received the message live (between two steps). */
  delivered: string[];
  /** Handles of participants paused on an approval/question (message waits for user decision). */
  waitingApproval: string[];
  /** Handles of participants waiting for the end of their current turn to read the message. */
  queued: string[];
}

export function computeGroupMessageDelivery(
  items: readonly ChatItem[],
  members: readonly GroupMember[],
): GroupMessageDelivery | null {
  if (members.length === 0 || items.length === 0) return null;

  const delivered: string[] = [];
  const waitingApproval: string[] = [];
  const queued: string[] = [];

  for (const m of members) {
    if (m.delivery === "live") {
      delivered.push(m.handle);
    } else if (m.delivery === "waiting") {
      if (m.status === "awaiting_approval") {
        waitingApproval.push(m.handle);
      } else {
        queued.push(m.handle);
      }
    }
  }

  if (delivered.length === 0 && waitingApproval.length === 0 && queued.length === 0) return null;

  for (let i = items.length - 1; i >= 0; i--) {
    const it = items[i];
    if (it?.kind === "user" && !it.text.trimStart().startsWith("/")) {
      return { userItemId: it.id, delivered, waitingApproval, queued };
    }
  }
  return null;
}
