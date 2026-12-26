import { type KeyboardEvent, useEffect, useRef, useState } from "react";
import { AlertTriangle, Infinity as Loop } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { t } from "@/i18n";
import { ipc, ipcErrorMessage } from "@/lib/ipc";
import { permissionLabel } from "@/lib/models";
import { useChat } from "@/stores/chat";
import { useLive } from "@/stores/live";
import { useNav } from "@/stores/nav";
import { toast } from "@/stores/toast";
import {
  DEFAULT_QUOTA_LIMIT_PCT,
  needsNonstopPermissionWarning,
  normalizeQuotaPct,
  QUOTA_LIMIT_CHOICES,
} from "./nonstopMeta";

interface StartNonstopDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  threadId: string;
  /** True when enabling 24/7 mode on a single chat (converts it into a 1-member group with new item ids). */
  convertingSingle?: boolean;
}

/** Find the latest non-empty user message in a loaded thread to prefill the 24/7 goal. */
function lastUserMessage(threadId: string): string {
  const items = useChat.getState().threads[threadId]?.items;
  if (!items) return "";
  for (let i = items.length - 1; i >= 0; i--) {
    const item = items[i];
    if (item && item.kind === "user") {
      const trimmed = item.text.trim();
      if (trimmed) return trimmed;
    }
  }
  return "";
}

/** Configure goal, quota cap and permissions before launching 24/7 mode on an existing chat or group. */
export function StartNonstopDialog({
  open,
  onOpenChange,
  threadId,
  convertingSingle = false,
}: StartNonstopDialogProps) {
  const live = useLive((s) => s.threads[threadId]);
  const [goal, setGoal] = useState("");
  const [quotaLimit, setQuotaLimit] = useState<number>(DEFAULT_QUOTA_LIMIT_PCT);
  const [busy, setBusy] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    const thread = useLive.getState().threads[threadId];
    const existing = thread?.group?.nonstop ?? null;
    const prefill = existing?.goal.trim() || lastUserMessage(threadId);
    setGoal(prefill);
    setQuotaLimit(existing ? normalizeQuotaPct(existing.quotaLimit) : DEFAULT_QUOTA_LIMIT_PCT);
    setBusy(false);
    requestAnimationFrame(() => {
      inputRef.current?.focus();
      inputRef.current?.select();
    });
  }, [open, threadId]);

  const permissionMode = live?.permissionMode ?? null;
  const showPermWarn = needsNonstopPermissionWarning(permissionMode);
  const canSubmit = !busy && goal.trim().length > 0;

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

  const confirm = async () => {
    const trimmed = goal.trim();
    if (!trimmed || busy) return;
    setBusy(true);
    try {
      const updated = await ipc.setGroupNonstop(threadId, {
        mode: "on",
        goal: trimmed,
        quotaLimit,
      });
      useLive.getState().hydrate([updated]);
      if (convertingSingle) {
        useChat.getState().forget(threadId);
        void useChat.getState().load(threadId, true);
        void useNav.getState().load();
      }
      onOpenChange(false);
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

  const onGoalKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing) return;
    if (e.key === "Enter") {
      e.preventDefault();
      if (canSubmit) void confirm();
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Loop className="size-4 text-live" aria-hidden />
            {t("chat.nonstopStartTitle")}
          </DialogTitle>
          <DialogDescription>{t("chat.nonstopHint")}</DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-3">
          <div className="flex flex-col gap-1.5">
            <label htmlFor="start-nonstop-goal" className="text-xs font-medium text-foreground">
              {t("chat.nonstopGoalLabel")}
            </label>
            <Input
              id="start-nonstop-goal"
              ref={inputRef}
              type="text"
              value={goal}
              onChange={(e) => setGoal(e.target.value)}
              onKeyDown={onGoalKeyDown}
              placeholder={t("chat.nonstopStartGoalPlaceholder")}
              className="h-9 text-sm"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-medium text-foreground">{t("chat.nonstopQuotaLimit")}</span>
            <div className="flex flex-wrap items-center gap-1" role="group" aria-label={t("chat.nonstopQuotaLimit")}>
              {QUOTA_LIMIT_CHOICES.map((pct) => (
                <Button
                  key={pct}
                  type="button"
                  size="xs"
                  variant={quotaLimit === pct ? "default" : "outline"}
                  aria-pressed={quotaLimit === pct}
                  className="h-6 px-2 font-mono text-[11px] tabular-nums"
                  onClick={() => setQuotaLimit(pct)}
                >
                  {t("chat.nonstopQuotaLimitOption", { n: pct })}
                </Button>
              ))}
            </div>
          </div>

          {showPermWarn && permissionMode && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-warn/35 bg-warn/10 px-2.5 py-2 text-xs text-warn">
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

        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>
            {t("common.cancel")}
          </Button>
          <Button type="button" disabled={!canSubmit} onClick={() => void confirm()}>
            <Loop className="size-3.5" aria-hidden />
            {t("chat.nonstopStartAction")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
