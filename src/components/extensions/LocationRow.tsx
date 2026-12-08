import { FolderOpen } from "lucide-react";
import { cn } from "cn";
import type { ExtensionLocation } from "@/bindings/ExtensionLocation";
import { AgentLogo } from "@/components/ui/AgentLogo";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { t } from "@/i18n";

/** A config file / skills folder inspected on this device. */
export function LocationRow({
  loc,
  canOpenLocal,
  onOpenPath,
}: {
  loc: ExtensionLocation;
  canOpenLocal: boolean;
  onOpenPath: (path: string) => void;
}) {
  return (
    <li className="flex min-w-0 items-center justify-between gap-2 px-3 py-2 text-xs">
      <div className="flex min-w-0 flex-1 items-center gap-2">
        <AgentLogo agent={loc.agent} size={14} className="shrink-0" />
        <Badge variant="secondary" className="shrink-0 text-[10px]">
          {loc.kind === "mcp" ? t("extensions.locationKindMcp") : t("extensions.locationKindSkills")}
        </Badge>
        <code
          className={cn(
            "min-w-0 flex-1 truncate font-mono text-[11px]",
            loc.exists ? "text-foreground" : "text-muted-foreground/60",
          )}
          title={loc.path}
        >
          {loc.label}
        </code>
      </div>

      <div className="flex shrink-0 items-center gap-1.5">
        {!loc.exists ? (
          <span className="text-[11px] text-muted-foreground/60">{t("extensions.locationMissing")}</span>
        ) : canOpenLocal ? (
          <Button
            type="button"
            variant="ghost"
            size="xs"
            className="h-6 gap-1 px-2 text-[11px] text-muted-foreground"
            onClick={() => onOpenPath(loc.path)}
          >
            <FolderOpen className="size-3" aria-hidden />
            <span>{loc.kind === "skills" ? t("extensions.openFolder") : t("extensions.openConfig")}</span>
          </Button>
        ) : null}
      </div>
    </li>
  );
}
