import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { cssUrl } from "./cssUrl.ts";

describe("cssUrl", () => {
  it("keeps normal asset URLs intact", () => {
    assert.equal(cssUrl("https://asset.localhost/C:/wall.png"), 'url("https://asset.localhost/C:/wall.png")');
  });

  it("escapes quotes, backslashes, and strips newlines/control chars so CSS cannot break out", () => {
    const hostile = 'C:\\Users\\a"b);background:red\n\r\0.png';
    const out = cssUrl(hostile);
    assert.equal(out, 'url("C:\\\\Users\\\\a\\"b);background:red.png")');
    assert.ok(!out.includes("\n") && !out.includes("\r") && !out.includes("\0"));
  });
});
