import assert from "node:assert/strict";
import test from "node:test";
import { parseAppCommand } from "./appCommands.ts";

test("app commands keep what follows them, line breaks included", () => {
  assert.deepEqual(parseAppCommand("/new"), { name: "new", rest: "" });
  assert.deepEqual(parseAppCommand(" /PLAN refais le menu\nen vert "), { name: "plan", rest: "refais le menu\nen vert" });
});

test("other commands, paths and messages go to the agent", () => {
  for (const text of ["/planning", "/new-feature", "/plan/notes.md", "fais /plan", "plan", "/compact"]) {
    assert.equal(parseAppCommand(text), null, text);
  }
});
