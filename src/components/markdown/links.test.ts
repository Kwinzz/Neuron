import assert from "node:assert/strict";
import test from "node:test";
import { linkTarget } from "./links.ts";

const folder = (href: string) => {
  const target = linkTarget(href);
  return target?.kind === "file" ? target.folder : null;
};

test("a file link opens its folder, without line number or anchor", () => {
  assert.equal(folder("/home/me/proj/main.rs:12:5"), "/home/me/proj");
  assert.equal(folder("/home/me/proj/main.rs#L12-L20"), "/home/me/proj");
  assert.equal(folder("file:///home/me/my%20proj/notes.md#intro"), "/home/me/my proj");
  assert.equal(folder("C:%5CUsers%5Cme%5Cmain.rs:3"), "C:\\Users\\me");
});

test("a # in a folder name is not an anchor", () => {
  assert.equal(folder("/home/me/C#/proj/main.cs:12"), "/home/me/C#/proj");
  assert.equal(folder("file:///home/me/C%23/proj/main.cs"), "/home/me/C#/proj");
  assert.equal(folder("C:%5CUsers%5Cme%5CF#%5Capp.fs:3"), "C:\\Users\\me\\F#");
});
