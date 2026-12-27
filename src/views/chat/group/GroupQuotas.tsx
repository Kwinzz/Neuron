import { memo } from "react";
import { cn } from "cn";
import type { GroupMember } from "@/bindings/GroupMember";
import { AgentLogo } from "@/components/ui/AgentLogo";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { locale, t } from "@/i18n";
import { agentMeta } from "@/lib/agents";
import { formatPercent } from "@/lib/format";
import { quotaLabel, quotaShortLabel, quotaTone, useSubscriptions } from "../chatQuotas";
import { SubscriptionQuota } from "../SubscriptionQuota";
import { normalizeQuotaRatio, resetFormat } from "./nonstopMeta";

/** How much of each subscription the group uses is gone (two agents on the same subscription share one entry). */
export const GroupQuotas = memo(function GroupQuotas({
  members,
  device,
  quotaLimit,
}: {
  members: readonly GroupMember[];
  device: string | null;
  /** Optional 24/7 quota limit (ratio 0..1 or percentage 1..100) marked on each bar. */
  quotaLimit?: number | null;
}) {
  const subscriptions = useSubscriptions(members, device);
  const limitRatio = normalizeQuotaRatio(quotaLimit);
  const warnAt = limitRatio !== null ? Math.max(0.5, limitRatio - 0.15) : 0.7;
  const dangerAt = limitRatio ?? 0.9;

  return (
    <div className="flex min-w-0 flex-wrap items-center gap-x-1 gap-y-0.5">
      {subscriptions.map((quota) => (
        <Popover key={quota.key}>
          <PopoverTrigger asChild>
            <button
              type="button"
              aria-label={[
                t("chat.usageSubscription", { agent: agentMeta(quota.agent).label }),
                ...quota.windows.map((w) => `${quotaLabel(w.window)} ${formatPercent(w.utilization)}`),
              ].join(" · ")}
              className="flex h-6 shrink-0 cursor-pointer items-center gap-2 rounded-md px-1.5 text-xs text-muted-foreground tabular-nums outline-none transition-colors duration-150 hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 data-[state=open]:bg-accent"
            >
              <AgentLogo agent={quota.agent} size={12} className="shrink-0" />
              {quota.windows.length === 0 && <span>{t("chat.quotaNone")}</span>}
              {quota.windows.slice(0, 2).map((w) => {
                const now = Date.now();
                const resetTime =
                  limitRatio !== null && w.resetsAt != null && w.resetsAt > now
                    ? new Date(w.resetsAt).toLocaleString(locale(), resetFormat(w.resetsAt, now))
                    : null;
                return (
                  <span key={w.window} className="flex items-center gap-1">
                    <span>{quotaShortLabel(w.window)}</span>
                    <span className="relative hidden h-1.5 w-10 rounded-full bg-muted @md:block" aria-hidden>
                      <span
                        className={cn("absolute inset-y-0 left-0 rounded-full", quotaTone(w.utilization, limitRatio))}
                        style={{ width: `${Math.min(100, w.utilization * 100)}%` }}
                      />
                      {limitRatio !== null && limitRatio < 1 && (
                        <span
                          className="absolute -inset-y-0.5 w-0.5 -translate-x-1/2 rounded-full bg-foreground/85"
                          style={{ left: `${limitRatio * 100}%` }}
                        />
                      )}
                    </span>
                    <span
                      className={cn(
                        w.utilization >= dangerAt ? "text-destructive" : w.utilization >= warnAt ? "text-warn" : "text-foreground",
                      )}
                    >
                      {formatPercent(w.utilization)}
                    </span>
                    {resetTime && (
                      <span className="hidden text-[10px] text-muted-foreground @lg:inline">
                        ({resetTime})
                      </span>
                    )}
                  </span>
                );
              })}
            </button>
          </PopoverTrigger>
          <PopoverContent align="start" side="top" className="w-72 max-w-[calc(100vw-2rem)]">
            <SubscriptionQuota quota={quota} quotaLimit={quotaLimit} />
          </PopoverContent>
        </Popover>
      ))}
    </div>
  );
});
