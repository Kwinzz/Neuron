import { useEffect, useRef, useState } from "react";
import { Activity, Check, Copy, FileCode2, Globe, KeyRound, Loader2, Terminal, Trash2 } from "lucide-react";
import { cn } from "cn";
import type { McpHealthResult } from "@/bindings/McpHealthResult";
import type { McpServerEntry } from "@/bindings/McpServerEntry";
import { AgentLogo } from "@/components/ui/AgentLogo";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { t } from "@/i18n";
import { agentMeta } from "@/lib/agents";
import { SettingSwitch } from "@/views/settings/SettingSwitch";
import { formatTransport, scopeLabel } from "./extensionMeta";

/** One MCP server: status, scope, transport, opt-in health check and management actions. */
export function McpRow({
  entry,
  canManage,
  toggling,
  checkingHealth,
  health,
  onOpenPath,
  onToggle,
  onCheckHealth,
  onRemove,
}: {
  entry: McpServerEntry;
  canManage: boolean;
  toggling: boolean;
  checkingHealth: boolean;
  health: McpHealthResult | null;
  onOpenPath: (path: string) => void;
  onToggle: (entry: McpServerEntry, nextEnabled: boolean) => void;
  onCheckHealth: (entry: McpServerEntry) => void;
  onRemove: (entry: McpServerEntry) => void;
}) {
  const [copied, setCopied] = useState(false);
  const timerRef = useRef<number | null>(null);
  const tr = formatTransport(entry.transport);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    };
  }, []);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(tr.detail);
      setCopied(true);
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
      timerRef.current = window.setTimeout(() => {
        timerRef.current = null;
        setCopied(false);
      }, 1500);
    } catch {
      /* ignore clipboard error */
    }
  };

  const dimmed = entry.overriddenBy !== null || entry.enabled === false;
  const isOn = entry.enabled === true;

  return (
    <li className={cn("flex min-w-0 flex-col gap-2 px-3 py-2.5", dimmed && "opacity-75")}>
      <div className="flex min-w-0 items-start justify-between gap-2">
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
          <Tooltip>
            <TooltipTrigger asChild>
              <span className="inline-flex shrink-0 items-center">
                <AgentLogo agent={entry.agent} size={15} />
              </span>
            </TooltipTrigger>
            <TooltipContent>{agentMeta(entry.agent).label}</TooltipContent>
          </Tooltip>

          <code className="truncate font-mono text-sm font-medium text-foreground">{entry.name}</code>

          <McpStatusBadge enabled={entry.enabled} reason={entry.disabledReason} />

          {entry.managedByNeuron ? (
            <Tooltip>
              <TooltipTrigger asChild>
                <Badge variant="secondary" className="text-[10px]">
                  {t("extensions.managedByNeuron")}
                </Badge>
              </TooltipTrigger>
              <TooltipContent className="max-w-xs">{t("extensions.managedByNeuronHint")}</TooltipContent>
            </Tooltip>
          ) : (
            <Badge variant="outline" className="text-[10px]">
              {entry.pluginName
                ? t("extensions.pluginLabel", { name: entry.pluginName })
                : scopeLabel(entry.scope)}
            </Badge>
          )}

          {entry.overriddenBy && (
            <Badge variant="outline" className="border-warn/40 text-[10px] text-warn">
              {t("extensions.overriddenBy", { scope: scopeLabel(entry.overriddenBy) })}
            </Badge>
          )}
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
                    aria-label={t(isOn ? "extensions.toggleDisable" : "extensions.toggleEnable", {
                      name: entry.name,
                    })}
                  />
                </span>
              </TooltipTrigger>
              <TooltipContent>
                {t(isOn ? "extensions.toggleDisable" : "extensions.toggleEnable", { name: entry.name })}
              </TooltipContent>
            </Tooltip>
          )}

          {canManage && entry.canCheckHealth && (
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  className="size-7 text-muted-foreground"
                  disabled={checkingHealth}
                  aria-label={t("extensions.checkHealth")}
                  onClick={() => onCheckHealth(entry)}
                >
                  {checkingHealth ? (
                    <Loader2 className="size-3.5 animate-spin" aria-hidden />
                  ) : (
                    <Activity className="size-3.5" aria-hidden />
                  )}
                </Button>
              </TooltipTrigger>
              <TooltipContent>
                {checkingHealth ? t("extensions.checkingHealth") : t("extensions.checkHealth")}
              </TooltipContent>
            </Tooltip>
          )}

          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                className="size-7 text-muted-foreground"
                aria-label={tr.isUrl ? t("extensions.copyUrl") : t("extensions.copyCommand")}
                onClick={() => void handleCopy()}
              >
                {copied ? <Check className="size-3.5 text-ok" aria-hidden /> : <Copy className="size-3.5" aria-hidden />}
              </Button>
            </TooltipTrigger>
            <TooltipContent>
              {copied ? t("extensions.copied") : tr.isUrl ? t("extensions.copyUrl") : t("extensions.copyCommand")}
            </TooltipContent>
          </Tooltip>

          {canManage && entry.sourcePath && (
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  className="size-7 text-muted-foreground"
                  aria-label={t("extensions.openConfig")}
                  onClick={() => onOpenPath(entry.sourcePath!)}
                >
                  <FileCode2 className="size-3.5" aria-hidden />
                </Button>
              </TooltipTrigger>
              <TooltipContent>{entry.sourcePath}</TooltipContent>
            </Tooltip>
          )}

          {canManage && entry.canRemove && (
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  className="size-7 text-muted-foreground hover:text-destructive"
                  aria-label={t("extensions.removeMcpAria", { name: entry.name })}
                  onClick={() => onRemove(entry)}
                >
                  <Trash2 className="size-3.5" aria-hidden />
                </Button>
              </TooltipTrigger>
              <TooltipContent>{t("extensions.removeMcpAria", { name: entry.name })}</TooltipContent>
            </Tooltip>
          )}
        </div>
      </div>

      {/* Command or URL */}
      <div className="flex min-w-0 items-center gap-2 pl-5">
        <Badge variant="secondary" className="shrink-0 gap-1 font-mono text-[10px] uppercase">
          {tr.isUrl ? <Globe className="size-2.5" aria-hidden /> : <Terminal className="size-2.5" aria-hidden />}
          <span>{tr.badge}</span>
        </Badge>
        <code className="min-w-0 flex-1 truncate font-mono text-xs text-muted-foreground" title={tr.detail}>
          {tr.detail}
        </code>
      </div>

      {/* Opt-in health result */}
      {health && <HealthLine result={health} />}

      {/* Env & header key names only */}
      {(entry.envKeys.length > 0 || entry.headerKeys.length > 0) && (
        <div className="flex flex-wrap items-center gap-1.5 pl-5">
          {entry.envKeys.map((key) => (
            <Tooltip key={`env:${key}`}>
              <TooltipTrigger asChild>
                <Badge variant="outline" className="gap-1 font-mono text-[10px] text-muted-foreground">
                  <KeyRound className="size-2.5" aria-hidden />
                  <span>{key}</span>
                </Badge>
              </TooltipTrigger>
              <TooltipContent>{t("extensions.envKeysTitle")}</TooltipContent>
            </Tooltip>
          ))}
          {entry.headerKeys.map((key) => (
            <Tooltip key={`hdr:${key}`}>
              <TooltipTrigger asChild>
                <Badge variant="outline" className="gap-1 font-mono text-[10px] text-muted-foreground">
                  <KeyRound className="size-2.5" aria-hidden />
                  <span>{key}</span>
                </Badge>
              </TooltipTrigger>
              <TooltipContent>{t("extensions.headerKeysTitle")}</TooltipContent>
            </Tooltip>
          ))}
        </div>
      )}
    </li>
  );
}

