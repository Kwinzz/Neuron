import { memo, use, useMemo } from "react";
import { ArrowRight, Crown } from "lucide-react";
import type { AgentKind } from "@/bindings/AgentKind";
import type { ChatItem } from "@/bindings/ChatItem";
import { MentionContext } from "@/components/markdown/mentions";
import { AgentLogo } from "@/components/ui/AgentLogo";
import { locale, t } from "@/i18n";
import { agentMeta } from "@/lib/agents";
import { findMentions, type MentionTarget, normalizeOpeningAddress } from "@/lib/group";
import { useLive } from "@/stores/live";
import { AssistantText } from "../AssistantText";
import { MemberWork } from "./MemberWork";

type PostItem = Extract<ChatItem, { kind: "group_post" }>;

interface Addressee {
  label: string;
  agent: AgentKind | null;
}

const MAX_HEADER_ADDRESSEES = 3;

/** Between the mentions that open a message: « @A, @B et @C ». */
const BETWEEN_MENTIONS = /^[\s*,;:&+]*(?:(?:et|and)\s+)?$/i;

/**
 * Who the message is for: the `@mentions` (or the bare name, « Gemini, … ») that open it, the author excluded. One met further on is only a part
 * of a message meant for the user.
 */
function extractAddressees(message: string, authorHandle: string, targets: readonly MentionTarget[] | null): Addressee[] {
  if (!targets || targets.length === 0) return [];
  const text = normalizeOpeningAddress(message, targets);
  const spans = findMentions(text, targets);
  if (spans.length === 0) return [];
  const selfLower = authorHandle.toLowerCase();
  const seen = new Set<string>();
  const out: Addressee[] = [];
  let end = 0;
  for (const span of spans) {
    if (!BETWEEN_MENTIONS.test(text.slice(end, span.start))) break;
    end = span.end;
    const raw = text.slice(span.start, span.end);
    const word = raw.slice(1);
    const lower = word.toLowerCase();
    if (lower === selfLower || seen.has(lower)) continue;
    const matched = targets.find(
      (target) =>
        target.handle.toLowerCase() === lower ||
        (target.handle.toLowerCase().startsWith(lower) && /[-._]/.test(target.handle[lower.length] ?? "")),
    );
    const key = matched ? matched.handle.toLowerCase() : lower;
    if (key === selfLower || seen.has(key)) continue;
    seen.add(key);
    out.push({
      label: matched ? `@${matched.handle}` : raw,
      agent: matched ? matched.agent : null,
    });
    if (out.length >= MAX_HEADER_ADDRESSEES) break;
  }
  return out;
}

/** A participant's message: who, to whom, when, what it says, and what it did to get there (folded). */
export const GroupPost = memo(function GroupPost({
  item,
  threadId,
  fresh,
}: {
  item: PostItem;
  threadId: string;
  fresh: boolean;
}) {
  const targets = use(MentionContext);
  const isLead = useLive((s) => s.threads[threadId]?.group?.members[0]?.threadId === item.author.threadId);
  const text = useMemo(() => ({ kind: "text" as const, id: item.id, text: item.text, streaming: false }), [item.id, item.text]);
  const addressees = useMemo(
    () => extractAddressees(item.text, item.author.handle, targets),
    [item.text, item.author.handle, targets],
  );
  const time = new Date(item.ts).toLocaleTimeString(locale(), { hour: "2-digit", minute: "2-digit" });
  const accent = agentMeta(item.author.agent).color;

  if (!item.text.trim()) {
    return item.work ? <MemberWork author={item.author} work={item.work} standalone /> : null;
  }

  return (
    <article aria-label={item.author.handle} className="flex min-w-0 gap-3">
      <span
        className="flex size-7 shrink-0 items-center justify-center rounded-lg border bg-card"
        style={{
          borderColor: `color-mix(in oklch, ${accent} 32%, var(--border))`,
          backgroundColor: `color-mix(in oklch, ${accent} 8%, var(--card))`,
        }}
      >
        <AgentLogo agent={item.author.agent} size={15} />
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <div className="flex min-h-7 min-w-0 flex-wrap items-center gap-x-1.5 gap-y-1">
          <span className="max-w-full truncate text-sm font-semibold text-foreground">{item.author.handle}</span>
          {isLead && (
            <span className="inline-flex shrink-0 items-center text-muted-foreground" title={t("chat.groupLead")}>
              <Crown className="size-3" aria-hidden />
            </span>
          )}
          {addressees.length > 0 && (
            <span className="flex min-w-0 flex-wrap items-center gap-1">
              <ArrowRight className="size-3 shrink-0 text-muted-foreground/70" aria-hidden />
              {addressees.map((to) => {
                const tint = to.agent ? agentMeta(to.agent).color : "var(--live)";
                return (
                  <span
                    key={to.label}
                    className="max-w-36 truncate rounded-sm px-1.5 py-0.5 text-[11px] leading-none font-medium"
                    style={{
                      backgroundColor: `color-mix(in oklch, ${tint} 16%, transparent)`,
                      color: `color-mix(in oklch, ${tint} 65%, var(--foreground))`,
                    }}
                  >
                    {to.label}
                  </span>
                );
              })}
            </span>
          )}
          <time className="ml-auto shrink-0 text-xs text-muted-foreground tabular-nums">{time}</time>
        </div>
        <AssistantText item={text} fresh={fresh} threadId={threadId} />
        {item.work && (item.work.tools > 0 || item.work.files > 0) && <MemberWork author={item.author} work={item.work} />}
      </div>
    </article>
  );
});
