/** Small muted counter shown next to tab labels and section titles. */
export function CountPill({ value }: { value: number }) {
  return (
    <span className="rounded-full bg-muted px-1.5 font-mono text-[10px] tabular-nums text-muted-foreground">
      {value}
    </span>
  );
}
