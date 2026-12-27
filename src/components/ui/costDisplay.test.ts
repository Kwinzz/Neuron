import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { describeCost, hasEstimatedAgent, hasEstimatedUsage, isEstimatedAgent } from "./costDisplay.ts";

describe("costDisplay", () => {
  it("identifies Codex and Antigravity as estimated providers", () => {
    assert.equal(isEstimatedAgent("codex"), true);
    assert.equal(isEstimatedAgent("antigravity"), true);
    assert.equal(isEstimatedAgent("claude_code"), false);
    assert.equal(isEstimatedAgent("generic"), false);
    assert.equal(hasEstimatedAgent(["claude_code", "codex"]), true);
    assert.equal(hasEstimatedAgent(["claude_code"]), false);
  });

  it("classifies single-agent chats accurately", () => {
    assert.deepEqual(describeCost("claude_code", 12.5, 50_000), {
      kind: "reported",
      estimated: false,
      unavailable: false,
      tooltipKey: "shell.costReported",
    });
    assert.deepEqual(describeCost("codex", 4.2, 20_000), {
      kind: "estimated",
      estimated: true,
      unavailable: false,
      tooltipKey: "shell.costEstimated",
    });
    assert.deepEqual(describeCost("antigravity", 0, 10_000), {
      kind: "unknown",
      estimated: true,
      unavailable: true,
      tooltipKey: "shell.costUnknown",
    });
    assert.deepEqual(describeCost("generic", 0, 0), {
      kind: "generic",
      estimated: false,
      unavailable: true,
      tooltipKey: "shell.costGeneric",
    });
  });

  it("marks a mixed group led by Claude Code as estimated when Codex or Antigravity participates", () => {
    const members = [
      { agent: "claude_code" as const },
      { agent: "antigravity" as const },
      { agent: "codex" as const },
    ];
    assert.deepEqual(describeCost("claude_code", 126.66, 900_000, members), {
      kind: "mixed",
      estimated: true,
      unavailable: false,
      tooltipKey: "shell.costMixed",
    });
  });

  it("keeps a Claude-only group as reported without approximation", () => {
    const members = [{ agent: "claude_code" as const }, { agent: "claude_code" as const }];
    assert.deepEqual(describeCost("claude_code", 25.0, 200_000, members), {
      kind: "reported",
      estimated: false,
      unavailable: false,
      tooltipKey: "shell.costReported",
    });
  });

  it("classifies an estimated-only group (Codex + Antigravity) as estimated", () => {
    const members = [{ agent: "codex" as const }, { agent: "antigravity" as const }];
    assert.deepEqual(describeCost("codex", 15.0, 120_000, members), {
      kind: "estimated",
      estimated: true,
      unavailable: false,
      tooltipKey: "shell.costEstimated",
    });
  });

  it("detects estimated usage in dashboard agent breakdowns", () => {
    assert.equal(
      hasEstimatedUsage([{ agent: "claude_code", sums: { costUsd: 40, input: 1000, output: 500 } }]),
      false,
    );
    assert.equal(
      hasEstimatedUsage([
        { agent: "claude_code", sums: { costUsd: 40, input: 1000, output: 500 } },
        { agent: "codex", sums: { costUsd: 17.49, input: 500, output: 200 } },
      ]),
      true,
    );
    assert.equal(
      hasEstimatedUsage([{ agent: "antigravity", sums: { costUsd: 0, input: 0, output: 0 } }]),
      false,
    );
  });
});
