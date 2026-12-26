import { type KeyboardEvent, memo, useEffect, useMemo, useRef, useState } from "react";
import { Check, ShieldAlert, TriangleAlert, X } from "lucide-react";
import type { ChatItem } from "@/bindings/ChatItem";
import {
  inspectPermissionInput,
  revealHiddenChars,
  revealHiddenInJson,
} from "@/components/markdown/security";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Kbd } from "@/components/ui/Kbd";
import { IS_PHONE_APP } from "@/lib/platform";
import { useChat } from "@/stores/chat";
import { ToolBody } from "./ToolBody";
import { t } from "@/i18n";

type PermissionItem = Extract<ChatItem, { kind: "permission" }>;

export const PermissionCard = memo(function PermissionCard({
  item,
  threadId,
}: {
  item: PermissionItem;
  threadId: string;
}) {
  const [submitting, setSubmitting] = useState(false);
  const allowRef = useRef<HTMLButtonElement>(null);
  const isPending = item.state === "pending";

  // Neutralize bidi overrides, zero-width chars, Unicode tags, and dangerous controls across every field so a
  // prompt-injected payload can never visually disguise what the user is about to approve.
  const sanitized = useMemo(() => {
    const tool = revealHiddenChars(item.toolName);
    const desc = revealHiddenChars(item.description);
    const input = revealHiddenInJson(item.input);
    const hiddenCodes = [...new Set([...tool.codes, ...desc.codes, ...input.codes])];
    const hiddenCount = tool.count + desc.count + input.count;
    const inspection = inspectPermissionInput(item.toolName, input.value);
    return {
      toolName: tool.text,
      description: desc.text,
      input: input.value,
      hiddenCount,
      hiddenCodes,
      command: inspection.command,
      cwd: inspection.cwd,
      extraFields: inspection.extraFields,
    };
  }, [item.toolName, item.description, item.input]);

  useEffect(() => {
    if (!isPending || IS_PHONE_APP) return;
    // Never steal focus from a field the user is typing in: their next Enter would silently
    // approve the tool instead of sending their message.
    const focused = document.activeElement;
    if (
      ((focused instanceof HTMLTextAreaElement || focused instanceof HTMLInputElement) && focused.value.trim() !== "") ||
      (focused instanceof HTMLElement && focused.isContentEditable)
    ) {
      return;
    }
    // Group chat: nor from another agent's request, about to be answered.
    if (focused?.closest("[data-permission-card], [data-question-card], [data-plan-approval]")) return;
    allowRef.current?.focus({ preventScroll: true });
  }, [isPending]);

  const respond = (allow: boolean) => {
    if (!isPending || submitting) return;
    setSubmitting(true);
    void useChat
      .getState()
      .respondPermission(threadId, item.id, allow)
      .then((done) => {
        if (done) {
          // The answered card's buttons unmount: hand focus back to the composer on desktop.
          if (!IS_PHONE_APP) {
            requestAnimationFrame(() => document.querySelector<HTMLTextAreaElement>("textarea[data-composer]")?.focus());
          }
        } else {
          setSubmitting(false);
        }
      });
  };

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (!isPending || submitting) return;
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      respond(false);
    } else if (e.key === "Enter") {
      if (e.target === e.currentTarget || e.target === allowRef.current) {
        e.preventDefault();
        e.stopPropagation();
        respond(true);
      }
    }
  };

  if (!isPending) {
    const allowed = item.state === "allowed";
    return (
      <div className="flex items-center gap-3 rounded-xl border bg-card px-3 py-2 text-sm animate-in fade-in-0 duration-200">
        <ShieldAlert className="size-4 shrink-0 text-muted-foreground" />
        <span className="max-w-[50%] shrink-0 truncate font-medium text-foreground" title={sanitized.toolName}>
          {sanitized.toolName}
        </span>
        <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground" title={sanitized.description}>
          {sanitized.description}
        </span>
        {allowed ? (
          <Badge variant="outline" className="shrink-0 border-ok/30 text-ok animate-in zoom-in-75 fade-in-0 duration-200">
            <Check />
            {t("chat.allowed")}
          </Badge>
        ) : (
          <Badge variant="outline" className="shrink-0 border-destructive/30 text-destructive animate-in zoom-in-75 fade-in-0 duration-200">
            <X />
            {t("chat.denied")}
          </Badge>
        )}
      </div>
    );
  }

  return (
    <Alert
      tabIndex={-1}
      data-permission-card
      onKeyDown={onKeyDown}
      className="border-warn/50 px-4 py-3 outline-none"
    >
      <ShieldAlert className="text-warn" />
      <AlertTitle className="flex flex-wrap items-center gap-2 font-semibold wrap-anywhere text-foreground">
        <span>{t("chat.permissionRequired", { tool: sanitized.toolName })}</span>
        {sanitized.hiddenCount > 0 && (
          <Badge
            variant="outline"
            className="border-destructive/40 bg-destructive/10 font-mono text-[11px] text-destructive"
          >
            <TriangleAlert className="size-3" aria-hidden />
            {sanitized.hiddenCodes.slice(0, 3).join(" ")}
            {sanitized.hiddenCount > 1 ? ` ×${sanitized.hiddenCount}` : ""}
          </Badge>
        )}
      </AlertTitle>
      {sanitized.command && (
        <div className="col-start-2 mt-2 flex min-w-0 flex-col gap-1">
          {sanitized.cwd && (
            <div className="truncate font-mono text-xs text-muted-foreground select-text" title={sanitized.cwd}>
              {sanitized.cwd}
            </div>
          )}
          <pre className="max-h-60 min-w-0 overflow-auto rounded-md border border-warn/30 bg-muted/50 px-3 py-2 font-mono text-xs text-foreground whitespace-pre-wrap break-all select-text">
            <span className="select-none text-muted-foreground">$ </span>
            {sanitized.command}
          </pre>
        </div>
      )}
      {sanitized.description && (
        <AlertDescription className="col-start-2 mt-1.5 min-w-0 whitespace-pre-wrap wrap-anywhere select-text">
          {sanitized.description}
        </AlertDescription>
      )}
      {!sanitized.command && (
        <div className="col-start-2 mt-2 min-w-0">
          <ToolBody name={sanitized.toolName} input={sanitized.input} output={null} />
        </div>
      )}
      {sanitized.extraFields && (
        <pre className="col-start-2 mt-2 max-h-48 min-w-0 overflow-auto rounded-md border border-warn/30 bg-muted/40 px-3 py-2 font-mono text-xs text-muted-foreground whitespace-pre-wrap break-all select-text">
          {JSON.stringify(sanitized.extraFields, null, 2)}
        </pre>
      )}
      <div className="col-start-2 mt-3 flex flex-wrap items-center gap-2">
        <Button ref={allowRef} size="sm" className="active:scale-[0.97]" disabled={submitting} onClick={() => respond(true)}>
          <Check />
          {t("chat.allow")}
        </Button>
        <Button variant="outline" size="sm" className="active:scale-[0.97]" disabled={submitting} onClick={() => respond(false)}>
          <X />
          {t("chat.deny")}
        </Button>
        {!IS_PHONE_APP && (
          <div className="ml-auto flex items-center gap-1.5 text-xs text-muted-foreground">
            <Kbd>{t("chat.kbdEnter")}</Kbd>
            <span>{t("chat.allowHint")}</span>
            <span>·</span>
            <Kbd>{t("chat.kbdEscape")}</Kbd>
            <span>{t("chat.denyHint")}</span>
          </div>
        )}
      </div>
    </Alert>
  );
});
