import { cn } from "cn";
import { useNow } from "@/hooks/useNow";
import { locale, t } from "@/i18n";
import { agentMeta } from "@/lib/agents";
import { formatCountdown, formatPercent, formatRelative } from "@/lib/format";
import { quotaLabel, quotaTone, type Subscription } from "./chatQuotas";
import { normalizeQuotaPct, normalizeQuotaRatio } from "./group/nonstopMeta";

/** One subscription in detail: each window, how full it is, when it resets, and optional 24/7 limit marker. */
export function SubscriptionQuota({
  quota,
  quotaLimit,
}: {
  quota: Subscription;
  /** Optional 24/7 quota ceiling (ratio 0..1 or percentage 1..100). */
  quotaLimit?: number | null;
}) {
  const now = useNow(60_000);
  const { agent, windows, reportedAt } = quota;
  const limitRatio = normalizeQuotaRatio(quotaLimit);
  const limitPct = limitRatio !== null ? normalizeQuotaPct(limitRatio) : null;
  return (
    <section className="flex flex-col gap-2.5 text-sm" aria-label={t("chat.usageSubscription", { agent: agentMeta(agent).label })}>
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-medium text-muted-foreground">
          {t("chat.usageSubscription", { agent: agentMeta(agent).label })}
          {windows[0]?.group ? ` · ${windows[0].group}` : ""}
        </p>
        {limitPct !== null && (
          <span className="shrink-0 font-mono text-[11px] tabular-nums text-muted-foreground">
            {t("chat.nonstopQuotaLimitMarker", { n: limitPct })}
          </span>
        )}
      </div>
      {windows.length === 0 && <p className="text-xs text-muted-foreground">{t("chat.quotaUnknown")}</p>}
      {windows.map((w) => {
        const resetClock =
          w.resetsAt != null && w.resetsAt > now
            ? new Date(w.resetsAt).toLocaleTimeString(locale(), { hour: "2-digit", minute: "2-digit" })
            : null;
        return (
          <div key={w.window} className="flex flex-col gap-1">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span>{quotaLabel(w.window)}</span>
              <span className="font-mono tabular-nums">{formatPercent(w.utilization)}</span>
            </div>
            <div className="relative h-1.5 rounded-full bg-muted" aria-hidden>
              <div
                className={cn("absolute inset-y-0 left-0 rounded-full", quotaTone(w.utilization, limitRatio))}
                style={{ width: `${Math.min(100, w.utilization * 100)}%` }}
              />
              {limitRatio !== null && limitRatio < 1 && (
                <span
                  className="absolute -inset-y-0.5 w-0.5 -translate-x-1/2 rounded-full bg-foreground/85"
                  style={{ left: `${limitRatio * 100}%` }}
                  title={t("chat.nonstopQuotaLimitMarker", { n: limitPct ?? 95 })}
                />
              )}
            </div>
            {w.resetsAt != null && w.resetsAt > now && (
              <span className="text-xs text-muted-foreground tabular-nums">
                {t("chat.usageResetIn", { time: formatCountdown(w.resetsAt - now) })}
                {resetClock ? ` · ${t("chat.nonstopQuotaResetAt", { time: resetClock })}` : ""}
              </span>
            )}
          </div>
        );
      })}
      {reportedAt > 0 && (
        <p className="text-xs text-muted-foreground">{t("chat.usageUpdated", { time: formatRelative(reportedAt, now) })}</p>
      )}
    </section>
  );
}
