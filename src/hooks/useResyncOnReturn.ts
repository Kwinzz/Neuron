import { useEffect } from "react";
import { ipc } from "@/lib/ipc";
import { useChat } from "@/stores/chat";
import { useUi } from "@/stores/ui";
import { createReturnSync } from "./returnSync";

/** Reads the open chat again from the database, and notes in the log what the live events had left out. */
async function resync(threadId: string): Promise<void> {
  const before = useChat.getState().threads[threadId];
  if (!before?.loaded && !before?.loading) return;
  const started = Date.now();
  const known = new Set(before.items.map((item) => item.id));
  await useChat.getState().load(threadId, true);
  const missed = (useChat.getState().threads[threadId]?.items ?? []).filter(
    (item) => (item.kind === "user" || item.kind === "group_post") && item.ts < started - 5_000 && !known.has(item.id),
  );
  if (before.loaded && missed.length > 0) {
    const kinds = missed.map((item) => item.kind).join(", ");
    void ipc.log("warn", `chat ${threadId}: ${missed.length} message(s) missed while away (${kinds})`);
  }
}

/** Back on the window after a while: what was written meanwhile (from the phone, by the AIs) is all there. */
export function useResyncOnReturn(): void {
  useEffect(() => {
    const sync = createReturnSync(resync);
    const onBlur = () => sync.leave(Date.now());
    const onFocus = () => {
      if (!document.hidden) {
        sync.resume(Date.now(), () => Object.keys(useChat.getState().threads), useUi.getState().focusedThreadId);
      }
    };
    const onVisibility = () => (document.hidden ? onBlur() : onFocus());
    if (document.hidden || !document.hasFocus()) onBlur();
    const unsubscribe = useUi.subscribe((state, previous) => {
      if (state.focusedThreadId !== previous.focusedThreadId) sync.view(state.focusedThreadId);
    });
    window.addEventListener("blur", onBlur);
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      unsubscribe();
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("blur", onBlur);
      window.removeEventListener("focus", onFocus);
    };
  }, []);
}
