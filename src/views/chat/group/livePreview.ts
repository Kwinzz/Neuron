/**
 * Pure rolling-tail preview extractor for `MemberLiveCard` (kept free of app/DOM imports for `node --test`).
 * Keeps collapsed group-card rendering O(1) even when 3 AIs stream 20+ KB concurrently, while showing
 * the latest lines being written so the streaming caret stays visible.
 */
import { stripAppDirectives } from "../../../lib/appDirectives.ts";
import { stripSummaryLine } from "../../../lib/turnSummary.ts";

/** Bound the regex/sanitization window so cleaning never scans 20 KB on every streaming frame. */
const TAIL_SCAN_CHARS = 1200;
/** Maximum characters rendered in the collapsed 4-line preview (~3.5 wrapped lines so the caret stays visible). */
const DEFAULT_MAX_CHARS = 260;
/** Maximum trailing non-empty lines kept in the collapsed preview. */
const MAX_PREVIEW_LINES = 4;

export function extractLivePreview(rawText: string, streaming: boolean, maxChars = DEFAULT_MAX_CHARS): string {
  if (!rawText) return "";
  const truncatedHead = rawText.length > TAIL_SCAN_CHARS;
  const slice = truncatedHead ? rawText.slice(-TAIL_SCAN_CHARS) : rawText;
  const cleaned = stripAppDirectives(stripSummaryLine(slice), streaming).trim();
  if (!cleaned) return "";

  const rawLines = cleaned.split(/\r?\n/);
  const tailLines: string[] = [];
  for (let i = rawLines.length - 1; i >= 0 && tailLines.length < MAX_PREVIEW_LINES; i--) {
    const line = rawLines[i]!.trim();
    if (line.length > 0) tailLines.push(line);
  }
  tailLines.reverse();
  let joined = tailLines.join("\n");
  let clipped = truncatedHead || tailLines.length < rawLines.filter((l) => l.trim().length > 0).length;

  if (joined.length > maxChars) {
    let start = joined.length - maxChars;
    const nextSpace = joined.indexOf(" ", start);
    if (nextSpace > start && nextSpace - start < 24) start = nextSpace + 1;
    joined = joined.slice(start).trimStart();
    clipped = true;
  }

  return clipped ? `… ${joined}` : joined;
}
