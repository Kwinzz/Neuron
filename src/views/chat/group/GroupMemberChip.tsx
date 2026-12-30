import { memo, useState } from "react";
import { Clock, Crown, Moon, RotateCcw, Square, Sun, UserMinus } from "lucide-react";
import { cn } from "cn";
import type { GroupMember } from "@/bindings/GroupMember";
import { EffortPicker } from "@/components/chat/EffortPicker";
import { ModelPicker } from "@/components/chat/ModelPicker";
import { AgentLogo } from "@/components/ui/AgentLogo";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useNow } from "@/hooks/useNow";
import { t } from "@/i18n";
import { deviceOfThread } from "@/lib/deviceRouting";
import { formatCountdown } from "@/lib/format";
import { ipc, ipcErrorMessage } from "@/lib/ipc";
import { effectiveEffort, pickModelChoice } from "@/lib/modelEffort";
import { describeStatus, statusMeta, TONE_BG } from "@/lib/status";
import { useChat } from "@/stores/chat";
import { useLive } from "@/stores/live";
import { useDeviceProviders } from "@/stores/models";
import { useNav } from "@/stores/nav";
import { toast } from "@/stores/toast";
import { useSubscriptions } from "../chatQuotas";
import { resumeGroup } from "./groupActions";
import { isManuallyResting, isSameQuotaReset, isVisiblyResting, memberReset } from "./nonstopMeta";
import { restLabel, restTime } from "./restLabel";

/** Only subscribe to quotas while the popover offers timed rest. */
function RestUntilReset({ member, device, pending, onRest }: {
  member: GroupMember;
  device: string | null;
  pending: boolean;
  onRest: (until: number) => void;
}) {
  const [subscription] = useSubscriptions([member], device);
  const now = useNow(1000);
  const reset = memberReset(subscription?.windows ?? [], now);
  if (reset === null || isSameQuotaReset(member.rest, reset, now)) return null;
  return (
    <Button
      variant="outline"
      size="sm"
      className="h-auto min-h-7 whitespace-normal"
      disabled={pending}
      onClick={() => onRest(reset)}
    >
      <Clock />
      {t("chat.groupRestReset", { time: restTime(reset, now) })}
    </Button>
  );
}

