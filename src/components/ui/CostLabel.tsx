import { memo } from "react";
import type { AgentKind } from "@/bindings/AgentKind";
import { t } from "@/i18n";
import { formatCost } from "@/lib/format";
import { describeCost } from "./costDisplay";

/**
 * API-equivalent dollar cost of a request, chat, or group, for every provider. Claude Code reports it; Codex
 * and Antigravity only report tokens, so the backend estimates it from the public API price (shown with « ≈ »).
 */
export const CostLabel = memo(function CostLabel({
  agent,
  members,
  costUsd,
  tokens,
}: {
  agent: AgentKind;
  members?: readonly { agent: AgentKind }[];
  costUsd: number;
  tokens: number;
}) {
  const desc = describeCost(agent, costUsd, tokens, members);
  const label = desc.unavailable ? "—" : desc.estimated ? `≈ ${formatCost(costUsd)}` : formatCost(costUsd);
  return <span title={t(desc.tooltipKey)}>{label}</span>;
});
