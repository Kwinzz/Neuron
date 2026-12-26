import { useState } from "react";
import { ChevronRight, ExternalLink, FolderOpen, Trash2, Zap } from "lucide-react";
import { cn } from "cn";
import type { PluginEntry } from "@/bindings/PluginEntry";
import type { SkillEntry } from "@/bindings/SkillEntry";
import { AgentLogo } from "@/components/ui/AgentLogo";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { t } from "@/i18n";
import { agentMeta } from "@/lib/agents";
import { formatTokens } from "@/lib/format";
import { ipc } from "@/lib/ipc";
import { SettingSwitch } from "@/views/settings/SettingSwitch";
import { pluginComponentLabels } from "./extensionMeta";

interface PluginCardProps {
  entry: PluginEntry;
  /** Skills of this plugin found on disk (only when the plugin is enabled). */
  skills: SkillEntry[];
  canManage: boolean;
  toggling: boolean;
  onToggle: (entry: PluginEntry, nextEnabled: boolean) => void;
  onUninstall: (entry: PluginEntry) => void;
  onPreviewSkill: (skill: SkillEntry) => void;
  onOpenPath: (path: string) => void;
}

/** An installed plugin: identity, what it brings (component chips, context cost) and its own skills. */
export function PluginCard({
  entry,
  skills,
  canManage,
  toggling,
  onToggle,
  onUninstall,
  onPreviewSkill,
  onOpenPath,
}: PluginCardProps) {
  const [open, setOpen] = useState(false);
  const isOn = entry.enabled !== false;
  const title = entry.displayName ?? entry.name;
  const chips = pluginComponentLabels(entry.components);
  const homepage = entry.homepage?.startsWith("https://") ? entry.homepage : null;

  return (
    <li
      className={cn(
        "flex min-w-0 flex-col gap-2 rounded-lg border bg-background/40 px-3 py-2.5 transition-opacity duration-150",
        !isOn && "opacity-70",
      )}
    >
      <div className="flex min-w-0 items-start justify-between gap-2">
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <div className="flex min-w-0 flex-wrap items-center gap-1.5">
            <Tooltip>
              <TooltipTrigger asChild>
                <span className="inline-flex shrink-0 items-center">
                  <AgentLogo agent={entry.agent} size={15} />
                </span>
              </TooltipTrigger>
              <TooltipContent>{agentMeta(entry.agent).label}</TooltipContent>
            </Tooltip>
            <span className="truncate text-sm font-medium text-foreground">{title}</span>
            {entry.version && (
              <Badge variant="secondary" className="font-mono text-[10px]">
                {entry.version}
              </Badge>
            )}
            {entry.synced ? (
              <Tooltip>
                <TooltipTrigger asChild>
                  <Badge variant="outline" className="text-[10px]">
                    {t("extensions.pluginSynced")}
                  </Badge>
                </TooltipTrigger>
                <TooltipContent className="max-w-xs">{t("extensions.pluginSyncedHint")}</TooltipContent>
              </Tooltip>
            ) : (
              entry.marketplace && (
                <Badge variant="outline" className="font-mono text-[10px] text-muted-foreground">
                  @{entry.marketplace}
                </Badge>
              )
            )}
          </div>
          <p className="line-clamp-2 pl-5 text-xs text-muted-foreground">
            {entry.description || t("extensions.noDescription")}
            {entry.author && <span className="text-muted-foreground/70"> · {t("extensions.pluginBy", { author: entry.author })}</span>}
          </p>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          {canManage && entry.canToggle && (
            <Tooltip>
              <TooltipTrigger asChild>
                <span className="mr-1 inline-flex items-center">
                  <SettingSwitch
                    checked={isOn}
                    disabled={toggling}
                    onCheckedChange={(checked) => onToggle(entry, checked)}
                    aria-label={t(isOn ? "extensions.toggleDisable" : "extensions.toggleEnable", { name: title })}
                  />
                </span>
              </TooltipTrigger>
              <TooltipContent>
                {t(isOn ? "extensions.toggleDisable" : "extensions.toggleEnable", { name: title })}
              </TooltipContent>
            </Tooltip>
          )}
          {homepage && (
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  className="size-7 text-muted-foreground"
                  aria-label={t("extensions.pluginHomepage")}
                  onClick={() => void ipc.openLink(homepage).catch(() => undefined)}
                >
                  <ExternalLink className="size-3.5" aria-hidden />
                </Button>
              </TooltipTrigger>
              <TooltipContent>{homepage}</TooltipContent>
            </Tooltip>
          )}
          {canManage && entry.installPath && (
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  className="size-7 text-muted-foreground"
                  aria-label={t("extensions.openFolder")}
                  onClick={() => onOpenPath(entry.installPath!)}
                >
                  <FolderOpen className="size-3.5" aria-hidden />
                </Button>
              </TooltipTrigger>
              <TooltipContent>{entry.installPath}</TooltipContent>
            </Tooltip>
          )}
          {canManage && entry.canUninstall && (
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  className="size-7 text-muted-foreground hover:text-destructive"
                  aria-label={t("extensions.uninstallPluginAria", { name: title })}
                  onClick={() => onUninstall(entry)}
                >
                  <Trash2 className="size-3.5" aria-hidden />
                </Button>
              </TooltipTrigger>
              <TooltipContent>{t("extensions.uninstallPluginAria", { name: title })}</TooltipContent>
            </Tooltip>
          )}
        </div>
      </div>

      {(chips.length > 0 || entry.contextTokens !== null) && (
        <div className="flex flex-wrap items-center gap-1 pl-5">
          {chips.map((chip) => (
            <ChipBadge key={chip.key} label={chip.label} hint={chip.hint} />
          ))}
          {entry.contextTokens !== null && entry.contextTokens > 0 && (
            <Tooltip>
              <TooltipTrigger asChild>
                <Badge variant="outline" className="gap-1 text-[10px] text-muted-foreground">
                  <Zap className="size-2.5" aria-hidden />
                  <span>{t("extensions.pluginContextTokens", { n: formatTokens(entry.contextTokens) })}</span>
                </Badge>
              </TooltipTrigger>
              <TooltipContent className="max-w-xs">{t("extensions.pluginContextTokensHint")}</TooltipContent>
            </Tooltip>
          )}
        </div>
      )}

      {skills.length > 0 && (
        <Collapsible open={open} onOpenChange={setOpen} className="pl-5">
          <CollapsibleTrigger asChild>
            <button
              type="button"
              className="group flex cursor-pointer items-center gap-1 rounded-md text-xs text-muted-foreground transition-colors hover:text-foreground"
            >
              <ChevronRight
                className="size-3.5 shrink-0 transition-transform duration-150 group-data-[state=open]:rotate-90"
                aria-hidden
              />
              <span>{open ? t("extensions.pluginHideSkills") : t("extensions.pluginShowSkills", { n: skills.length })}</span>
            </button>
          </CollapsibleTrigger>
          <CollapsibleContent className="pt-1.5">
            <ul className="flex min-w-0 flex-col gap-1">
              {skills.map((s) => (
                <li key={s.filePath}>
                  <button
                    type="button"
                    onClick={() => onPreviewSkill(s)}
                    className="flex w-full min-w-0 cursor-pointer flex-col gap-0.5 rounded-md bg-muted/40 px-2 py-1 text-left transition-colors hover:bg-accent"
                  >
                    <code className="truncate font-mono text-xs text-foreground">{s.name}</code>
                    <span className="line-clamp-1 text-[11px] text-muted-foreground">
                      {s.description || t("extensions.noDescription")}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </CollapsibleContent>
        </Collapsible>
      )}
    </li>
  );
}

function ChipBadge({ label, hint }: { label: string; hint: string | null }) {
  const badge = (
    <Badge variant="secondary" className="text-[10px]">
      {label}
    </Badge>
  );
  if (!hint) return badge;
  return (
    <Tooltip>
      <TooltipTrigger asChild>{badge}</TooltipTrigger>
      <TooltipContent className="max-w-xs">{hint}</TooltipContent>
    </Tooltip>
  );
}
