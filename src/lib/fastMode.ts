import type { FastMode } from "../bindings/FastMode.ts";

/**
 * What fast mode really does in a chat. `on` from the CLI only means nothing blocks it: `active` needs an answer that
 * was served fast.
 */
export type FastModeStatus = "off" | "pending" | "active" | "standard" | "cooldown" | "blocked";

export function fastModeStatus({ enabled, report }: FastMode): FastModeStatus {
  if (!enabled) return "off";
  if (report.state === "cooldown") return "cooldown";
  if (report.state === "off") return "blocked";
  if (report.lastSpeed === "fast") return "active";
  return report.lastSpeed === "standard" ? "standard" : "pending";
}
