/** A long absence can leave any cached chat behind, even if Home is open on return.
 * Refresh each affected chat only when viewed, without discarding optimistic or streaming items. */
export function createReturnSync(refresh: (threadId: string) => void) {
  let left: number | null = null;
  const pending = new Set<string>();

  function view(threadId: string | null) {
    if (left === null && threadId && pending.delete(threadId)) refresh(threadId);
  }

  return {
    leave(now: number) {
      left ??= now;
    },
    resume(now: number, cached: () => string[], focused: string | null) {
      if (left === null) return;
      if (now - left >= 60_000) {
        pending.clear();
        for (const id of cached()) pending.add(id);
      }
      left = null;
      view(focused);
    },
    view,
  };
}
