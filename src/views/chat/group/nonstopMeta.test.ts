import assert from "node:assert/strict";
import test from "node:test";
import {
  computeNonstopBannerStatus,
  needsNonstopPermissionWarning,
  normalizeQuotaPct,
  normalizeQuotaRatio,
} from "./nonstopMeta.ts";

test("normalizeQuotaRatio and normalizeQuotaPct accept both ratios (0..1) and percentages (80..100)", () => {
  assert.equal(normalizeQuotaRatio(0.95), 0.95);
  assert.equal(normalizeQuotaRatio(95), 0.95);
  assert.equal(normalizeQuotaRatio(100), 1);
  assert.equal(normalizeQuotaRatio(null), null);
  assert.equal(normalizeQuotaPct(0.8), 80);
  assert.equal(normalizeQuotaPct(90), 90);
  assert.equal(normalizeQuotaPct(undefined), 95);
});

test("needsNonstopPermissionWarning flags manual, acceptEdits, and plan modes only", () => {
  assert.equal(needsNonstopPermissionWarning("manual"), true);
  assert.equal(needsNonstopPermissionWarning("acceptEdits"), true);
  assert.equal(needsNonstopPermissionWarning("plan"), true);
  assert.equal(needsNonstopPermissionWarning("bypassPermissions"), false);
  assert.equal(needsNonstopPermissionWarning("auto"), false);
});

test("computeNonstopBannerStatus distinguishes paused, waiting_quota, and working", () => {
  const now = 1_000_000;
  const base = { paused: false, since: now - 60_000, goal: "Fix bugs", quotaLimit: 0.95 };

  assert.deepEqual(
    computeNonstopBannerStatus({ ...base, paused: true }, [{ status: "idle" }], now),
    { kind: "paused" },
  );

  // Every member resting on quota -> waiting_quota with the earliest reset timestamp
  assert.deepEqual(
    computeNonstopBannerStatus(
      base,
      [
        { status: "idle", rest: { reason: "quota", until: now + 900_000 } },
        { status: "done", rest: { reason: "quota", until: now + 300_000 } },
      ],
      now,
    ),
    { kind: "waiting_quota", until: now + 300_000 },
  );

  // One member resting on quota while another is working -> working (with restingCount = 1)
  assert.deepEqual(
    computeNonstopBannerStatus(
      base,
      [
        { status: "thinking" },
        { status: "idle", rest: { reason: "quota", until: now + 300_000 } },
      ],
      now,
    ),
    { kind: "working", activeCount: 1, restingCount: 1 },
  );

  // Expired rest timestamps no longer count as resting
  assert.deepEqual(
    computeNonstopBannerStatus(
      base,
      [{ status: "idle", rest: { reason: "quota", until: now - 1000 } }],
      now,
    ),
    { kind: "working", activeCount: 0, restingCount: 0 },
  );
});
