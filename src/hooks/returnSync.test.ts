import assert from "node:assert/strict";
import test from "node:test";
import type { ChatItem } from "../bindings/ChatItem.ts";
import { mergeRefreshedHistory, reduceTimelineBatch } from "../stores/chatTimeline.ts";
import { createReturnSync } from "./returnSync.ts";

const post = (id: string, ts: number): ChatItem => ({
  kind: "group_post", id, ts, text: "Réponse", work: null,
  author: { threadId: "a", handle: "Opus", agent: "claude_code" },
});
const first = post("65", 1000);
const phone: ChatItem = { kind: "user", id: "66", text: "Je suis à la salle", ts: 1212, attachments: [], from: null };
const reply = post("67", 4717);
const localId = () => "unused";

test("returning to Home then opening a cached group recovers a missed phone message between posts", () => {
  let items = [first, reply];
  const reads: string[] = [];
  const sync = createReturnSync((id) => {
    reads.push(id);
    items = mergeRefreshedHistory([first, phone, reply], items, [], items, localId);
  });
  sync.leave(0);
  sync.leave(59_000);
  sync.resume(60_000, () => ["group", "other"], null);
  assert.deepEqual(reads, []);
  sync.view("group");
  sync.view("group");
  assert.deepEqual(reads, ["group"]);
  assert.deepEqual(items, [first, phone, reply]);
});

test("only a long absence refreshes the open chat, once even with both focus and visibility events", () => {
  const reads: string[] = [];
  const sync = createReturnSync((id) => reads.push(id));
  const cached = () => ["a", "b"];
  sync.leave(0);
  sync.resume(10, cached, "a");
  assert.deepEqual(reads, []);
  sync.leave(20);
  sync.resume(90_000, cached, "a");
  sync.resume(90_001, cached, "a");
  sync.view("uncached");
  sync.view("b");
  assert.deepEqual(reads, ["a", "b"]);
});

test("a phone message between two live group posts survives every history snapshot boundary", () => {
  const history = [first, phone, reply];
  const events = history.map((item) => ({
    threadId: "group", ts: "ts" in item ? item.ts : 0,
    event: item.kind === "user"
      ? { kind: "UserMessage" as const, messageId: item.id, text: item.text, attachments: [], from: null }
      : { kind: "GroupItem" as const, item },
  }));
  const live = reduceTimelineBatch([], events, localId).items;
  assert.deepEqual(live, history);
  for (let n = 0; n <= history.length; n++) {
    assert.deepEqual(mergeRefreshedHistory(history.slice(0, n), [], events, live, localId), history);
  }
});
