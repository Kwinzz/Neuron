import { Eye, FolderOpen, Link2, Trash2 } from "lucide-react";
import { cn } from "cn";
import type { SkillEntry } from "@/bindings/SkillEntry";
import { AgentLogo } from "@/components/ui/AgentLogo";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { t } from "@/i18n";
import { agentMeta } from "@/lib/agents";
import { scopeLabel } from "./extensionMeta";

/** One skill (or Claude command): name, origin, description; click = Markdown preview. */
export function SkillRow({
  entry,
  canManage,
  onPreview,
  onOpenPath,
  onDelete,
}: {
  entry: SkillEntry;
  canManage: boolean;
  onPreview: (skill: SkillEntry) => void;
  onOpenPath: (path: string) => void;
  onDelete: (skill: SkillEntry) => void;
}) {
  const dimmed = entry.overriddenBy !== null;
  const sharedLabels = entry.sharedWith.map((a) => agentMeta(a).short).join(", ");

  return (
    <li className={cn("flex min-w-0 items-start justify-between gap-2 px-3 py-2.5", dimmed && "opacity-70")}>
      <button
        type="button"
        onClick={() => onPreview(entry)}
        className="group flex min-w-0 flex-1 cursor-pointer flex-col gap-1 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
      >
        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
          <Tooltip>
            <TooltipTrigger asChild>
              <span className="inline-flex shrink-0 items-center">
                <AgentLogo agent={entry.agent} size={15} />
              </span>
            </TooltipTrigger>
            <TooltipContent>{agentMeta(entry.agent).label}</TooltipContent>
          </Tooltip>

          <code className="truncate font-mono text-sm font-medium text-foreground group-hover:underline">
            {entry.name}
          </code>

          <Badge variant="outline" className="text-[10px]">
            {entry.pluginName
              ? t("extensions.pluginLabel", { name: entry.pluginName })
              : scopeLabel(entry.scope)}
          </Badge>

          {entry.isSymlink && (
            <Tooltip>
              <TooltipTrigger asChild>
                <Badge variant="secondary" className="gap-1 text-[10px]">
                  <Link2 className="size-2.5" aria-hidden />
                  <span>{t("extensions.symlinkBadge")}</span>
                </Badge>
              </TooltipTrigger>
              <TooltipContent>{t("extensions.symlinkHint")}</TooltipContent>
            </Tooltip>
          )}

          {entry.sharedWith.length > 0 && (
            <Badge variant="secondary" className="gap-1 text-[10px]">
              <span>{t("extensions.sharedWith", { agents: sharedLabels })}</span>
            </Badge>
          )}

          {entry.overriddenBy && (
            <Badge variant="outline" className="border-warn/40 text-[10px] text-warn">
              {t("extensions.overriddenBy", { scope: scopeLabel(entry.overriddenBy) })}
            </Badge>
          )}
        </div>

        <p className="line-clamp-2 pl-5 text-xs text-muted-foreground">
          {entry.description || t("extensions.noDescription")}
        </p>

        {entry.extraDirs.length > 0 && (
          <div className="flex flex-wrap items-center gap-1 pl-5">
            {entry.extraDirs.map((sub) => (
              <Badge key={sub} variant="secondary" className="font-mono text-[10px]">
                {sub}/
              </Badge>
            ))}
          </div>
        )}
      </button>

      <div className="flex shrink-0 items-center gap-1">
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              className="size-7 text-muted-foreground"
              aria-label={t("extensions.preview")}
              onClick={() => onPreview(entry)}
            >
              <Eye className="size-3.5" aria-hidden />
            </Button>
          </TooltipTrigger>
          <TooltipContent>{t("extensions.preview")}</TooltipContent>
        </Tooltip>

        {canManage && (
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                className="size-7 text-muted-foreground"
                aria-label={t("extensions.openFolder")}
                onClick={() => onOpenPath(entry.dirPath)}
              >
                <FolderOpen className="size-3.5" aria-hidden />
              </Button>
            </TooltipTrigger>
            <TooltipContent>{entry.dirPath}</TooltipContent>
          </Tooltip>
        )}

        {canManage && entry.canDelete && (
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                className="size-7 text-muted-foreground hover:text-destructive"
                aria-label={t("extensions.deleteSkillAria", { name: entry.name })}
                onClick={() => onDelete(entry)}
              >
                <Trash2 className="size-3.5" aria-hidden />
              </Button>
            </TooltipTrigger>
            <TooltipContent>{t("extensions.deleteSkillAria", { name: entry.name })}</TooltipContent>
          </Tooltip>
        )}
      </div>
    </li>
  );
}
