import { useEffect, useState } from "react";
import { Check, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ipcErrorMessage } from "@/lib/ipc";
import { useMemory } from "@/stores/memory";
import { toast } from "@/stores/toast";
import { t } from "@/i18n";

/**
 * Antigravity ⇄ Neuron memory: ACP injects Neuron's MCP server automatically in every session
 * (just like Claude Code and Codex). If a legacy global `agy mcp add neuron` entry is still
 * present, offer a one-click cleanup so Antigravity doesn't expose duplicate memory tools.
 */
export function AgyMemoryLine() {
  const agy = useMemory((s) => s.agy);
  const [disconnecting, setDisconnecting] = useState(false);

  useEffect(() => {
    void useMemory
      .getState()
      .refreshAgy()
      .catch(() => undefined);
  }, []);

  const removeLegacy = async () => {
    if (disconnecting) return;
    setDisconnecting(true);
    try {
      await useMemory.getState().disconnectAgy();
      toast({ tone: "ok", title: t("settings.agyDisconnected") });
    } catch (err: unknown) {
      toast({
        tone: "danger",
        title: t("settings.agyDisconnectFailed"),
        description: ipcErrorMessage(err),
      });
    } finally {
      setDisconnecting(false);
    }
  };

  const hasLegacyGlobal = agy === "connected" || agy === "outdated";

  return (
    <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
      <span className="inline-flex items-center gap-1">
        <Check className="size-3.5 shrink-0 text-ok" aria-hidden />
        <span>{t("settings.memoryEverySession")}</span>
      </span>
      {hasLegacyGlobal && (
        <Button
          type="button"
          variant="ghost"
          size="xs"
          disabled={disconnecting}
          title={t("settings.agyLegacyGlobalHint")}
          onClick={() => void removeLegacy()}
        >
          {disconnecting && <Loader2 className="size-3.5 animate-spin" aria-hidden />}
          <span>{t("settings.agyRemoveLegacyMcp")}</span>
        </Button>
      )}
    </div>
  );
}
