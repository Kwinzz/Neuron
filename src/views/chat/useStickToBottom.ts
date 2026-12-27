import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { IS_LINUX } from "@/lib/platform";
import { followsAfter, mayScrollUp } from "./stickToBottomRules";

const BOTTOM_THRESHOLD_PX = 120;
/** How long a block opened by the user may take to unfold (its animation, or content loaded on opening). */
const UNFOLD_MS = 400;
/** How long after a wheel notch, a finger move or a key the view may still be moving because of it. */
const GESTURE_MS = 250;

function isNearBottom(el: HTMLElement): boolean {
  return el.scrollHeight - el.scrollTop - el.clientHeight < BOTTOM_THRESHOLD_PX;
}

export interface StickToBottom {
  showPill: boolean;
  scrollToBottom: (smooth?: boolean) => void;
  /** Stop following: the app itself is about to show something higher up. */
  release: () => void;
}

/**
 * Keeps a scroll container pinned to the bottom while content grows,
 * pausing auto-scroll when the user (and only the user) scrolls up and exposing a "new messages" pill trigger.
 *
 * `hidden`: the content stays mounted but another view uses the scroll container. Its scrolling is then ignored, and
 * the content comes back where it was left (or at the bottom when it was followed) before the first paint.
 */
export function useStickToBottom(
  root: HTMLElement | null,
  content: HTMLElement | null,
  hidden = false,
): StickToBottom {
  const [showPill, setShowPill] = useState(false);
  const atBottomRef = useRef(true);
  const rafRef = useRef<number | null>(null);
  const hiddenRef = useRef(hidden);
  /** Last scroll position of the content itself. */
  const topRef = useRef(0);

  useLayoutEffect(() => {
    if (!root || hiddenRef.current === hidden) return;
    hiddenRef.current = hidden;
    root.scrollTop = hidden ? 0 : atBottomRef.current ? root.scrollHeight : topRef.current;
  }, [root, hidden]);

  useEffect(() => {
    if (!root) return;

    const follow = () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
      rafRef.current = requestAnimationFrame(() => {
        rafRef.current = null;
        if (!hiddenRef.current && atBottomRef.current) root.scrollTop = root.scrollHeight;
      });
    };

    // The user's own scrolling. A pointer held on the scrollbar or selecting text counts until it is released, a middle
    // click (autoscroll) until the next click; the rest for a moment, prolonged while the view keeps moving up.
    let gestureUntil = 0;
    let pointerHeld = false;
    const byUser = () => pointerHeld || performance.now() < gestureUntil;
    const gesture = () => {
      gestureUntil = performance.now() + GESTURE_MS;
    };
    const onWheel = (e: WheelEvent) => {
      if (e.deltaY < 0) gesture();
    };
    const onPointerDown = (e: PointerEvent) => {
      // On the container itself: its scrollbar. The prompt box and its buttons don't scroll the chat.
      pointerHeld =
        e.pointerType !== "touch" && (e.target === root || (e.target instanceof Node && !!content?.contains(e.target)));
    };
    const onPointerUp = (e: PointerEvent) => {
      if (e.button !== 1) pointerHeld = false;
    };
    // A release over the scrollbar or outside the window may never be reported.
    const onPointerMove = (e: PointerEvent) => {
      if (pointerHeld && e.buttons === 0 && e.target !== root) pointerHeld = false;
    };
    const onKeyDown = (e: KeyboardEvent) => {
      const field = e.target instanceof Element && e.target.closest("input, textarea, [contenteditable='true']") !== null;
      if (mayScrollUp(e.key, e.shiftKey, field)) gesture();
    };
    const passive = { passive: true } as const;
    root.addEventListener("wheel", onWheel, passive);
    root.addEventListener("touchmove", gesture, passive);
    window.addEventListener("pointerdown", onPointerDown, passive);
    window.addEventListener("pointerup", onPointerUp, passive);
    window.addEventListener("pointermove", onPointerMove, passive);
    window.addEventListener("keydown", onKeyDown, passive);

    let lastTop = root.scrollTop;
    let unfoldingUntil = 0;
    const onScroll = () => {
      if (hiddenRef.current) return;
      const top = root.scrollTop;
      topRef.current = top;
      const movedUp = top < lastTop - 1;
      lastTop = top;
      const nearBottom = isNearBottom(root);
      const user = byUser();
      if (movedUp && user) gesture();
      atBottomRef.current = followsAfter({ following: atBottomRef.current, nearBottom, movedUp, byUser: user });
      if (nearBottom) {
        setShowPill(false);
      } else if (movedUp && atBottomRef.current) {
        // Moved up by the browser, not by the user: back to the bottom.
        if (root.dataset.timelinePrepending !== "1" && performance.now() >= unfoldingUntil) follow();
      }
    };

    root.addEventListener("scroll", onScroll, { passive: true });

    // A block the user unfolds grows below its header: following the bottom would pull that header away from under
    // the pointer. Following resumes once back at the bottom.
    let unfoldTimer: number | undefined;
    const onToggle = (e: MouseEvent) => {
      const toggle = e.target instanceof Element ? e.target.closest("[aria-expanded]") : null;
      if (toggle?.getAttribute("aria-expanded") !== "false") return;
      unfoldingUntil = performance.now() + UNFOLD_MS;
      // The browser's own scroll anchoring may hold on to what comes after the block.
      root.style.setProperty("overflow-anchor", "none");
      window.clearTimeout(unfoldTimer);
      unfoldTimer = window.setTimeout(() => {
        root.style.removeProperty("overflow-anchor");
        if (!hiddenRef.current) atBottomRef.current = isNearBottom(root);
      }, UNFOLD_MS);
    };
    // Capture: read before React flips `aria-expanded`. Keyboard activation is a click too.
    content?.addEventListener("click", onToggle, { capture: true });

    let observer: ResizeObserver | null = null;
    if (content) {
      let prevHeight = content.getBoundingClientRect().height;
      observer = new ResizeObserver((entries) => {
        // Not a change of the conversation: keep the last real height to compare with on return.
        if (hiddenRef.current) return;
        const nextHeight = entries[0]?.contentRect.height ?? content.getBoundingClientRect().height;
        const grew = nextHeight > prevHeight;
        prevHeight = nextHeight;

        if (root.dataset.timelinePrepending === "1") return;
        if (!atBottomRef.current && !grew) return;
        if (grew && performance.now() < unfoldingUntil) return;

        if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
        rafRef.current = requestAnimationFrame(() => {
          rafRef.current = null;
          if (hiddenRef.current) return;
          if (atBottomRef.current) {
            root.scrollTop = root.scrollHeight;
          } else if (grew && !isNearBottom(root)) {
            setShowPill(true);
          }
        });
      });
      observer.observe(content);
    }

    // Everything under the messages (prompt, task panel…) changes height too: stay at the bottom, without a pill.
    const page = content?.parentElement;
    let pageObserver: ResizeObserver | null = null;
    if (page) {
      pageObserver = new ResizeObserver(() => {
        if (hiddenRef.current || !atBottomRef.current || root.dataset.timelinePrepending === "1") return;
        if (performance.now() < unfoldingUntil || rafRef.current !== null) return;
        follow();
      });
      pageObserver.observe(page);
    }

    return () => {
      root.removeEventListener("scroll", onScroll);
      root.removeEventListener("wheel", onWheel);
      root.removeEventListener("touchmove", gesture);
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("pointerup", onPointerUp);
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("keydown", onKeyDown);
      content?.removeEventListener("click", onToggle, { capture: true });
      window.clearTimeout(unfoldTimer);
      root.style.removeProperty("overflow-anchor");
      observer?.disconnect();
      pageObserver?.disconnect();
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [root, content]);

  const scrollToBottom = useCallback(
    (smooth = false) => {
      if (!root) return;
      atBottomRef.current = true;
      setShowPill(false);
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
      rafRef.current = requestAnimationFrame(() => {
        rafRef.current = null;
        if (hiddenRef.current) return; // done on return
        root.scrollTo({
          top: root.scrollHeight,
          // WebKitGTK's smooth scroll fights the follow-on-growth above while the answer arrives: jump on Linux.
          behavior: smooth && !IS_LINUX ? "smooth" : "auto",
        });
      });
    },
    [root],
  );

  const release = useCallback(() => {
    atBottomRef.current = false;
    if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    rafRef.current = null;
  }, []);

  return { showPill, scrollToBottom, release };
}
