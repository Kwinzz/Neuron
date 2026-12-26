import { type UIEvent, memo, useEffect, useRef, useState } from "react";
import { cn } from "cn";
import { Brain, ChevronRight } from "lucide-react";
import type { ChatItem } from "@/bindings/ChatItem";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { t } from "@/i18n";

type ThinkingItem = Extract<ChatItem, { kind: "thinking" }>;

export const ThinkingBlock = memo(function ThinkingBlock({ item }: { item: ThinkingItem }) {
  const [manual, setManual] = useState<boolean | null>(null);

  const open = manual ?? item.streaming;
  const bodyRef = useRef<HTMLDivElement>(null);
  const followRef = useRef(true);

  // While it is being written, stay on the latest line unless the user scrolled up.
  useEffect(() => {
    const body = bodyRef.current;
    if (body && open && item.streaming && followRef.current) body.scrollTop = body.scrollHeight;
  }, [item.text, item.streaming, open]);

  const onScroll = (e: UIEvent<HTMLDivElement>) => {
    const el = e.currentTarget;
    followRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24;
  };

  if (!item.text.trim()) return null;

  return (
    <Collapsible open={open} onOpenChange={setManual} className="flex min-w-0 flex-col">
      <CollapsibleTrigger asChild>
        <button
          type="button"
          className="inline-flex h-7 w-fit cursor-pointer items-center gap-1.5 rounded-md text-[0.8rem] font-medium text-muted-foreground outline-none transition-colors duration-150 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50"
        >
          <Brain className="size-3.5 shrink-0" aria-hidden />
          <span>{t("chat.thinking")}{item.streaming ? "…" : ""}</span>
          <ChevronRight
            aria-hidden
            className={cn(
              "size-3.5 shrink-0 origin-center transition-transform duration-150 ease-snappy",
              open ? "rotate-90" : "rotate-0",
            )}
          />
        </button>
      </CollapsibleTrigger>
      <CollapsibleContent className="overflow-hidden [overflow-anchor:none] duration-150 ease-snappy data-[state=closed]:animate-collapsible-up data-[state=open]:animate-collapsible-down">
        <div className="pt-1 animate-in fade-in-0 duration-150">
          <div
            ref={bodyRef}
            onScroll={onScroll}
            className="ml-2 max-h-80 overflow-auto border-l-2 pl-3 text-sm italic leading-6 break-words whitespace-pre-wrap text-muted-foreground select-text"
          >
            {item.text}
          </div>
        </div>
      </CollapsibleContent>
    </Collapsible>
  );
});
