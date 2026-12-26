import assert from "node:assert/strict";
import test from "node:test";
import type { ChatItem } from "../../../bindings/ChatItem.ts";
import type { GroupDelivery } from "../../../bindings/GroupDelivery.ts";
import type { GroupMember } from "../../../bindings/GroupMember.ts";
import { computeGroupMessageDelivery } from "./messageDelivery.ts";

function member(
  threadId: string,
  handle: string,
  agent: GroupMember["agent"],
  status: GroupMember["status"],
  delivery?: GroupDelivery,
): GroupMember {
  return { threadId, handle, agent, model: null, effort: null, status, turns: 1, ...(delivery ? { delivery } : {}) };
}

function user(id: string, text: string): ChatItem {
  return { kind: "user", id, text, ts: 1000, attachments: [], from: null };
}

test("returns null on a group's first message when no participant has a delivery state", () => {
  const members = [
    member("m1", "Opus-5.6", "claude_code", "running"),
    member("m2", "Gemini-Neon", "antigravity", "thinking"),
    member("m3", "Codex", "codex", "editing"),
  ];
  assert.equal(computeGroupMessageDelivery([user("u1", "Premier message du groupe")], members), null);
});

test("maps backend delivery live/waiting and splits waiting + awaiting_approval", () => {
  const members = [
    member("m1", "Opus-5.6", "claude_code", "running", "live"),
    member("m2", "Gemini-Neon", "antigravity", "thinking", "waiting"),
    member("m3", "Codex", "codex", "editing", "waiting"),
    member("m4", "Sonnet", "claude_code", "awaiting_approval", "waiting"),
    member("m5", "Haiku", "claude_code", "running"),
  ];
  const res = computeGroupMessageDelivery([user("u1", "Premier"), user("u2", "Point rapide @tous")], members);
  assert.deepEqual(res, {
    userItemId: "u2",
    delivered: ["Opus-5.6"],
    waitingApproval: ["Sonnet"],
    queued: ["Gemini-Neon", "Codex"],
  });
});

test("attaches delivery status to the latest non-slash user message", () => {
  const members = [member("m1", "Opus-5.6", "claude_code", "running", "live")];
  const res = computeGroupMessageDelivery([user("u1", "Vérifie ça"), user("u2", "/usage")], members);
  assert.deepEqual(res, {
    userItemId: "u1",
    delivered: ["Opus-5.6"],
    waitingApproval: [],
    queued: [],
  });
});

test("returns null when only slash commands or empty history exist", () => {
  const members = [member("m1", "Opus-5.6", "claude_code", "running", "waiting")];
  assert.equal(computeGroupMessageDelivery([], members), null);
  assert.equal(computeGroupMessageDelivery([user("u1", "/plan")], members), null);
});
