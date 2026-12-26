import { createContext, createElement, type ReactNode, type RefObject, useContext, useRef } from "react";

const TRANSIENT_OVERLAY_SELECTOR =
  '[role="menu"], [role="dialog"], [data-slot="dialog-content"], [data-slot="sheet-content"], [data-slot="command"]';

function isFocusableVisible(el: HTMLElement): boolean {
  return (
    el.isConnected &&
    el.getClientRects().length > 0 &&
    getComputedStyle(el).visibility !== "hidden" &&
    !el.hasAttribute("disabled") &&
    el.getAttribute("aria-disabled") !== "true"
  );
}

function capturePriorFocus(): HTMLElement | null {
  const active = document.activeElement;
  if (
    active instanceof HTMLElement &&
    active !== document.body &&
    active !== document.documentElement &&
    !active.closest(TRANSIENT_OVERLAY_SELECTOR)
  ) {
    return active;
  }
  return null;
}

/**
 * Fallback focus target when a dialog or sheet closes without a surviving trigger
 * (opened via hotkey, palette, or a now-unmounted dropdown menu item).
 */
export function focusFallbackTarget(): void {
  const composer = document.querySelector<HTMLElement>('textarea[data-composer]:not([disabled])');
  if (composer && isFocusableVisible(composer)) {
    composer.focus({ preventScroll: true });
    return;
  }
  const main = document.querySelector<HTMLElement>('[data-surface="main"]');
  main?.focus({ preventScroll: true });
}

const OverlayFocusContext = createContext<RefObject<HTMLElement | null> | null>(null);

/**
 * Wraps `Dialog` / `Sheet` roots so the previously focused element is captured on every
 * `closed -> open` transition — before Radix commits children or `autoFocus` moves focus —
 * even when `DialogContent` stays mounted between openings or has no `<*Trigger>`.
 */
export function useOverlayFocusCapture(
  open: boolean | undefined,
  onOpenChange?: (open: boolean) => void,
): {
  prevFocusRef: RefObject<HTMLElement | null>;
  handleOpenChange: (next: boolean) => void;
} {
  const prevFocusRef = useRef<HTMLElement | null>(null);
  const wasOpenRef = useRef(false);

  if (open && !wasOpenRef.current) {
    prevFocusRef.current = capturePriorFocus();
  }
  if (open !== undefined) {
    wasOpenRef.current = open;
  }

  const handleOpenChange = (next: boolean) => {
    if (next && !wasOpenRef.current) {
      prevFocusRef.current = capturePriorFocus();
    }
    wasOpenRef.current = next;
    onOpenChange?.(next);
  };

  return { prevFocusRef, handleOpenChange };
}

export function OverlayFocusProvider({
  prevFocusRef,
  children,
}: {
  prevFocusRef: RefObject<HTMLElement | null>;
  children: ReactNode;
}) {
  return createElement(OverlayFocusContext.Provider, { value: prevFocusRef }, children);
}

/**
 * Restores focus on Dialog/Sheet close even when controlled without a `<*Trigger>`.
 * If the prior element disappeared (closed dropdown item, palette, or `BODY`), falls back
 * to the visible composer or `[data-surface="main"]` so keyboard focus never drops to `BODY`.
 */
export function useOverlayCloseAutoFocus(
  onCloseAutoFocus?: (event: Event) => void,
): (event: Event) => void {
  const prevFocusRef = useContext(OverlayFocusContext);

  return (event: Event) => {
    onCloseAutoFocus?.(event);
    if (event.defaultPrevented) return;
    event.preventDefault();
    // Another dialog opened meanwhile (command that opens one): the focus is already its own.
    if (document.querySelector('[role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"]')) return;
    const prev = prevFocusRef?.current ?? null;
    if (prev !== null && isFocusableVisible(prev)) {
      prev.focus({ preventScroll: true });
    } else {
      focusFallbackTarget();
    }
  };
}
