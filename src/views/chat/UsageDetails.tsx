import { Fragment } from "react";
import type { AgentKind } from "@/bindings/AgentKind";
import type { GroupMember } from "@/bindings/GroupMember";
import { CostLabel } from "@/components/ui/CostLabel";
import { describeCost } from "@/components/ui/costDisplay";
import { Separator } from "@/components/ui/separator";
import { t } from "@/i18n";
import { formatTokens } from "@/lib/format";
import type { Subscription } from "./chatQuotas";
import { SubscriptionQuota } from "./SubscriptionQuota";

interface UsageDetailsProps {
  agent: AgentKind;
  members?: readonly GroupMember[];
  tokens: number;
  costUsd: number;
  subscriptions: readonly Subscription[];
  quotaLimit?: number | null;
}

/** Content of the header's consumption popover: this chat's tokens and cost, then the subscription quotas. */
export function UsageDetails({ agent, members, tokens, costUsd, subscriptions, quotaLimit }: UsageDetailsProps) {
  const costTitle = t(describeCost(agent, costUsd, tokens, members).tooltipKey);

  return (
    <div className="flex flex-col gap-3 text-sm">
      <section className="flex flex-col gap-1.5">
        <p className="text-xs font-medium text-muted-foreground">{t("chat.usageThisChat")}</p>
        <div className="flex items-center justify-between">
          <span className="text-muted-foreground">{t("chat.usageTokens")}</span>
          <span className="font-mono tabular-nums">{formatTokens(tokens)}</span>
        </div>
        <div className="flex items-center justify-between" title={costTitle}>
          <span className="text-muted-foreground">{t("chat.usageCost")}</span>
          <span className="font-mono tabular-nums">
            <CostLabel agent={agent} members={members} costUsd={costUsd} tokens={tokens} />
          </span>
        </div>
      </section>
      {subscriptions.map((quota) => (
        <Fragment key={quota.key}>
          <Separator />
          <SubscriptionQuota quota={quota} quotaLimit={quotaLimit} />
        </Fragment>
      ))}
    </div>
  );
}
