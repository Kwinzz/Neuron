import {
  Bot,
  FilePen,
  FileSearch,
  Globe,
  type LucideIcon,
  SquareTerminal,
  Wrench,
} from "lucide-react";
import type { ToolStatus } from "@/bindings/ToolStatus";
import type { MessageKey } from "@/i18n";
import { baseToolName, toolCategory } from "./toolLabels";

export {
  baseToolName,
  isPlanToolName,
  toolCategory,
  toolLabel,
  toolSummary,
  type ToolCategory,
} from "./toolLabels";

export function toolIcon(name: string): LucideIcon {
  switch (toolCategory(name)) {
    case "edit":
    case "write":
      return FilePen;
    case "read":
    case "list":
    case "glob":
    case "grep":
      return FileSearch;
    case "bash":
      return SquareTerminal;
    case "subagent":
      return Bot;
    case "web_search":
    case "web_fetch":
      return Globe;
    case "other":
      return baseToolName(name).startsWith("Web") ? Globe : Wrench;
  }
}

export const TOOL_STATUS: Record<
  ToolStatus,
  { label: MessageKey; text: string; border: string }
> = {
  running: { label: "chat.toolRunning", text: "text-live", border: "border-live/30" },
  background: { label: "chat.toolBackground", text: "text-live", border: "border-live/30" },
  ok: { label: "chat.toolDone", text: "text-muted-foreground", border: "border-border" },
  error: { label: "common.error", text: "text-destructive", border: "border-destructive/40" },
  denied: { label: "chat.denied", text: "text-warn", border: "border-warn/40" },
  cancelled: { label: "chat.toolCancelled", text: "text-muted-foreground", border: "border-border" },
};

/** Safe lookup resistant to unknown tool statuses emitted by newer paired hosts. */
export function toolStatusMeta(status: ToolStatus | string | undefined | null) {
  if (status && status in TOOL_STATUS) return TOOL_STATUS[status as ToolStatus];
  return TOOL_STATUS.ok;
}
