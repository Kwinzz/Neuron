import { useEffect, useRef, useState } from "react";
import { Clock, Layers, Pencil } from "lucide-react";
import type { ContextBundle } from "@/bindings/ContextBundle";
import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverDescription,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { t } from "@/i18n";
import { ipc } from "@/lib/ipc";
import { useUi } from "@/stores/ui";
import { ContextBundleView } from "./ContextBundleView";

interface ContextIndicatorProps {
  threadId: string;
  projectId: string | null;
}

interface LoadedContext {
  threadId: string;
  bundle: ContextBundle | null;
}

/**
 * Icon-only trigger in the composer's bottom row (existing chats with context) + the frozen context in a popover.
 */
export function ContextIndicator({ threadId, projectId }: ContextIndicatorProps) {
  const [loaded, setLoaded] = useState<LoadedContext | null>(null);
  const [open, setOpen] = useState(false);
  const skipCloseFocusRef = useRef(false);

  useEffect(() => {
    setOpen(false);
    let cancelled = false;

    ipc
      .threadContext(threadId)
      .then((bundle) => {
        if (!cancelled) setLoaded({ threadId, bundle });
      })
      .catch(() => {
        if (!cancelled) setLoaded({ threadId, bundle: null });
      });

    return () => {
      cancelled = true;
    };
  }, [threadId]);

  const bundle = loaded?.threadId === threadId ? loaded.bundle : null;
  if (!bundle || (bundle.sources.length === 0 && bundle.markdown.trim().length === 0)) {
    return null;
  }

  const count = bundle.sources.length;

  const handleEdit = () => {
    if (projectId == null) return;
    skipCloseFocusRef.current = true;
    setOpen(false);
    useUi.getState().openProject(projectId, "context");
  };

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        if (next) skipCloseFocusRef.current = false;
        setOpen(next);
      }}
    >
      <Tooltip>
        <TooltipTrigger asChild>
          <PopoverTrigger asChild>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={t("project.ctxIndicatorAria", { n: count })}
              className="size-7 rounded-full text-muted-foreground transition-colors duration-150 hover:text-foreground data-[state=open]:text-foreground"
            >
              <Layers className="size-3.5" aria-hidden />
            </Button>
          </PopoverTrigger>
        </TooltipTrigger>
        <TooltipContent side="top">{t("project.ctxTooltip")}</TooltipContent>
      </Tooltip>

      <PopoverContent
        align="end"
        side="top"
        sideOffset={8}
        // React events bubble through the portal: the composer addon would focus the textarea and close the popover.
        onClick={(e) => e.stopPropagation()}
        onCloseAutoFocus={(e) => {
          if (skipCloseFocusRef.current) {
            e.preventDefault();
            skipCloseFocusRef.current = false;
          }
        }}
        className="w-[460px] max-w-[calc(100vw-2rem)] gap-0 p-0"
      >
        <PopoverHeader className="border-b p-3">
          <PopoverTitle>{t("project.ctxTitle")}</PopoverTitle>
          <PopoverDescription className="flex items-center gap-1.5 text-xs">
            <Clock className="size-3 shrink-0" aria-hidden />
            <span>{t("project.ctxFrozen")}</span>
          </PopoverDescription>
        </PopoverHeader>

        <div className="min-w-0 p-3">
          <ContextBundleView bundle={bundle} size="xs" className="max-h-80" />
        </div>

        {projectId != null && (
          <div className="flex justify-end border-t p-2">
            <Button variant="ghost" size="sm" onClick={handleEdit}>
              <Pencil aria-hidden />
              <span>{t("project.ctxEdit")}</span>
            </Button>
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
}
