import { memo } from "react";
import { Infinity as Loop, ListChecks, Play, Repeat2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from "@/components/ui/popover";
import { locale, t } from "@/i18n";
import { deviceOfThread } from "@/lib/deviceRouting";
import { turnChoices } from "@/lib/group";
import { ipc, ipcErrorMessage } from "@/lib/ipc";
import { useLive } from "@/stores/live";
import { toast } from "@/stores/toast";
import { GroupMemberChip } from "./GroupMemberChip";
import { GroupQuotas } from "./GroupQuotas";
import { GroupTasksPanel } from "./GroupTasksPanel";
import { resumeGroup } from "./groupActions";

const WORK_HOURS = [1, 2, 4, 8];

const SMALL = "h-7 shrink-0 gap-1.5 px-2 text-xs font-normal text-muted-foreground tabular-nums hover:text-foreground";

/** Above the message box: the participants, their turns, tasks and quotas, and « Continuer » when the group waits. */
export const GroupMembersBar = memo(function GroupMembersBar({ threadId }: { threadId: string }) {
  const group = useLive((s) => s.threads[threadId]?.group ?? null);
  if (!group) return null;
  const turn = Math.max(0, ...group.members.map((m) => m.turns));
  const done = group.tasks.filter((task) => task.status === "done").length;
  const doing = group.tasks.some((task) => task.status === "doing");
  const waiting = group.phase === "paused" || group.phase === "stopped";

  // Absent on an older host: the choice isn't offered.
  const canWork = group.workUntil !== undefined;
  const until = group.workUntil
    ? new Date(group.workUntil).toLocaleTimeString(locale(), { hour: "2-digit", minute: "2-digit" })
    : null;

  const setWork = (value: string) => {
    ipc
      .setGroupWork(threadId, value === "0" ? null : Number(value) * 60)
      .catch((err: unknown) =>
        toast({ tone: "danger", title: t("chat.settingNotApplied"), description: ipcErrorMessage(err) }),
      );
  };

  const setLimit = (value: string) => {
    ipc
      .setGroupTurns(threadId, Number(value))
      .catch((err: unknown) =>
        toast({ tone: "danger", title: t("chat.settingNotApplied"), description: ipcErrorMessage(err) }),
      );
  };

  return (
    <div className="@container mb-1.5 flex min-w-0 flex-col rounded-xl border bg-card px-1.5 py-1">
      <div className="flex min-w-0 flex-wrap items-center gap-1">
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-0.5">
          {group.members.map((m, idx) => (
            <GroupMemberChip key={m.threadId} member={m} threadId={threadId} isLead={idx === 0} />
          ))}
        </div>

        <div className="ml-auto flex shrink-0 items-center gap-1">
          {group.tasks.length > 0 && (
            <Popover>
              <PopoverTrigger asChild>
                <Button variant="ghost" size="sm" className={SMALL} title={t("chat.groupTasks")} aria-label={t("chat.groupTasks")}>
                  <ListChecks className={doing ? "size-3.5 text-live" : "size-3.5"} />
                  {done}/{group.tasks.length}
                </Button>
              </PopoverTrigger>
              <PopoverContent align="end" side="top" className="w-96 max-w-[calc(100vw-2rem)]">
                <PopoverTitle>{t("chat.groupTasks")}</PopoverTitle>
                <GroupTasksPanel tasks={group.tasks} />
              </PopoverContent>
            </Popover>
          )}

          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="sm" className={SMALL} title={t("chat.groupTurnsHint")}>
                <Repeat2 className="size-3.5 sm:hidden" aria-hidden />
                <span className="max-sm:hidden">{t("chat.groupTurn")}</span>
                {turn}/{group.maxTurns || "∞"}
                {until && (
                  <span className="flex items-center gap-1 text-live" title={`${t("chat.groupWork")} · ${t("chat.groupWorkUntil", { time: until })}`}>
                    <Loop className="size-3.5" aria-hidden />
                    <span className="max-sm:hidden">{until}</span>
                  </span>
                )}
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-60">
              <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">{t("chat.groupTurnsHint")}</DropdownMenuLabel>
              <DropdownMenuRadioGroup value={String(group.maxTurns)} onValueChange={setLimit}>
                {turnChoices(group.maxTurns).map((n) => (
                  <DropdownMenuRadioItem key={n} value={String(n)}>
                    {t("chat.groupTurnsOption", { n })}
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
              {canWork && (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuLabel className="flex flex-col gap-0.5 text-xs font-normal text-muted-foreground">
                    <span className="text-foreground">{t("chat.groupWork")}</span>
                    {t("chat.groupWorkHint")}
                  </DropdownMenuLabel>
                  <DropdownMenuRadioGroup value={until ? "on" : "0"} onValueChange={setWork}>
                    <DropdownMenuRadioItem value="0">{t("chat.groupWorkOff")}</DropdownMenuRadioItem>
                    {until && <DropdownMenuRadioItem value="on" disabled>{t("chat.groupWorkUntil", { time: until })}</DropdownMenuRadioItem>}
                    {WORK_HOURS.map((n) => (
                      <DropdownMenuRadioItem key={n} value={String(n)}>
                        {t("chat.groupWorkFor", { n })}
                      </DropdownMenuRadioItem>
                    ))}
                  </DropdownMenuRadioGroup>
                </>
              )}
            </DropdownMenuContent>
          </DropdownMenu>

          {waiting && (
            <Button
              size="sm"
              className="h-7 shrink-0 animate-in fade-in-0 duration-150"
              title={t(group.phase === "paused" ? "chat.groupPausedHint" : "chat.groupStoppedHint")}
              onClick={() => void resumeGroup(threadId)}
            >
              <Play className="fill-current" />
              {t("chat.groupContinue")}
            </Button>
          )}
        </div>
      </div>
      <GroupQuotas members={group.members} device={deviceOfThread(threadId)} />
    </div>
  );
});
