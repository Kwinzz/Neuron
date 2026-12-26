import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { IS_LINUX } from "@/lib/platform";

const BOTTOM_THRESHOLD_PX = 120;
/** How long a block opened by the user may take to unfold (its animation, or content loaded on opening). */
const UNFOLD_MS = 400;
/** How long after the page got shorter an upward move may be the browser's own (it can't stay past the end). */
const CLAMP_MS = 120;

function isNearBottom(el: HTMLElement): boolean {
  return el.scrollHeight - el.scrollTop - el.clientHeight < BOTTOM_THRESHOLD_PX;
}

export interface StickToBottom {
  showPill: boolean;
  scrollToBottom: (smooth?: boolean) => void;
}

/**
 * Keeps a scroll container pinned to the bottom while content grows,
 * pausing auto-scroll when the user scrolls up and exposing a "new messages" pill trigger.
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

    // Only an UPWARD scroll can unstick: content growth and our own (smooth) scroll-to-bottom move
    // scrollTop down or not at all, so their intermediate scroll events never pause auto-follow.
    let lastTop = root.scrollTop;
    let clampedUntil = 0;
    const onScroll = () => {
      if (hiddenRef.current) return;
      const top = root.scrollTop;
      topRef.current = top;
      let movedUp = top < lastTop - 1;
      if (movedUp && performance.now() < clampedUntil) {
        // A live card left while the bottom was followed: nobody scrolled.
        movedUp = false;
        clampedUntil = 0;
      }
      lastTop = top;
      if (isNearBottom(root)) {
        atBottomRef.current = true;
        setShowPill(false);
      } else if (movedUp) {
        atBottomRef.current = false;
      }
    };

    root.addEventListener("scroll", onScroll, { passive: true });

    // A block the user unfolds grows below its header: following the bottom would pull that header away from under
    // the pointer. Following resumes once back at the bottom.
    let unfoldingUntil = 0;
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
      let prevPage = page.getBoundingClientRect().height;
      pageObserver = new ResizeObserver(() => {
        const next = page.getBoundingClientRect().height;
        const shrank = next < prevPage;
        prevPage = next;
        if (hiddenRef.current || !atBottomRef.current || root.dataset.timelinePrepending === "1") return;
        if (shrank) clampedUntil = performance.now() + CLAMP_MS;
        if (performance.now() < unfoldingUntil || rafRef.current !== null) return;
        rafRef.current = requestAnimationFrame(() => {
          rafRef.current = null;
          if (!hiddenRef.current && atBottomRef.current) root.scrollTop = root.scrollHeight;
        });
      });
      pageObserver.observe(page);
    }

    return () => {
      root.removeEventListener("scroll", onScroll);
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

  return { showPill, scrollToBottom };
}
