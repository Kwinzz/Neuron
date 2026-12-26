import { useEffect, useMemo, useState } from "react";
import { Loader2, Plus, UserPlus, X } from "lucide-react";
import type { AgentKind } from "@/bindings/AgentKind";
import type { GroupMemberInput } from "@/bindings/GroupMemberInput";
import { EffortPicker } from "@/components/chat/EffortPicker";
import { ModelPicker } from "@/components/chat/ModelPicker";
import { AgentLogo } from "@/components/ui/AgentLogo";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { t } from "@/i18n";
import { GROUP_AGENTS, groupHandles, MAX_GROUP_MEMBERS } from "@/lib/group";
import { ipc, ipcErrorMessage } from "@/lib/ipc";
import { effectiveEffort, pickModelChoice, sanitizeEffort } from "@/lib/modelEffort";
import { useChat } from "@/stores/chat";
import { useLive } from "@/stores/live";
import { useDeviceProviders } from "@/stores/models";
import { useNav } from "@/stores/nav";
import { toast } from "@/stores/toast";

interface ExistingParticipant {
  agent: AgentKind;
  model: string | null;
  handle: string;
}

interface AddMembersDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  threadId: string;
  device: string | null;
  existing: readonly ExistingParticipant[];
  convertingSingle: boolean;
}

/** Add 1..(MAX_GROUP_MEMBERS - existing) AIs to a running group or convert a single chat into a group. */
export function AddMembersDialog({
  open,
  onOpenChange,
  threadId,
  device,
  existing,
  convertingSingle,
}: AddMembersDialogProps) {
  const providers = useDeviceProviders(device);
  const usable = useMemo(
    () => GROUP_AGENTS.filter((a) => providers.find((p) => p.agent === a)?.available ?? true),
    [providers],
  );
  const maxNew = Math.max(0, MAX_GROUP_MEMBERS - existing.length);

  const pickDefaultAgent = (taken: readonly AgentKind[]): AgentKind => {
    const pool = usable.length > 0 ? usable : GROUP_AGENTS;
    return pool.find((a) => !taken.includes(a)) ?? pool[0] ?? "claude_code";
  };

  const [draft, setDraft] = useState<GroupMemberInput[]>([]);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!open) return;
    setSubmitting(false);
    const agent = pickDefaultAgent(existing.map((e) => e.agent));
    setDraft([{ agent, model: null, effort: null }]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, threadId]);

  const predictedHandles = useMemo(() => {
    const combined = [
      ...existing.map((e) => ({ agent: e.agent, model: e.model })),
      ...draft.map((m) => ({ agent: m.agent, model: m.model })),
    ];
    return groupHandles(combined, providers).slice(existing.length);
  }, [draft, existing, providers]);

  const addRow = () => {
    if (draft.length >= maxNew) return;
    const taken = [...existing.map((e) => e.agent), ...draft.map((m) => m.agent)];
    setDraft((cur) => [...cur, { agent: pickDefaultAgent(taken), model: null, effort: null }]);
  };

  const updateRow = (index: number, next: GroupMemberInput) => {
    setDraft((cur) => cur.map((m, i) => (i === index ? next : m)));
  };

  const removeRow = (index: number) => {
    setDraft((cur) => cur.filter((_, i) => i !== index));
  };

  const submit = async () => {
    if (submitting || draft.length === 0) return;
    setSubmitting(true);
    try {
      const payload = draft.map((m) => ({
        ...m,
        effort: sanitizeEffort(providers, m.agent, m.model, m.effort),
      }));
      const updated = await ipc.addGroupMembers(threadId, payload);
      useLive.getState().hydrate([updated]);
      if (convertingSingle) {
        useChat.getState().forget(threadId);
        void useChat.getState().load(threadId, true);
      }
      void useNav.getState().load();
      onOpenChange(false);
    } catch (err) {
      toast({
        tone: "danger",
        title: t("chat.groupAddMemberFailed"),
        description: ipcErrorMessage(err),
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => !submitting && onOpenChange(next)}>
      <DialogContent
        className="max-h-[90vh] overflow-y-auto sm:max-w-lg"
        onEscapeKeyDown={(e) => {
          if (submitting) e.preventDefault();
        }}
        onPointerDownOutside={(e) => {
          if (submitting) e.preventDefault();
        }}
      >
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <UserPlus className="size-4 text-muted-foreground" aria-hidden />
            <span>{t("chat.groupAddMemberTitle")}</span>
          </DialogTitle>
          <DialogDescription>
            {convertingSingle ? t("chat.groupConvertSingleDesc") : t("chat.groupAddMemberDesc")}
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-3">
          {existing.length > 0 && (
            <div className="flex flex-col gap-1.5">
              <span className="text-xs font-medium text-muted-foreground">{t("chat.groupCurrentMembers")}</span>
              <div className="flex flex-wrap gap-1.5">
                {existing.map((m, i) => (
                  <span
                    key={`${m.handle}-${i}`}
                    className="inline-flex items-center gap-1.5 rounded-md border bg-muted/40 px-2 py-1 text-xs text-muted-foreground"
                  >
                    <AgentLogo agent={m.agent} size={13} className="shrink-0" />
                    <span className="max-w-36 truncate">{m.handle}</span>
                  </span>
                ))}
              </div>
            </div>
          )}

          <ul className="flex flex-col divide-y rounded-xl border bg-card">
            {draft.map((m, i) => (
              <li key={i} className="flex min-w-0 flex-wrap items-center gap-2 px-3 py-2">
                <AgentLogo agent={m.agent} size={16} className="shrink-0" />
                <span className="min-w-0 flex-1 truncate text-sm font-medium text-foreground">
                  {predictedHandles[i] ?? ""}
                </span>
                <ModelPicker
                  agent={m.agent}
                  model={m.model}
                  agents={GROUP_AGENTS}
                  device={device}
                  onChange={(agent, next) => {
                    const { model, effort } = pickModelChoice(
                      next,
                      effectiveEffort(providers, m.agent, m.model, m.effort),
                    );
                    updateRow(i, { agent, model, effort });
                  }}
                />
                <EffortPicker
                  agent={m.agent}
                  model={m.model}
                  effort={m.effort}
                  device={device}
                  className="h-7 gap-1.5 px-2 text-xs font-normal text-muted-foreground"
                  onChange={(effort, model) => updateRow(i, { ...m, effort, model })}
                />
                {draft.length > 1 && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="size-7 shrink-0 text-muted-foreground"
                    disabled={submitting}
                    aria-label={t("chat.groupRemoveAgent", { name: predictedHandles[i] ?? "" })}
                    onClick={() => removeRow(i)}
                  >
                    <X className="size-3.5" aria-hidden />
                  </Button>
                )}
              </li>
            ))}
          </ul>

          {draft.length < maxNew && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="self-start"
              disabled={submitting}
              onClick={addRow}
            >
              <Plus className="size-3.5" aria-hidden />
              {t("chat.groupAddAnother")}
            </Button>
          )}
        </div>

        <DialogFooter>
          <Button type="button" variant="outline" disabled={submitting} onClick={() => onOpenChange(false)}>
            {t("common.cancel")}
          </Button>
          <Button type="button" disabled={submitting || draft.length === 0} onClick={() => void submit()}>
            {submitting && <Loader2 className="size-3.5 animate-spin" aria-hidden />}
            {t("chat.groupAddMemberAction")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