function HealthLine({ result }: { result: McpHealthResult }) {
  const toneClass =
    result.status === "ok"
      ? "border-ok/30 bg-ok/10 text-ok"
      : result.status === "pending"
        ? "border-warn/30 bg-warn/10 text-warn"
        : result.status === "error"
          ? "border-destructive/30 bg-destructive/10 text-destructive"
          : "border-border bg-muted/40 text-muted-foreground";

  const label =
    result.status === "ok"
      ? t("extensions.healthOk")
      : result.status === "pending"
        ? t("extensions.healthPending")
        : result.status === "disabled"
          ? t("extensions.healthDisabled")
          : result.status === "error"
            ? t("extensions.healthError")
            : t("extensions.healthUnknown");

  return (
    <div className="flex min-w-0 items-center gap-2 pl-5">
      <div
        className={cn(
          "flex min-w-0 flex-1 items-center gap-2 rounded-md border px-2 py-1 text-[11px]",
          toneClass,
        )}
      >
        <span className="shrink-0 font-medium">{label}</span>
        <span className="min-w-0 flex-1 truncate" title={result.summary}>
          {result.summary}
        </span>
        <span className="shrink-0 font-mono text-[10px] tabular-nums opacity-80">{result.latencyMs} ms</span>
      </div>
    </div>
  );
}

function McpStatusBadge({ enabled, reason }: { enabled: boolean | null; reason: string | null }) {
  if (enabled === true) {
    return (
      <Badge variant="outline" className="gap-1 text-[10px]">
        <span className="size-1.5 rounded-full bg-ok" aria-hidden />
        <span>{t("extensions.statusEnabled")}</span>
      </Badge>
    );
  }
  if (enabled === false) {
    const badge = (
      <Badge variant="outline" className="gap-1 text-[10px] text-muted-foreground">
        <span className="size-1.5 rounded-full bg-muted-foreground/60" aria-hidden />
        <span>{t("extensions.statusDisabled")}</span>
      </Badge>
    );
    if (!reason) return badge;
    return (
      <Tooltip>
        <TooltipTrigger asChild>{badge}</TooltipTrigger>
        <TooltipContent>{reason}</TooltipContent>
      </Tooltip>
    );
  }
  return (
    <Badge variant="outline" className="gap-1 border-warn/40 text-[10px] text-warn">
      <span className="size-1.5 rounded-full bg-warn" aria-hidden />
      <span>{t("extensions.statusPending")}</span>
    </Badge>
  );
}
