import { memo } from "react";
import { cn } from "cn";
import type { GroupMember } from "@/bindings/GroupMember";
import { AgentLogo } from "@/components/ui/AgentLogo";
import { useNow } from "@/hooks/useNow";
import { locale, t } from "@/i18n";
import { describeStatus, statusMeta, TONE_BG } from "@/lib/status";
import { useLive } from "@/stores/live";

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
  const now = useNow(rest ? 30_000 : 0);
  const meta = statusMeta(status);
  const resting = !meta.active && rest !== null && rest.until > now;
  const label = resting && rest
    ? `${rest.reason === "quota" ? t("chat.nonstopRestQuota") : rest.reason === "error" ? t("chat.nonstopRestError") : t("chat.nonstopRestIdle")} · ${new Date(rest.until).toLocaleTimeString(locale(), { hour: "2-digit", minute: "2-digit" })}`
    : describeStatus(status, detail);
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
      <span className={cn("size-1.5 shrink-0 rounded-full", dotTone)} aria-hidden />
    </li>
  );
}
