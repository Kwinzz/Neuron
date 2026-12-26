import assert from "node:assert/strict";
import test from "node:test";
import { chatUrlTransform, linkTarget } from "./links.ts";

const folder = (href: string) => {
  const target = linkTarget(href);
  return target?.kind === "file" ? target.folder : null;
};

test("a file link opens its folder, without line number or anchor", () => {
  assert.equal(folder("/home/me/proj/main.rs:12:5"), "/home/me/proj");
  assert.equal(folder("/home/me/proj/main.rs#L12-L20"), "/home/me/proj");
  assert.equal(folder("file:///home/me/my%20proj/notes.md#intro"), "/home/me/my proj");
  assert.equal(folder("file://localhost/home/me/proj/notes.md"), "/home/me/proj");
  assert.equal(folder("C:%5CUsers%5Cme%5Cmain.rs:3"), "C:\\Users\\me");
});

test("a # in a folder name is not an anchor", () => {
  assert.equal(folder("/home/me/C#/proj/main.cs:12"), "/home/me/C#/proj");
  assert.equal(folder("file:///home/me/C%23/proj/main.cs"), "/home/me/C#/proj");
  assert.equal(folder("C:%5CUsers%5Cme%5CF#%5Capp.fs:3"), "C:\\Users\\me\\F#");
});

test("rejects remote file:// hosts, UNC/SMB shares, device paths, and traversal", () => {
  for (const dangerous of [
    "file://attacker.com/share/notes.txt",
    "file://192.168.1.50/share/notes.txt",
    "file:////attacker.com/share/notes.txt",
    "//attacker.com/share/notes.txt",
    "\\\\attacker.com\\share\\notes.txt",
    "//?/C:/Windows/System32/cmd.exe",
    "\\\\?\\C:\\Windows\\System32\\cmd.exe",
    "//./pipe/evil",
    "file:///C:/Users/me/../../Windows/System32/cmd.exe",
    "/home/me/proj/../../etc/passwd",
    "C:/Users/me/%2e%2e/secret.txt",
    "file:///home/me/bad%00.txt",
  ]) {
    assert.equal(linkTarget(dangerous), null, `expected linkTarget(${JSON.stringify(dangerous)}) to be null`);
  }
  assert.equal(chatUrlTransform("file://attacker.com/share/notes.txt"), "");
  assert.equal(chatUrlTransform("file:////attacker.com/share/notes.txt"), "");
});

test("rejects dangerous or malformed web/mailto URLs and control/bidi chars", () => {
  for (const dangerous of [
    "javascript:alert(1)",
    "data:text/html,<script>alert(1)</script>",
    "vbscript:msgbox(1)",
    "http:no-slashes",
    "https://",
    "https://evil.com/\r\nX-Injected: 1",
    "https://evil.com/\u202Egpj.exe",
    "mailto:user@example.com\r\nBcc:evil@example.com",
  ]) {
    assert.equal(linkTarget(dangerous), null, `expected linkTarget(${JSON.stringify(dangerous)}) to be null`);
  }
  assert.deepEqual(linkTarget("https://example.com/docs?q=1#top"), {
    kind: "web",
    url: "https://example.com/docs?q=1#top",
  });
  assert.deepEqual(linkTarget("mailto:dev@example.com"), {
    kind: "web",
    url: "mailto:dev@example.com",
  });
});
