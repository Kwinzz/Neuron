import { type UIEvent, memo, useEffect, useMemo, useState } from "react";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import { parseUnifiedDiff } from "./diffRows";
import { t } from "@/i18n";

/** Rows shown before « Afficher tout ». */
const VISIBLE_ROWS = 300;
/**
 * First-paint batch: the `max-h-[420px]` box shows ~21 lines (`leading-5` = 20 px), so 24 rows already reach the
 * exact final height of 420 px on Frame 1 while cutting DOM creation and layout by >60% on open (no ~118 ms hitch).
 */
const INITIAL_ROWS = 24;
/** Additional rows hydrated after the 150 ms open animation settles, and appended as the user scrolls. */
const ROW_CHUNK = 60;
/** Distance to the end of the created rows (px) that adds the next ones. */
const GROW_MARGIN_PX = 600;

const ROW_TONE = {
  add: "bg-ok/10 text-foreground",
  del: "bg-destructive/10 text-foreground",
  ctx: "text-muted-foreground",
} as const;
const MARK = { add: "+", del: "−", ctx: " " } as const;
const MARK_TONE = { add: "text-ok", del: "text-destructive", ctx: "text-muted-foreground/50" } as const;

/** Code block of a file modification: line numbers, added/removed lines, collapsed unchanged parts. */
export const UnifiedDiff = memo(function UnifiedDiff({ diff, truncated }: { diff: string; truncated?: boolean }) {
  const [expanded, setExpanded] = useState(false);
  const { rows, digits } = useMemo(() => {
    const parsed = parseUnifiedDiff(diff);
    let maxNo = 0;
    for (const r of parsed) {
      if (r.kind === "gap") continue;
      if (r.oldNo !== null && r.oldNo > maxNo) maxNo = r.oldNo;
      if (r.newNo !== null && r.newNo > maxNo) maxNo = r.newNo;
    }
    return { rows: parsed, digits: Math.max(2, String(maxNo).length) };
  }, [diff]);

  const limit = expanded ? rows.length : Math.min(rows.length, VISIBLE_ROWS);
  const [created, setCreated] = useState(INITIAL_ROWS);

  // Hydrate the rest of the first chunk after the 150 ms open transition settles so scrolling is immediate without
  // blocking the first paint on mount (max-h-[420px] keeps box height unchanged).
  useEffect(() => {
    if (created >= Math.min(limit, ROW_CHUNK)) return;
    const timer = window.setTimeout(() => {
      setCreated((prev) => Math.max(prev, Math.min(limit, ROW_CHUNK)));
    }, 180);
    return () => window.clearTimeout(timer);
  }, [created, limit]);

  const visible = rows.slice(0, Math.min(created, limit));
  const oldColWidth = `calc(${digits}ch + 1.125rem)`;
  const newColWidth = `calc(${digits}ch + 0.5rem)`;

  const onScroll = (e: UIEvent<HTMLDivElement>) => {
    const el = e.currentTarget;
    if (created < limit && el.scrollHeight - el.scrollTop - el.clientHeight < GROW_MARGIN_PX) {
      setCreated(created + ROW_CHUNK * 2);
    }
  };

  return (
    <div className="flex min-w-0 flex-col">
      {/* Flat flex rows instead of an HTML <table>: single-pass layout, no border-collapse pass, full-width highlight via w-max min-w-full. */}
      <div
        onScroll={onScroll}
        className="max-h-[420px] overflow-auto [overflow-anchor:none] [contain:layout_style] font-mono text-xs leading-5 select-text"
      >
        <div className="min-w-full w-max">
          {visible.map((row, i) =>
            row.kind === "gap" ? (
              <div key={i} className="bg-muted/40 px-3 py-0.5 text-[11px] text-muted-foreground select-none">
                ⋯ {row.count != null ? t("chat.unchangedLines", { n: row.count }) : ""}
              </div>
            ) : (
              <div key={i} className={cn("flex", ROW_TONE[row.kind])}>
                <span
                  className="shrink-0 select-none pl-3 pr-1.5 text-right tabular-nums text-muted-foreground/60"
                  style={{ width: oldColWidth }}
                >
                  {row.oldNo ?? ""}
                </span>
                <span
                  className="shrink-0 select-none pr-2 text-right tabular-nums text-muted-foreground/60"
                  style={{ width: newColWidth }}
                >
                  {row.newNo ?? ""}
                </span>
                <span className={cn("w-4 shrink-0 select-none", MARK_TONE[row.kind])}>{MARK[row.kind]}</span>
                <span className="whitespace-pre pr-3">{row.text || " "}</span>
              </div>
            ),
          )}
        </div>
      </div>
      {(rows.length > VISIBLE_ROWS || truncated) && (
        <div className="flex items-center gap-3 border-t px-3 py-1.5 text-[11px] text-muted-foreground">
          {rows.length > VISIBLE_ROWS && (
            <Button
              variant="link"
              size="xs"
              onClick={() => setExpanded((v) => !v)}
              className="h-auto px-0 text-muted-foreground hover:text-foreground active:translate-y-0"
            >
              {expanded ? t("chat.collapse") : t("chat.showAllLines", { n: rows.length })}
            </Button>
          )}
          {truncated && <span>{t("chat.diffTruncated")}</span>}
        </div>
      )}
    </div>
  );
});
