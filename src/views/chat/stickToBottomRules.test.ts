import assert from "node:assert/strict";
import test from "node:test";
import { followsAfter, mayScrollUp } from "./stickToBottomRules.ts";

const move = { following: true, nearBottom: false, movedUp: true, byUser: true };

test("the user scrolling up lets go of the bottom", () => {
  assert.equal(followsAfter(move), false);
});

test("a move up nobody made keeps following", () => {
  assert.equal(followsAfter({ ...move, byUser: false }), true);
});

test("content growing below, or a scroll down, changes nothing", () => {
  assert.equal(followsAfter({ ...move, movedUp: false }), true);
  assert.equal(followsAfter({ ...move, following: false, movedUp: false }), false);
  assert.equal(followsAfter({ ...move, following: false, byUser: false }), false);
});

test("back near the bottom follows again", () => {
  assert.equal(followsAfter({ ...move, following: false, nearBottom: true }), true);
});

test("typing in the prompt is not scrolling", () => {
  for (const key of ["ArrowUp", "Home", " ", "a", "Enter"]) assert.equal(mayScrollUp(key, true, true), false, key);
  assert.equal(mayScrollUp("PageUp", false, true), true);
});

test("keys that scroll the page up", () => {
  for (const key of ["ArrowUp", "Home", "PageUp", "Tab"]) assert.equal(mayScrollUp(key, false, false), true, key);
  assert.equal(mayScrollUp(" ", true, false), true);
  assert.equal(mayScrollUp(" ", false, false), false);
  assert.equal(mayScrollUp("ArrowDown", false, false), false);
});
