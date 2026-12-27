import { type KeyboardEvent, memo, useEffect, useRef, useState } from "react";
import { AlertTriangle, Check, Clock, Infinity as Loop, Pause, Pencil, Play, Square, X } from "lucide-react";
import { cn } from "cn";
import type { GroupMember } from "@/bindings/GroupMember";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { useNow } from "@/hooks/useNow";
import { t } from "@/i18n";
import { formatCountdown, formatElapsed } from "@/lib/format";
import { ipc, ipcErrorMessage } from "@/lib/ipc";
import { permissionLabel } from "@/lib/models";
import { useLive } from "@/stores/live";
import { toast } from "@/stores/toast";
import {
  computeNonstopBannerStatus,
  needsNonstopPermissionWarning,
  normalizeQuotaPct,
  type NonstopLike,
  QUOTA_LIMIT_CHOICES,
} from "./nonstopMeta";
import { restTime } from "./restLabel";

interface GroupNonstopBarProps {
  threadId: string;
  nonstop: NonstopLike;
  members: readonly GroupMember[];
  permissionMode: string | null;
}

/** 24/7 mode control banner: live status, uptime, Pause / Resume / Stop, quota cap, editable goal, approval warning. */
export const GroupNonstopBar = memo(function GroupNonstopBar({
  threadId,
  nonstop,
  members,
  permissionMode,
}: GroupNonstopBarProps) {
  const now = useNow(15_000);
  const [busy, setBusy] = useState(false);
  const [editingGoal, setEditingGoal] = useState(false);
  const [goalDraft, setGoalDraft] = useState(nonstop.goal);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!editingGoal) setGoalDraft(nonstop.goal);
  }, [nonstop.goal, editingGoal]);

  useEffect(() => {
    if (editingGoal) {
      inputRef.current?.focus();
      inputRef.current?.select();
    }
  }, [editingGoal]);

  const status = computeNonstopBannerStatus(nonstop, members, now);
  const limitPct = normalizeQuotaPct(nonstop.quotaLimit);
  const showPermWarn = !nonstop.paused && needsNonstopPermissionWarning(permissionMode);

  const updateNonstop = async (patch: {
    mode: "on" | "paused" | "off";
    goal?: string | null;
    quotaLimit?: number | null;
  }) => {
    if (busy) return;
    setBusy(true);
    try {
      const updated = await ipc.setGroupNonstop(threadId, patch);
      useLive.getState().hydrate([updated]);
    } catch (err) {
      toast({
        tone: "danger",
        title: t("chat.nonstopUpdateFailed"),
        description: ipcErrorMessage(err),
      });
    } finally {
      setBusy(false);
    }
  };

  const saveGoal = async () => {
    const trimmed = goalDraft.trim();
    setEditingGoal(false);
    if (!trimmed || trimmed === nonstop.goal) return;
    await updateNonstop({
      mode: nonstop.paused ? "paused" : "on",
      goal: trimmed,
      quotaLimit: limitPct,
    });
  };

  const onGoalKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing) return;
    if (e.key === "Enter") {
      e.preventDefault();
      void saveGoal();
    } else if (e.key === "Escape") {
      e.preventDefault();
      setGoalDraft(nonstop.goal);
      setEditingGoal(false);
    }
  };

  const switchToAuto = async () => {
    const thread = useLive.getState().threads[threadId];
    if (!thread || busy) return;
    setBusy(true);
    try {
      const updated = await ipc.updateThreadSettings(threadId, {
        model: thread.model,
        effort: thread.effort,
        permissionMode: "auto",
        planAutoApprove: false,
      });
      useLive.getState().hydrate([updated]);
    } catch (err) {
      toast({
        tone: "danger",
        title: t("chat.settingNotApplied"),
        description: ipcErrorMessage(err),
      });
    } finally {
      setBusy(false);
    }
  };

  const quotaUntilClock =
    status.kind === "waiting_quota" && status.until !== null ? restTime(status.until, now) : null;
  const quotaUntilCountdown =
    status.kind === "waiting_quota" && status.until !== null && status.until > now
      ? formatCountdown(status.until - now)
      : null;
  const sinceDuration = nonstop.since > 0 && now >= nonstop.since ? formatElapsed(now - nonstop.since) : null;

  return (
    <div
      className={cn(
        "mb-1.5 flex min-w-0 flex-col gap-1.5 rounded-xl border bg-card px-2.5 py-2 text-xs",
        status.kind === "working" && "border-live/35",
        status.kind === "waiting_quota" && "border-warn/40",
      )}
    >
      <div className="flex min-w-0 flex-wrap items-center gap-1.5">
        <span
          className={cn(
            "inline-flex items-center gap-1.5 font-medium",
            status.kind === "working" && "text-live",
            status.kind === "waiting_quota" && "text-warn",
            status.kind === "paused" && "text-muted-foreground",
          )}
        >
          {status.kind === "working" ? (
            <span className="size-1.5 shrink-0 rounded-full bg-live animate-pulse" aria-hidden />
          ) : status.kind === "waiting_quota" ? (
            <Clock className="size-3.5 shrink-0" aria-hidden />
          ) : (
            <Loop className="size-3.5 shrink-0" aria-hidden />
          )}
          <span>
            {status.kind === "paused"
              ? t("chat.nonstopStatusPaused")
              : status.kind === "waiting_quota"
                ? quotaUntilClock
                  ? t("chat.nonstopStatusWaitingQuota", { time: quotaUntilClock })
                  : t("chat.nonstopStatusWaitingQuotaShort")
                : t("chat.nonstopStatusWorking")}
          </span>
        </span>

        {quotaUntilCountdown && (
          <span className="font-mono text-[11px] tabular-nums text-warn">({quotaUntilCountdown})</span>
        )}
        {sinceDuration && (
          <span className="text-muted-foreground tabular-nums">
            · {t("chat.nonstopSince", { time: sinceDuration })}
          </span>
        )}

        <div className="ml-auto flex shrink-0 flex-wrap items-center gap-1">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="xs"
                disabled={busy}
                className="h-6 px-1.5 font-mono text-[11px] tabular-nums text-muted-foreground hover:text-foreground"
                title={t("chat.nonstopQuotaLimit")}
              >
                {t("chat.nonstopQuotaLimitMarker", { n: limitPct })}
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-44">
              <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">
                {t("chat.nonstopQuotaLimit")}
              </DropdownMenuLabel>
              <DropdownMenuRadioGroup
                value={String(limitPct)}
                onValueChange={(v) =>
                  void updateNonstop({
                    mode: nonstop.paused ? "paused" : "on",
                    quotaLimit: Number(v),
                  })
                }
              >
                {QUOTA_LIMIT_CHOICES.map((pct) => (
                  <DropdownMenuRadioItem key={pct} value={String(pct)}>
                    {t("chat.nonstopQuotaLimitOption", { n: pct })}
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
            </DropdownMenuContent>
          </DropdownMenu>

          {nonstop.paused ? (
            <Button
              type="button"
              size="xs"
              disabled={busy}
              className="h-6 gap-1 px-2"
              onClick={() => void updateNonstop({ mode: "on" })}
            >
              <Play className="size-3 fill-current" aria-hidden />
              <span>{t("chat.nonstopResume")}</span>
            </Button>
          ) : (
            <Button
              type="button"
              variant="outline"
              size="xs"
              disabled={busy}
              className="h-6 gap-1 px-2"
              onClick={() => void updateNonstop({ mode: "paused" })}
            >
              <Pause className="size-3" aria-hidden />
              <span>{t("chat.nonstopPause")}</span>
            </Button>
          )}

          <Button
            type="button"
            variant="ghost"
            size="xs"
            disabled={busy}
            className="h-6 gap-1 px-2 text-muted-foreground hover:text-destructive"
            onClick={() => void updateNonstop({ mode: "off" })}
            aria-label={t("chat.nonstopStop")}
            title={t("chat.nonstopStop")}
          >
            <Square className="size-3 fill-current" aria-hidden />
            <span className="max-sm:hidden">{t("chat.nonstopStop")}</span>
          </Button>
        </div>
      </div>

      {/* Inline editable goal */}
      <div className="flex min-w-0 items-center gap-1.5">
        <span className="shrink-0 text-muted-foreground">{t("chat.nonstopGoalLabel")} :</span>
        {editingGoal ? (
          <div className="flex min-w-0 flex-1 items-center gap-1">
            <Input
              ref={inputRef}
              type="text"
              value={goalDraft}
              onChange={(e) => setGoalDraft(e.target.value)}
              onKeyDown={onGoalKeyDown}
              aria-label={t("chat.nonstopGoalLabel")}
              className="h-6 min-w-0 flex-1 px-2 text-xs"
            />
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              className="size-6 shrink-0 text-ok"
              aria-label={t("chat.nonstopGoalSave")}
              onClick={() => void saveGoal()}
            >
              <Check className="size-3.5" aria-hidden />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              className="size-6 shrink-0 text-muted-foreground"
              aria-label={t("common.cancel")}
              onClick={() => {
                setGoalDraft(nonstop.goal);
                setEditingGoal(false);
              }}
            >
              <X className="size-3.5" aria-hidden />
            </Button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setEditingGoal(true)}
            title={t("chat.nonstopGoalEdit")}
            className="group flex min-w-0 flex-1 cursor-pointer items-center gap-1 rounded-sm text-left text-foreground/90 outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50"
          >
            <span className="min-w-0 truncate">{nonstop.goal || t("chat.nonstopGoalEmpty")}</span>
            <Pencil
              className="size-3 shrink-0 text-muted-foreground opacity-60 transition-opacity group-hover:opacity-100"
              aria-hidden
            />
          </button>
        )}
      </div>

      {showPermWarn && permissionMode && (
        <div className="flex min-w-0 flex-wrap items-center justify-between gap-2 rounded-lg border border-warn/35 bg-warn/10 px-2.5 py-1.5 text-[11px] text-warn">
          <span className="flex min-w-0 items-center gap-1.5">
            <AlertTriangle className="size-3.5 shrink-0" aria-hidden />
            <span className="min-w-0">
              {t("chat.nonstopPermissionWarn", { mode: permissionLabel(permissionMode) })}
            </span>
          </span>
          <Button
            type="button"
            variant="outline"
            size="xs"
            disabled={busy}
            className="h-6 shrink-0 border-warn/40 bg-transparent px-2 text-[11px] text-foreground hover:bg-warn/15"
            onClick={() => void switchToAuto()}
          >
            {t("chat.nonstopSwitchAuto")}
          </Button>
        </div>
      )}
    </div>
  );
});
