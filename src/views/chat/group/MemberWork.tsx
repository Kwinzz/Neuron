import { memo, useState } from "react";
import { ChevronRight } from "lucide-react";
import { cn } from "cn";
import type { ChatItem } from "@/bindings/ChatItem";
import type { GroupAuthor } from "@/bindings/GroupAuthor";
import type { GroupWork } from "@/bindings/GroupWork";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Skeleton } from "@/components/ui/skeleton";
import { t } from "@/i18n";
import { ipc, ipcErrorMessage } from "@/lib/ipc";
import { Timeline } from "../Timeline";

/** « 12 actions · 3 fichiers modifiés »: the steps behind a message, read when it is first opened. */
export const MemberWork = memo(function MemberWork({
  author,
  work,
  standalone = false,
}: { author: GroupAuthor; work: GroupWork; standalone?: boolean }) {
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<ChatItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const ready = items !== null || error !== null;

  const handleOpenChange = (next: boolean) => {
    setOpen(next);
    if (!next || items) return;
    setError(null);
    ipc
      .groupWork(author.threadId, work.fromSeq, work.toSeq)
      .then(setItems)
      .catch((err: unknown) => setError(ipcErrorMessage(err)));
  };

  return (
    <Collapsible open={open} onOpenChange={handleOpenChange} className="flex min-w-0 flex-col pt-1">
      <CollapsibleTrigger asChild>
        <button
          type="button"
          className="-ml-1 inline-flex h-6 w-fit max-w-full cursor-pointer items-center gap-1 rounded-md px-1 text-xs leading-4 text-muted-foreground outline-none transition-colors duration-150 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50"
        >
          <ChevronRight
            aria-hidden
            className={cn(
              "size-3.5 shrink-0 origin-center transition-transform duration-150 ease-snappy",
              open ? "rotate-90" : "rotate-0",
            )}
          />
          <span className="truncate">
            {[
              standalone ? t("chat.groupWorkFinished", { name: author.handle }) : null,
              work.tools > 0 ? t("chat.groupActions", { n: work.tools }) : null,
              work.files > 0 ? t("chat.groupFiles", { n: work.files }) : null,
            ]
              .filter(Boolean)
              .join(" · ")}
          </span>
        </button>
      </CollapsibleTrigger>
      <CollapsibleContent
        className={cn(
          "overflow-hidden [overflow-anchor:none] duration-150 ease-snappy data-[state=closed]:animate-collapsible-up",
          // Only animate height on open once items are cached: while loading, a Skeleton -> Timeline height change
          // would otherwise be clipped at the skeleton's height until the animation ends.
          ready && "data-[state=open]:animate-collapsible-down",
        )}
      >
        <div className="pt-2 animate-in fade-in-0 duration-150">
          <div className="flex min-w-0 flex-col gap-3 border-l pl-3">
            {error ? (
              <p className="text-xs text-destructive">{error}</p>
            ) : items ? (
              <Timeline items={items} threadId={author.threadId} agent={author.agent} active={false} embedded />
            ) : (
              <Skeleton className="h-8 w-full rounded-lg" />
            )}
          </div>
        </div>
      </CollapsibleContent>
    </Collapsible>
  );
});
