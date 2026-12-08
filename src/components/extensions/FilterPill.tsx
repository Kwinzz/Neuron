import { cn } from "cn";
import type { AgentKind } from "@/bindings/AgentKind";
import { AgentLogo } from "@/components/ui/AgentLogo";

/** Agent filter chip of the extensions toolbar (optional agent logo + count). */
export function FilterPill({
  active,
  onClick,
  label,
  agent,
  count,
}: {
  active: boolean;
  onClick: () => void;
  label: string;
  agent?: AgentKind;
  count?: number;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={cn(
        "inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-full border px-2.5 text-xs transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
        active
          ? "border-foreground/20 bg-accent font-medium text-foreground"
          : "border-transparent bg-muted/50 text-muted-foreground hover:bg-accent/60 hover:text-foreground",
      )}
    >
      {agent && <AgentLogo agent={agent} size={13} className="shrink-0" />}
      <span>{label}</span>
      {count !== undefined && (
        <span className="font-mono text-[10px] tabular-nums text-muted-foreground">{count}</span>
      )}
    </button>
  );
}
