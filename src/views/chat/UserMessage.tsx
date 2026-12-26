import { memo } from "react";
import { Check, Clock, Pencil, SquareTerminal } from "lucide-react";
import type { ChatItem } from "@/bindings/ChatItem";
import { MessageAttachments } from "@/components/attachments/MessageAttachments";
import { Markdown } from "@/components/markdown/Markdown";
import { AgentLogo } from "@/components/ui/AgentLogo";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { fillComposer } from "@/stores/drafts";
import { useUi } from "@/stores/ui";
import { CopyMessageButton } from "./CopyMessageButton";
import type { GroupMessageDelivery } from "./group/messageDelivery";
import { parseSlash } from "./slashText";
import { t } from "@/i18n";

type UserItem = Extract<ChatItem, { kind: "user" }>;

interface UserMessageProps {
  item: UserItem;
  threadId: string;
  isLastUser?: boolean;
  /** In a group chat, shows whether active participants received this message live or queued it. */
  delivery?: GroupMessageDelivery | null;
}

export const UserMessage = memo(function UserMessage({
  item,
  threadId,
  isLastUser = false,
  delivery = null,
}: UserMessageProps) {
  // « /usage », « /review … »: a discreet note instead of a message bubble.
  const slash = parseSlash(item.text);
  const from = item.from;
  const fromTitle = from ? from.fromTitle.trim() || t("common.untitledChat") : "";
  return (
    <div className="group/msg flex flex-col items-end">
      {from && (
        <div className="mb-1 flex max-w-[80%] min-w-0 items-center justify-end gap-1.5 text-xs text-muted-foreground">
          <AgentLogo agent={from.fromAgent} size={12} className="shrink-0" />
          <span className="shrink-0">{t("chat.sentByPrefix")}</span>
          {/* A chat of another device (fromDevice) can't be opened from here. */}
          {from.fromThreadId && !from.fromDevice ? (
            <button
              type="button"
              onClick={() => useUi.getState().focusThread(from.fromThreadId)}
              className="min-w-0 cursor-pointer truncate rounded-xs font-medium text-foreground/90 underline-offset-2 transition-colors duration-150 hover:text-foreground hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
              title={fromTitle}
            >
              {fromTitle}
            </button>
          ) : (
            <span className="min-w-0 truncate font-medium text-foreground/90" title={fromTitle}>
              {fromTitle}
            </span>
          )}
          {from.fromDevice && (
            <span className="min-w-0 shrink truncate" title={from.fromDevice}>
              {t("chat.sentFromDevice", { device: from.fromDevice })}
            </span>
          )}
        </div>
      )}
      {item.attachments.length > 0 && (
        <div className={item.text ? "mb-2" : undefined}>
          <MessageAttachments items={item.attachments} align="end" />
        </div>
      )}
      {slash ? (
        <div className="flex max-w-[80%] min-w-0 flex-col items-end gap-0.5 text-xs text-muted-foreground">
          <div className="flex items-center gap-1.5">
            <SquareTerminal className="size-3.5 shrink-0" />
            <span>
              {t("chat.commandUsedPrefix")} <span className="font-mono text-foreground">/{slash.name}</span>{" "}
              {t("chat.commandUsedSuffix")}
            </span>
          </div>
          {slash.args && (
            <p className="line-clamp-3 whitespace-pre-wrap wrap-anywhere select-text text-right">{slash.args}</p>
          )}
        </div>
      ) : (
        item.text && (
          // Written in Markdown like the answers; a single line break stays a line break.
          <div className="user-bubble max-w-[80%] min-w-0 rounded-2xl bg-muted px-4 py-2.5">
            <Markdown breaks className="leading-6">
              {item.text}
            </Markdown>
          </div>
        )
      )}
      {delivery && (
        <div
          role="status"
          aria-live="polite"
          data-group-delivery
          className="mt-1.5 flex max-w-[85%] flex-wrap items-center justify-end gap-x-3 gap-y-0.5 text-xs text-muted-foreground animate-in fade-in-0 duration-150"
        >
          {delivery.delivered.length > 0 && (
            <span className="inline-flex items-center gap-1 text-ok">
              <Check className="size-3 shrink-0" aria-hidden />
              <span>{t("chat.groupDeliveredLive", { names: delivery.delivered.join(", ") })}</span>
            </span>
          )}
          {delivery.waitingApproval.length > 0 && (
            <span className="inline-flex items-center gap-1 text-warn">
              <Clock className="size-3 shrink-0" aria-hidden />
              <span>{t("chat.groupQueuedApproval", { names: delivery.waitingApproval.join(", ") })}</span>
            </span>
          )}
          {delivery.queued.length > 0 && (
            <span className="inline-flex items-center gap-1 text-muted-foreground">
              <Clock className="size-3 shrink-0" aria-hidden />
              <span>{t("chat.groupQueuedTurn", { names: delivery.queued.join(", ") })}</span>
            </span>
          )}
        </div>
      )}
      {item.text && (
        <div className="mt-1 -mb-2 flex items-center justify-end gap-0.5 opacity-0 transition-opacity duration-150 group-hover/msg:opacity-100 group-focus-within/msg:opacity-100 has-data-[copied=true]:opacity-100 [@media(hover:none)]:opacity-70">
          {isLastUser && (
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  onClick={() => fillComposer(threadId, item.text)}
                  aria-label={t("common.edit")}
                  className="text-muted-foreground transition-colors duration-150 hover:text-foreground"
                >
                  <Pencil className="size-3.5" aria-hidden />
                </Button>
              </TooltipTrigger>
              <TooltipContent side="bottom">{t("common.edit")}</TooltipContent>
            </Tooltip>
          )}
          <CopyMessageButton text={item.text} />
        </div>
      )}
    </div>
  );
});