/** A participant above the message box: its state at a glance; its model and « stop / retry » behind a click. */
export const GroupMemberChip = memo(function GroupMemberChip({
  member,
  threadId,
  isLead = false,
  canRest,
  canRemove,
}: {
  member: GroupMember;
  threadId: string;
  isLead?: boolean;
  canRest: boolean;
  canRemove: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const device = deviceOfThread(threadId);
  const providers = useDeviceProviders(device);
  const rest = member.rest ?? null;
  const now = useNow(rest?.until ? 15_000 : 0);
  const meta = statusMeta(member.status);
  const manual = isManuallyResting(rest, now);
  const visiblyResting = isVisiblyResting(rest, member.status, now);
  const hasRest = visiblyResting || manual;
  const status = visiblyResting && rest ? restLabel(rest.reason) : describeStatus(member.status, null);
  const restCountdown = hasRest && rest?.until && rest.until > now ? formatCountdown(rest.until - now) : null;
  const restClock = hasRest && rest?.until && rest.until > now ? restTime(rest.until, now) : null;

  const setRest = async (until: number | null) => {
    if (pending) return;
    setPending(true);
    try {
      await ipc.restGroupMember(threadId, member.threadId, until);
      setOpen(false);
    } catch (err) {
      toast({ tone: "danger", title: t("chat.settingNotApplied"), description: ipcErrorMessage(err) });
    } finally {
      setPending(false);
    }
  };

  const remove = async () => {
    if (pending) return;
    setPending(true);
    try {
      const updated = await ipc.removeGroupMember(threadId, member.threadId);
      useLive.getState().hydrate([updated]);
      void useNav.getState().load();
    } catch (err) {
      toast({ tone: "danger", title: t("chat.groupRemoveFailed"), description: ipcErrorMessage(err) });
    } finally {
      setPending(false);
    }
  };

  const change = (model: string | null, effort: string | null) => {
    const group = useLive.getState().threads[threadId];
    if (!group) return;
    ipc
      .updateThreadSettings(member.threadId, {
        model,
        effort,
        permissionMode: group.permissionMode,
        planAutoApprove: group.planAutoApprove,
      })
      .catch((err: unknown) =>
        toast({ tone: "danger", title: t("chat.settingNotApplied"), description: ipcErrorMessage(err) }),
      );
  };

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        setConfirming(false);
      }}
    >
      <PopoverTrigger asChild>
        <button
          type="button"
          title={
            visiblyResting && restCountdown
              ? `${member.handle} · ${status} (${t("chat.nonstopResumeIn", { time: restCountdown })})`
              : `${member.handle} · ${status}`
          }
          className={cn(
            "flex h-7 min-w-0 shrink-0 cursor-pointer items-center gap-1.5 rounded-md px-1.5 text-xs outline-none transition-colors duration-150 hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 data-[state=open]:bg-accent",
            meta.active ? "bg-accent/55 text-foreground" : "text-muted-foreground",
          )}
        >
          <AgentLogo agent={member.agent} size={13} className="shrink-0" />
          <span className="max-w-28 truncate max-sm:hidden">{member.handle}</span>
          {visiblyResting && rest ? (
            <span
              className={cn(
                "inline-flex shrink-0 items-center gap-0.5 font-mono text-[10px] tabular-nums",
                rest.reason === "quota" ? "text-warn" : rest.reason === "error" ? "text-destructive" : "text-muted-foreground",
              )}
              aria-hidden
            >
              {manual ? <Moon className="size-3 shrink-0" /> : <Clock className="size-3 shrink-0" />}
              {restCountdown && <span className="max-sm:hidden">{restCountdown}</span>}
            </span>
          ) : (
            <span
              className={cn(
                "size-1.5 shrink-0 rounded-full",
                TONE_BG[meta.tone],
                meta.active && "animate-pulse",
              )}
              aria-hidden
            />
          )}
          <span className="sr-only">
            {member.handle} · {status}
          </span>
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" side="top" className="max-h-[var(--radix-popover-content-available-height)] w-72 max-w-[calc(100vw-2rem)] overflow-y-auto">
        <div className="flex min-w-0 items-center gap-2 px-1">
          <AgentLogo agent={member.agent} size={16} className="shrink-0" />
          <span className="truncate font-medium">{member.handle}</span>
          {isLead && (
            <span className="inline-flex shrink-0 items-center text-muted-foreground" title={t("chat.groupLead")}>
              <Crown className="size-3.5" aria-hidden />
            </span>
          )}
          <span className="ml-auto shrink-0 text-xs text-muted-foreground">{status}</span>
        </div>
        {hasRest && rest && restCountdown && (
          <div
            className={cn(
              "flex items-center gap-1.5 rounded-md border px-2 py-1.5 text-xs tabular-nums",
              rest.reason === "quota"
                ? "border-warn/35 bg-warn/10 text-warn"
                : rest.reason === "error"
                  ? "border-destructive/35 bg-destructive/10 text-destructive"
                  : "bg-muted/40 text-muted-foreground",
            )}
          >
            <Clock className="size-3.5 shrink-0" aria-hidden />
            <span>
              {t("chat.nonstopResumeIn", { time: restCountdown })}
              {restClock ? ` (${t("chat.nonstopResumeAt", { time: restClock })})` : ""}
            </span>
          </div>
        )}
        <div className="flex min-w-0 items-center gap-1">
          <ModelPicker
            agent={member.agent}
            model={member.model}
            device={device}
            lockAgent
            onChange={(_, next) => {
              const { model, effort } = pickModelChoice(
                next,
                effectiveEffort(providers, member.agent, member.model, member.effort),
              );
              change(model, effort);
            }}
          />
          <EffortPicker
            agent={member.agent}
            model={member.model}
            effort={member.effort}
            device={device}
            className="h-7 gap-1.5 px-2 text-xs font-normal text-muted-foreground"
            onChange={(effort, model) => change(model, effort)}
          />
        </div>
        {(!manual || meta.active) && (
          <Button
            variant="outline"
            size="sm"
            disabled={pending}
            onClick={() => {
              setOpen(false);
              if (meta.active) void useChat.getState().stop(member.threadId);
              else void resumeGroup(threadId, member.threadId);
            }}
          >
            {meta.active ? <Square className="fill-current" /> : <RotateCcw />}
            <span className="truncate">{t(meta.active ? "chat.groupStopOne" : "chat.groupRestartOne", { name: member.handle })}</span>
          </Button>
        )}
        {canRest && (
          <div className="flex flex-col gap-1.5 border-t pt-2">
            {manual ? (
              <Button variant="outline" size="sm" disabled={pending} onClick={() => void setRest(null)}>
                <Sun /> {t("chat.groupWake")}
              </Button>
            ) : (
              <>
                <RestUntilReset member={member} device={device} pending={pending} onRest={setRest} />
                <Button variant="outline" size="sm" disabled={pending} onClick={() => void setRest(0)}>
                  <Moon /> {t("chat.groupRestManual")}
                </Button>
              </>
            )}
            <p className="text-xs wrap-anywhere text-muted-foreground">
              {t(hasRest && rest?.reason === "quota" ? "chat.groupQuotaRestHelp" : "chat.groupRestHelp", {
                name: member.handle,
              })}
            </p>
          </div>
        )}
        {canRemove && (
          <div className="flex flex-col gap-1.5 border-t pt-2">
            {confirming ? (
              <>
                <p className="text-xs wrap-anywhere text-muted-foreground">{t("chat.groupRemoveHelp")}</p>
                <Button variant="destructive" size="sm" disabled={pending} onClick={() => void remove()}>
                  <UserMinus />
                  <span className="truncate">{t("chat.groupRemoveConfirm", { name: member.handle })}</span>
                </Button>
              </>
            ) : (
              <Button
                variant="ghost"
                size="sm"
                className="text-destructive hover:text-destructive"
                disabled={pending}
                onClick={() => setConfirming(true)}
              >
                <UserMinus /> {t("chat.groupRemove")}
              </Button>
            )}
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
});
