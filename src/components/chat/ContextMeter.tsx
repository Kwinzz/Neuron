import { memo } from "react";
import { cn } from "cn";
import type { AgentKind } from "@/bindings/AgentKind";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { t } from "@/i18n";
import { deviceOfThread } from "@/lib/deviceRouting";
import { formatInteger, formatPercent, formatRelative, formatTokens } from "@/lib/format";
import { useLive } from "@/stores/live";
import { findModel, useDeviceProviders } from "@/stores/models";

const WARN_PERCENT = 80;
const DANGER_PERCENT = 92;
const RING_RADIUS = 6;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

interface ContextMeterProps {
  usedTokens: number | null;
  windowTokens: number | null;
  compactPercent: number | null;
  compactedAt: number | null;
  agent: AgentKind;
  model: string | null;
  device: string | null;
  side?: "top" | "bottom";
  className?: string;
}

/**
 * Icon-only context-window progress ring in the composer, with full token / window / compaction details on hover.
 * Hidden before the chat has received any context usage reading.
 */
export const ContextMeter = memo(function ContextMeter({
  usedTokens,
  windowTokens,
  compactPercent,
  compactedAt,
  agent,
  model,
  device,
  side = "top",
  className,
}: ContextMeterProps) {
  const providers = useDeviceProviders(device);

  if (usedTokens === null) return null;

  const hasWindow = windowTokens !== null && windowTokens > 0;
  const ratio = hasWindow ? Math.min(1, Math.max(0, usedTokens / windowTokens)) : null;
  const percent = ratio !== null ? ratio * 100 : null;
  const toneClass =
    percent !== null && percent >= DANGER_PERCENT
      ? "text-destructive"
      : percent !== null && percent >= WARN_PERCENT
        ? "text-warn"
        : "text-muted-foreground hover:text-foreground";

  const label =
    hasWindow && ratio !== null
      ? t("chat.contextMeter", {
          percent: formatPercent(ratio),
          used: formatTokens(usedTokens),
          window: formatTokens(windowTokens),
        })
      : t("chat.contextMeterUnknown", { used: formatTokens(usedTokens) });

  const modelLabel = findModel(providers, agent, model)?.label ?? model;

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span
          tabIndex={0}
          role="status"
          aria-label={t("chat.contextMeterAria", { label })}
          onClick={(e) => e.stopPropagation()}
          className={cn(
            "inline-flex size-7 shrink-0 items-center justify-center rounded-full outline-none",
            "transition-colors duration-150 hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring/50",
            toneClass,
            className,
          )}
        >
          <ContextRing ratio={ratio} size={16} />
        </span>
      </TooltipTrigger>
      <TooltipContent side={side} sideOffset={8} className="max-w-xs flex-col items-start gap-1">
        <span className="font-mono tabular-nums">
          {hasWindow && ratio !== null
            ? t("chat.contextTokensOfWindow", {
                used: formatInteger(usedTokens),
                window: formatInteger(windowTokens),
                percent: formatPercent(ratio),
              })
            : t("chat.contextTokensUnknownWindow", { used: formatInteger(usedTokens) })}
        </span>
        {modelLabel && <span>{t("chat.contextModel", { model: modelLabel })}</span>}
        {hasWindow && (
          <span className="opacity-85">
            {compactPercent !== null
              ? t("chat.contextAutoCompactAt", { percent: formatPercent(compactPercent / 100) })
              : t("chat.contextAutoCompactUnknown")}
          </span>
        )}
        {compactedAt !== null && (
          <span className="opacity-85">{t("chat.contextLastCompacted", { time: formatRelative(compactedAt) })}</span>
        )}
      </TooltipContent>
    </Tooltip>
  );
});

/** Subscribes to a chat's context usage itself so the composer never re-renders on token updates. */
export const ComposerContextMeter = memo(function ComposerContextMeter({ threadId }: { threadId: string }) {
  const usedTokens = useLive((s) => s.threads[threadId]?.contextTokens ?? null);
  const windowTokens = useLive((s) => s.threads[threadId]?.contextWindow ?? null);
  const compactPercent = useLive((s) => s.threads[threadId]?.contextCompactPercent ?? null);
  const compactedAt = useLive((s) => s.threads[threadId]?.contextCompactedAt ?? null);
  const agent = useLive((s) => s.threads[threadId]?.agent ?? null);
  const model = useLive((s) => s.threads[threadId]?.model ?? null);

  if (usedTokens === null || agent === null) return null;

  return (
    <ContextMeter
      usedTokens={usedTokens}
      windowTokens={windowTokens}
      compactPercent={compactPercent}
      compactedAt={compactedAt}
      agent={agent}
      model={model}
      device={deviceOfThread(threadId)}
    />
  );
});

function ContextRing({ ratio, size }: { ratio: number | null; size: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" className="shrink-0" aria-hidden>
      {ratio === null ? (
        <circle
          cx={8}
          cy={8}
          r={RING_RADIUS}
          stroke="currentColor"
          strokeOpacity={0.55}
          strokeWidth={1.75}
          strokeDasharray="2.5 2.5"
        />
      ) : (
        <>
          <circle cx={8} cy={8} r={RING_RADIUS} stroke="currentColor" strokeOpacity={0.22} strokeWidth={2} />
          {ratio > 0 && (
            <circle
              cx={8}
              cy={8}
              r={RING_RADIUS}
              stroke="currentColor"
              strokeWidth={2}
              strokeLinecap="round"
              strokeDasharray={RING_CIRCUMFERENCE}
              strokeDashoffset={RING_CIRCUMFERENCE * (1 - ratio)}
              transform="rotate(-90 8 8)"
              className="transition-[stroke-dashoffset] duration-150"
            />
          )}
        </>
      )}
    </svg>
  );
}
