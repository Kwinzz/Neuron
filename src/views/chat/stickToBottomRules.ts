/** What keeps a chat at its last message, or lets go of it (pure: tested without a page). */

export interface ScrollMove {
  following: boolean;
  nearBottom: boolean;
  movedUp: boolean;
  /** The user is scrolling (wheel, finger, scrollbar, keys), as opposed to the browser or a layout change. */
  byUser: boolean;
}

/**
 * Only the user lets go of the bottom. The browser also moves the view up on its own: when the page gets shorter for an
 * instant (prompt box measured again, block folded) it can't stay past the end.
 */
export function followsAfter({ following, nearBottom, movedUp, byUser }: ScrollMove): boolean {
  if (nearBottom) return true;
  return following && !(movedUp && byUser);
}

/** Keys that may scroll a page up. In a text field, only those that can leave it or reach the page. */
export function mayScrollUp(key: string, shift: boolean, inField: boolean): boolean {
  if (key === "PageUp" || key === "Tab") return true;
  if (inField) return false;
  return key === "ArrowUp" || key === "Home" || (key === " " && shift);
}
