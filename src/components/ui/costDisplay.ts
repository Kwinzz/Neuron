import type { AgentKind } from "../../bindings/AgentKind.ts";

export type CostTooltipKey =
  | "shell.costGeneric"
  | "shell.costReported"
  | "shell.costEstimated"
  | "shell.costMixed"
  | "shell.costUnknown";

export interface CostDescription {
  kind: "generic" | "reported" | "estimated" | "mixed" | "unknown";
  /** True when at least part of the shown dollar amount is estimated from tokens (prefix with « ≈ »). */
  estimated: boolean;
  /** True when no dollar figure can be shown (display « — »). */
  unavailable: boolean;
  tooltipKey: CostTooltipKey;
}

/** Codex and Antigravity only report tokens; Neuron estimates their API-equivalent cost from public rates. */
export function isEstimatedAgent(agent: AgentKind): boolean {
  return agent === "codex" || agent === "antigravity";
}

/** True when any participating agent has its cost estimated from tokens. */
export function hasEstimatedAgent(agents: readonly AgentKind[]): boolean {
  return agents.some(isEstimatedAgent);
}

/** True when a dashboard breakdown includes an estimated agent with usage in the period. */
export function hasEstimatedUsage(
  byAgent: readonly { agent: AgentKind; sums: { costUsd: number; input: number; output: number } }[],
): boolean {
  return byAgent.some(
    (entry) =>
      isEstimatedAgent(entry.agent) &&
      (entry.sums.costUsd > 0 || entry.sums.input + entry.sums.output > 0),
  );
}

/**
 * Classifies a chat or group cost for display: whether « ≈ » applies, whether to fall back to « — »,
 * and which i18n tooltip explains the figure.
 */
export function describeCost(
  agent: AgentKind,
  costUsd: number,
  tokens: number,
  members?: readonly { agent: AgentKind }[],
): CostDescription {
  const agents: readonly AgentKind[] =
    members && members.length > 0 ? members.map((m) => m.agent) : [agent];

  if (agents.every((a) => a === "generic")) {
    return { kind: "generic", estimated: false, unavailable: true, tooltipKey: "shell.costGeneric" };
  }
  if (!hasEstimatedAgent(agents)) {
    return { kind: "reported", estimated: false, unavailable: false, tooltipKey: "shell.costReported" };
  }
  if (costUsd === 0 && tokens > 0) {
    return { kind: "unknown", estimated: true, unavailable: true, tooltipKey: "shell.costUnknown" };
  }
  if (agents.some((a) => a === "claude_code")) {
    return { kind: "mixed", estimated: true, unavailable: false, tooltipKey: "shell.costMixed" };
  }
  return { kind: "estimated", estimated: true, unavailable: false, tooltipKey: "shell.costEstimated" };
}
