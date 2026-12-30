import assert from "node:assert/strict";
import { test } from "node:test";
import type { FastModeReport } from "../bindings/FastModeReport.ts";
import { fastModeStatus } from "./fastMode.ts";

const status = (report: Partial<FastModeReport>, enabled = true) =>
  fastModeStatus({ enabled, report: { state: null, reason: null, lastSpeed: null, ...report } });

test("active only once an answer was served fast", () => {
  assert.equal(status({}, false), "off");
  assert.equal(status({}), "pending");
  assert.equal(status({ state: "on" }), "pending");
  assert.equal(status({ state: "on", lastSpeed: "fast" }), "active");
  assert.equal(status({ state: "on", lastSpeed: "standard" }), "standard");
});

test("a block or a cooldown wins over the last answer", () => {
  assert.equal(status({ state: "off", reason: "extra_usage_disabled", lastSpeed: "fast" }), "blocked");
  assert.equal(status({ state: "cooldown", lastSpeed: "fast" }), "cooldown");
});
