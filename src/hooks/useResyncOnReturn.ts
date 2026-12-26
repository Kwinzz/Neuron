import { useEffect } from "react";
import { ipc } from "@/lib/ipc";
import { useChat } from "@/stores/chat";
import { useUi } from "@/stores/ui";

/** Shorter absences reload nothing. */
const AWAY_MS = 60_000;

/** Reads the open chat again from the database, and notes in the log what the live events had left out. */
async function resync(threadId: string): Promise<void> {
  const before = useChat.getState().threads[threadId];
  if (!before?.loaded) return;
  const started = Date.now();
  const known = new Set(before.items.map((item) => item.id));
  await useChat.getState().load(threadId, true);
  const missed = (useChat.getState().threads[threadId]?.items ?? []).filter(
    (item) => (item.kind === "user" || item.kind === "group_post") && item.ts < started - 5_000 && !known.has(item.id),
  );
  if (missed.length > 0) {
    const kinds = missed.map((item) => item.kind).join(", ");
    void ipc.log("warn", `chat ${threadId}: ${missed.length} message(s) missed while away (${kinds})`);
  }
}

/** Back on the window after a while: what was written meanwhile (from the phone, by the AIs) is all there. */
export function useResyncOnReturn(): void {
  useEffect(() => {
    let left: number | null = document.hasFocus() ? null : Date.now();
    const onBlur = () => {
      left ??= Date.now();
    };
    const onFocus = () => {
      const away = left === null ? 0 : Date.now() - left;
      left = null;
      const threadId = useUi.getState().focusedThreadId;
      if (away >= AWAY_MS && threadId) void resync(threadId);
    };
    window.addEventListener("blur", onBlur);
    window.addEventListener("focus", onFocus);
    return () => {
      window.removeEventListener("blur", onBlur);
      window.removeEventListener("focus", onFocus);
    };
  }, []);
}
