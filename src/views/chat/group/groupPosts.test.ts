import assert from "node:assert/strict";
import test from "node:test";
import type { ChatItem } from "../../../bindings/ChatItem.ts";
import { foldGroupWork } from "./groupPosts.ts";

const post: Extract<ChatItem, { kind: "group_post" }> = {
  kind: "group_post", id: "p", text: "Posted", ts: 1, work: null,
  author: { threadId: "a", handle: "Astra", agent: "codex" },
};
const work = { tools: 103, files: 7, fromSeq: 10, toSeq: 300 };
const silent = { ...post, id: "s", text: "", ts: 2, work };

test("a hidden marker alone is silent, a quoted one is visible", () => {
  const marker = { ...silent, text: "<!-- neuron: pass -->" };
  assert.deepEqual(foldGroupWork([post, marker]), [{ ...post, work }]);
  assert.deepEqual(foldGroupWork([marker]), [silent]);
  assert.deepEqual(foldGroupWork([{ ...marker, work: null }]), []);
  const quoted = { ...marker, text: "`<!-- neuron: pass -->`" };
  assert.deepEqual(foldGroupWork([post, quoted]), [post, quoted]);
});

test("a silent turn attaches its work to the adjacent post without rewriting history", () => {
  const history = [post, silent];
  assert.deepEqual(foldGroupWork(history), [{ ...post, work }]);
  assert.equal(history.length, 2);
  assert.equal(post.work, null);
});

test("never move work across authors or replace existing work", () => {
  const other = { ...post, author: { ...post.author, threadId: "b" } };
  for (const history of [[silent], [post, other, silent], [{ ...post, work }, silent]]) {
    assert.deepEqual(foldGroupWork(history), history);
  }
});

test("keep real messages and omit blank entries without work", () => {
  const history = [post, { ...silent, text: "Done" }];
  assert.equal(foldGroupWork(history), history);
  assert.deepEqual(foldGroupWork([post, { ...silent, text: "  ", work: null }]), [post]);
});
