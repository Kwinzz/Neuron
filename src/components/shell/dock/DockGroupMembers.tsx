import { memo } from "react";
import { Moon } from "lucide-react";
import { cn } from "cn";
import type { GroupMember } from "@/bindings/GroupMember";
import { AgentLogo } from "@/components/ui/AgentLogo";
import { useNow } from "@/hooks/useNow";
import { describeStatus, statusMeta, TONE_BG } from "@/lib/status";
import { useLive } from "@/stores/live";
import { isResting } from "@/views/chat/group/nonstopMeta";
import { restLabel, restTime } from "@/views/chat/group/restLabel";

/** Dock card of a group chat: one line per agent, what it is doing. */
export const DockGroupMembers = memo(function DockGroupMembers({ members }: { members: readonly GroupMember[] }) {
  return (
    <ul className="flex min-w-0 flex-col gap-1 rounded-lg border bg-background px-2 py-1.5">
      {members.map((m) => (
        <MemberLine key={m.threadId} member={m} />
      ))}
    </ul>
  );
});

function MemberLine({ member }: { member: GroupMember }) {
  const status = useLive((s) => s.threads[member.threadId]?.status ?? member.status);
  const detail = useLive((s) => s.threads[member.threadId]?.detail ?? null);
  const rest = member.rest ?? null;
  const now = useNow(rest?.until ? 30_000 : 0);
  const meta = statusMeta(status);
  const resting = rest !== null && isResting(rest, now) && (!meta.active || rest.reason === "user");
  const manual = resting && rest?.reason === "user";
  let label = describeStatus(status, detail);
  if (resting && rest && !meta.active) {
    label = restLabel(rest.reason);
    if (rest.until) label += ` · ${restTime(rest.until, now)}`;
  }
  const dotTone = resting && rest
    ? rest.reason === "quota"
      ? TONE_BG.warn
      : rest.reason === "error"
        ? TONE_BG.danger
        : TONE_BG.muted
    : TONE_BG[meta.tone];

  return (
    <li className="flex min-w-0 items-center gap-1.5 text-xs">
      <AgentLogo agent={member.agent} size={12} className="shrink-0" />
      <span className="shrink-0 text-foreground">{member.handle}</span>
      <span className="min-w-0 flex-1 truncate text-right text-muted-foreground">{label}</span>
      {manual ? <Moon className="size-3 shrink-0 text-muted-foreground" aria-hidden /> : (
        <span className={cn("size-1.5 shrink-0 rounded-full", dotTone)} aria-hidden />
      )}
    </li>
  );
}
