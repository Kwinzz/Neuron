import { memo, useEffect, useMemo, useState } from "react";
import { ChevronRight, Crown, Square } from "lucide-react";
import { cn } from "cn";
import type { ChatItem } from "@/bindings/ChatItem";
import type { GroupMember } from "@/bindings/GroupMember";
import { AgentLogo } from "@/components/ui/AgentLogo";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { LiveTimer } from "@/components/ui/LiveTimer";
import { t } from "@/i18n";
import { agentMeta } from "@/lib/agents";
import { describeStatus, statusMeta, TONE_TEXT } from "@/lib/status";
import { useChat } from "@/stores/chat";
import { useLive } from "@/stores/live";
import { asObject, str } from "../json";
import { MarkdownFileCard } from "../MarkdownFileCard";
import { PermissionCard } from "../PermissionCard";
import { PlanApproval } from "../PlanApproval";
import { PlanBlock } from "../PlanBlock";
import { baseName } from "../planDocs";
import { QuestionCard } from "../QuestionCard";
import { Timeline } from "../Timeline";
import { extractLivePreview } from "./livePreview";

const EMPTY: ChatItem[] = [];

/**
 * An agent at work, aligned on the exact same avatar + column geometry as `GroupPost` so the handoff from live work
 * to published message happens in place without a layout jump. What it needs from the user (approval, question, plan)
 * always shows.
 */
