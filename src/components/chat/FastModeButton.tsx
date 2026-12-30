import { memo, useState } from "react";
import { Zap } from "lucide-react";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverDescription,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
} from "@/components/ui/popover";
import { t } from "@/i18n";
import { deviceOfThread } from "@/lib/deviceRouting";
import { fastModeStatus } from "@/lib/fastMode";
import { ipc, ipcErrorMessage } from "@/lib/ipc";
import { useLive } from "@/stores/live";
import { findModel, useDeviceProviders } from "@/stores/models";
import { toast } from "@/stores/toast";

const STATUS_TEXT = {
  off: "chat.fastOff",
  pending: "chat.fastPending",
  active: "chat.fastActive",
  standard: "chat.fastStandard",
  cooldown: "chat.fastCooldown",
  blocked: "chat.fastBlocked",
} as const;

/** Claude Code's fast mode in this chat: its real state, its price, on / off. Hidden when the model has none. */
export const FastModeButton = memo(function FastModeButton({ threadId }: { threadId: string }) {
  const agent = useLive((s) => s.threads[threadId]?.agent ?? null);
  const model = useLive((s) => s.threads[threadId]?.model ?? null);
  const isGroup = useLive((s) => (s.threads[threadId]?.group ?? null) !== null);
  const fastMode = useLive((s) => s.threads[threadId]?.fastMode ?? null);
  const providers = useDeviceProviders(deviceOfThread(threadId));
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  if (agent !== "claude_code" || isGroup || !fastMode) return null;
  if (!fastMode.enabled && !findModel(providers, agent, model)?.supportsFastMode) return null;

  const status = fastModeStatus(fastMode);
  const troubled = status === "standard" || status === "cooldown" || status === "blocked";

  const toggle = () => {
    setBusy(true);
    ipc
      .setFastMode(threadId, !fastMode.enabled)
      .then((summary) => {
        useLive.getState().hydrate([summary]);
        setOpen(false);
      })
      .catch((err: unknown) =>
        toast({ tone: "danger", title: t("chat.settingNotApplied"), description: ipcErrorMessage(err) }),
      )
      .finally(() => setBusy(false));
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          size="sm"
          className={cn(
            "h-7 shrink-0 gap-1.5 px-2 text-xs font-normal text-muted-foreground transition-colors duration-150 hover:text-foreground",
            (status === "active" || status === "pending") && "text-live hover:text-live",
            troubled && "text-warn hover:text-warn",
          )}
          title={`${t("chat.fastMode")} · ${t(STATUS_TEXT[status])}`}
          aria-label={`${t("chat.fastMode")} · ${t(STATUS_TEXT[status])}`}
        >
          <Zap className={cn("size-3.5", status === "active" && "fill-current")} />
          {fastMode.enabled && <span className="in-[[data-fit~='2']]:hidden">{t("chat.fastShort")}</span>}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-80 max-w-[calc(100vw-2rem)]">
        <PopoverHeader>
          <PopoverTitle>{t("chat.fastMode")}</PopoverTitle>
          <PopoverDescription className={cn("text-xs", troubled && "text-warn")}>
            {t(STATUS_TEXT[status])}
          </PopoverDescription>
        </PopoverHeader>
        <p className="text-xs text-muted-foreground">{t("chat.fastPrice")}</p>
        <Button size="sm" variant={fastMode.enabled ? "outline" : "default"} disabled={busy} onClick={toggle}>
          {t(busy ? "chat.fastChecking" : fastMode.enabled ? "chat.fastTurnOff" : "chat.fastTurnOn")}
        </Button>
      </PopoverContent>
    </Popover>
  );
});
