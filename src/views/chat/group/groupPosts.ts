import type { ChatItem } from "../../../bindings/ChatItem.ts";
import { stripSummaryLine } from "../../../lib/turnSummary.ts";

/** An immediate post has no work yet. A silent turn ending can deliver its work separately.
 * Only combine adjacent entries for the same participant, leaving the event history intact. */
export function foldGroupWork(items: ChatItem[]): ChatItem[] {
  let visible: ChatItem[] | undefined;
  for (let i = 0; i < items.length; i++) {
    const item = items[i]!;
    if (item.kind === "group_post" && !stripSummaryLine(item.text).trim()) {
      visible ??= items.slice(0, i);
      if (!item.work || (!item.work.tools && !item.work.files)) continue;
      const previous = visible.at(-1);
      if (
        previous?.kind === "group_post" &&
        previous.author.threadId === item.author.threadId &&
        !previous.work &&
        previous.text.trim()
      ) {
        visible[visible.length - 1] = { ...previous, work: item.work };
        continue;
      }
      visible.push(item.text ? { ...item, text: "" } : item);
      continue;
    }
    visible?.push(item);
  }
  return visible ?? items;
}