export const MemberLiveCard = memo(function MemberLiveCard({
  member,
  isLead = false,
  settling = false,
  lastPublishedText = null,
}: {
  member: GroupMember;
  isLead?: boolean;
  /** Status just left active while waiting a moment for its `group_post` to land: hold position, fade gently. */
  settling?: boolean;
  /** Latest published `group_post` text by this member, used to avoid echoing identical text while winding down. */
  lastPublishedText?: string | null;
}) {
  const id = member.threadId;
  // Primitive selectors prevent token/cost/title updates on the member thread from re-rendering the live card.
  const liveStatus = useLive((s) => s.threads[id]?.status);
  const liveDetail = useLive((s) => s.threads[id]?.detail ?? null);
  const liveRunStartedAt = useLive((s) => s.threads[id]?.runStartedAt ?? null);
  const present = useChat((s) => id in s.threads);
  const items = useChat((s) => s.threads[id]?.items ?? EMPTY);
  const [open, setOpen] = useState(false);

  // Its own chat feeds the card; loaded again when the cache dropped it (reconnection of a paired computer).
  useEffect(() => {
    if (!present) void useChat.getState().load(id);
  }, [id, present]);

  // This turn only: what follows the messages it was handed.
  const turn = useMemo(() => items.slice(items.findLastIndex((i) => i.kind === "user") + 1), [items]);
  const pending = useMemo(
    () => turn.filter((i) => i.kind === "permission" && i.state === "pending"),
    [turn],
  );
  const { lastText, toolCount, fileCount, exitPlanTool } = useMemo(() => {
    let latestText: Extract<ChatItem, { kind: "text" }> | null = null;
    let latestExitPlan: Extract<ChatItem, { kind: "tool" }> | null = null;
    let tools = 0;
    const files = new Set<string>();
    for (const item of turn) {
      if (item.kind === "text") {
        latestText = item;
      } else if (item.kind === "tool") {
        tools += 1;
        if (item.name === "ExitPlanMode") latestExitPlan = item;
        for (const change of item.changes) files.add(change.path);
      }
    }
    return {
      lastText: latestText,
      toolCount: tools,
      fileCount: files.size,
      exitPlanTool: latestExitPlan,
    };
  }, [turn]);

  // Bounded O(1) rolling-tail preview, skipped completely when the card is expanded.
  const preview = useMemo(() => {
    if (open || !lastText) return "";
    if (!lastText.streaming && lastPublishedText !== null && lastText.text.trim() === lastPublishedText) return "";
    return extractLivePreview(lastText.text, lastText.streaming);
  }, [open, lastText, lastPublishedText]);
  const streamingText = lastText?.streaming ?? false;

  const status = settling ? member.status : (liveStatus ?? member.status);
  const { tone } = statusMeta(status);
  const accent = agentMeta(member.agent).color;
  const showDots = !settling && status !== "awaiting_approval";
  const showPreview = !open && preview.length > 0 && preview !== lastPublishedText;

  return (
    <section
      aria-label={member.handle}
      className={cn(
        "flex min-w-0 gap-3 animate-in fade-in-0 slide-in-from-bottom-1 duration-150 transition-opacity",
        settling && "opacity-60",
      )}
    >
      <span
        className={cn(
          "flex size-7 shrink-0 items-center justify-center rounded-lg border bg-card",
          !settling && "chat-working-logo",
        )}
        style={{
          borderColor: `color-mix(in oklch, ${accent} 40%, var(--border))`,
          backgroundColor: `color-mix(in oklch, ${accent} 10%, var(--card))`,
        }}
      >
        <AgentLogo agent={member.agent} size={15} />
      </span>

      <Collapsible open={open} onOpenChange={setOpen} className="flex min-w-0 flex-1 flex-col gap-1.5">
        <div className="flex h-7 min-w-0 items-center gap-2">
          <span className="shrink-0 text-sm font-semibold text-foreground">{member.handle}</span>
          {isLead && (
            <span className="inline-flex shrink-0 items-center text-muted-foreground" title={t("chat.groupLead")}>
              <Crown className="size-3" aria-hidden />
            </span>
          )}
          <span className={cn("inline-flex min-w-0 items-center gap-1.5 truncate text-xs", TONE_TEXT[tone])}>
            <span className="truncate">{describeStatus(status, liveDetail)}</span>
            {showDots && (
              <span className="inline-flex shrink-0 items-center gap-0.5" aria-hidden>
                <span className="chat-working-dot" />
                <span className="chat-working-dot" />
                <span className="chat-working-dot" />
              </span>
            )}
          </span>
          {toolCount > 0 && (
            <span className="hidden shrink-0 text-xs text-muted-foreground tabular-nums sm:inline">
              · {t("chat.groupActions", { n: toolCount })}
              {fileCount > 0 && ` · ${t("chat.groupFiles", { n: fileCount })}`}
            </span>
          )}
          <div className="ml-auto flex shrink-0 items-center gap-0.5">
            {liveRunStartedAt !== null && <LiveTimer startedAt={liveRunStartedAt} className="mr-1 shrink-0 text-xs text-muted-foreground" />}
            <CollapsibleTrigger asChild>
              <button
                type="button"
                aria-label={t(open ? "chat.groupHideSteps" : "chat.groupShowSteps", { name: member.handle })}
                title={t(open ? "chat.groupHideSteps" : "chat.groupShowSteps", { name: member.handle })}
                className="inline-flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-md text-muted-foreground outline-none transition-colors duration-150 hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50"
              >
                <ChevronRight
                  aria-hidden
                  className={cn(
                    "size-3.5 origin-center transition-transform duration-150 ease-snappy",
                    open ? "rotate-90" : "rotate-0",
                  )}
                />
              </button>
            </CollapsibleTrigger>
            {!settling && (
              <button
                type="button"
                aria-label={t("chat.groupStopOne", { name: member.handle })}
                title={t("chat.groupStopOne", { name: member.handle })}
                onClick={() => void useChat.getState().stop(id)}
                className="inline-flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-md text-muted-foreground outline-none transition-colors duration-150 hover:bg-muted hover:text-destructive focus-visible:ring-2 focus-visible:ring-ring/50"
              >
                <Square className="size-3 fill-current" aria-hidden />
              </button>
            )}
          </div>
        </div>

        {showPreview && (
          <div className="border-l-2 border-border pl-3 text-xs text-muted-foreground">
            <p className="mb-0.5 font-medium">{t("chat.groupWorkPreview")}</p>
            <p className="line-clamp-4 leading-relaxed wrap-anywhere whitespace-pre-wrap">
              {preview}
              {streamingText && <span className="chat-caret" aria-hidden />}
            </p>
          </div>
        )}

        {!open &&
          pending.map((item) => {
            if (item.kind !== "permission") return null;
            if (item.toolName === "ExitPlanMode") {
              const planInput = asObject(item.input);
              const planText = str(planInput, "plan");
              const planFile = str(planInput, "planFilePath");
              return (
                <div key={item.id} className="flex min-w-0 flex-col gap-2">
                  {exitPlanTool ? (
                    <PlanBlock item={exitPlanTool} />
                  ) : planText?.trim() ? (
                    <MarkdownFileCard
                      name={planFile ? baseName(planFile) : "plan.md"}
                      path={planFile}
                      content={planText}
                      badge={t("chat.planBadge")}
                    />
                  ) : null}
                  <PlanApproval item={item} threadId={id} />
                </div>
              );
            }
            if (item.toolName === "AskUserQuestion") {
              return <QuestionCard key={item.id} item={item} threadId={id} />;
            }
            return <PermissionCard key={item.id} item={item} threadId={id} />;
          })}

        <CollapsibleContent className="overflow-hidden [overflow-anchor:none] duration-150 ease-snappy data-[state=closed]:animate-collapsible-up data-[state=open]:animate-collapsible-down">
          {turn.length > 0 && (
            <div className="pt-1 animate-in fade-in-0 duration-150">
              <div className="flex min-w-0 flex-col gap-3 border-l pl-3">
                <Timeline items={turn} threadId={id} agent={member.agent} active embedded />
              </div>
            </div>
          )}
        </CollapsibleContent>
      </Collapsible>
    </section>
  );
});
