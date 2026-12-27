import assert from "node:assert/strict";
import test from "node:test";
import {
  computeNonstopBannerStatus,
  isManuallyResting,
  isResting,
  isSameQuotaReset,
  isVisiblyResting,
  memberReset,
  needsNonstopPermissionWarning,
  normalizeQuotaPct,
  normalizeQuotaRatio,
  resetFormat,
} from "./nonstopMeta.ts";

test("user rest may be indefinite, timed or expired, and woken @ turns show live status while keeping wake control", () => {
  const rest = { reason: "user", until: 0 };
  assert.equal(isResting(rest, 100), true);
  assert.equal(isResting({ reason: "quota", until: 0 }, 100), false);
  assert.equal(isResting({ ...rest, until: 101 }, 100), true);
  assert.equal(isResting({ ...rest, until: 100 }, 100), false);

  // Woken for a single @ turn while manually resting: live status dot on chip/dock, Wake button kept in popover.
  const timedUser = { reason: "user", until: 500 };
  assert.equal(isManuallyResting(timedUser, 100), true);
  assert.equal(isVisiblyResting(timedUser, "running", 100), false);
  assert.equal(isVisiblyResting(timedUser, "idle", 100), true);

  // Quota rest matching the same reset suppresses the duplicate "Rest until reset" button.
  const quotaRest = { reason: "quota", until: 1_800_000 };
  assert.equal(isManuallyResting(quotaRest, 100), false);
  assert.equal(isSameQuotaReset(quotaRest, 1_800_000, 100), true);
  assert.equal(isSameQuotaReset(quotaRest, 1_860_000, 100), true);
  assert.equal(isSameQuotaReset(quotaRest, 3_600_000, 100), false);
  assert.equal(isSameQuotaReset(timedUser, 500, 100), false);

  assert.deepEqual(computeNonstopBannerStatus(
    { paused: false, since: 1, goal: "Test", quotaLimit: 95 },
    [{ status: "idle", rest }, { status: "thinking" }], 100,
  ), { kind: "working", activeCount: 1, restingCount: 1 });
});

test("rest targets the most used window with a future reset, earliest on ties", () => {
  const stale = [{ utilization: 1, resetsAt: 100 }, { utilization: 1, resetsAt: null }];
  assert.equal(memberReset(stale, 100), null);
  const windows = [...stale, { utilization: 0.9, resetsAt: 300 }, { utilization: 0.5, resetsAt: 150 }];
  assert.equal(memberReset(windows, 100), 300);
  assert.equal(memberReset([...windows, { utilization: 0.9, resetsAt: 200 }], 100), 200);
});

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

test("a reset more than a day away says which day", () => {
  const hour = 3_600_000;
  assert.equal(resetFormat(5 * hour, 0).weekday, undefined);
  assert.equal(resetFormat(62 * hour, 0).weekday, "short");
  assert.equal(resetFormat(24 * 20 * hour, 0).month, "short");
});
