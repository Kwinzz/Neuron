import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { DraftContextPreview } from "@/components/context/DraftContextPreview";
import type { AgentKind } from "@/bindings/AgentKind";
import type { Attachment } from "@/bindings/Attachment";
import type { GroupMemberInput } from "@/bindings/GroupMemberInput";
import type { RemoteHost } from "@/bindings/RemoteHost";
import { AlertTriangle, FolderGit2, Infinity as Loop, MessageSquarePlus } from "lucide-react";
import { AgentAccessNotice } from "@/components/chat/AgentAccessNotice";
import { ChatSettingsBar } from "@/components/chat/ChatSettingsBar";
import { Button } from "@/components/ui/button";
import { DeviceBadge } from "@/components/ui/DeviceBadge";
import { Input } from "@/components/ui/input";
import { cn } from "cn";
import { startChatWithDevices, validateCrossDevice } from "@/lib/crossDevice";
import { GROUP_AGENTS, groupHandles } from "@/lib/group";
import { deviceOfProject } from "@/lib/deviceRouting";
import { IS_PHONE_APP } from "@/lib/platform";
import { ipc, ipcErrorMessage } from "@/lib/ipc";
import { readChatDefaults, saveChatDefaults } from "@/lib/chatDefaults";
import { sanitizeEffort } from "@/lib/modelEffort";
import { type ChatSettings, permissionLabel } from "@/lib/models";
import { useDashboard } from "@/stores/dashboard";
import { useFreshCapabilities } from "@/hooks/useFreshCapabilities";
import { useDevices } from "@/stores/devices";
import { useLive } from "@/stores/live";
import { findModel, useDeviceProviders, useModels } from "@/stores/models";
import { useNav } from "@/stores/nav";
import { toast } from "@/stores/toast";
import { useUi } from "@/stores/ui";
import { Composer } from "./Composer";
import { DraftLaunchOptions } from "./DraftLaunchOptions";
import { DraftParticipants } from "./DraftParticipants";
import {
  DEFAULT_QUOTA_LIMIT_PCT,
  needsNonstopPermissionWarning,
  QUOTA_LIMIT_CHOICES,
} from "./group/nonstopMeta";
import { t } from "@/i18n";

const EMPTY_HOSTS: readonly RemoteHost[] = [];
const NO_GUESTS: GroupMemberInput[] = [];

/** Empty chat: pick model / reasoning / permissions, type, and the chat is created on send. */
export function DraftChat({
  projectId,
  agent,
  device,
  initialNonstop = false,
}: {
  projectId: string | null;
  agent?: AgentKind;
  /** Paired computer preselected for a chat outside any project. */
  device?: string;
  /** Pre-enable 24/7 autonomous mode (e.g. launched from the Project page). */
  initialNonstop?: boolean;
}) {
  const view = useUi((s) => s.view);
  const project = useNav((s) => (projectId ? s.projects.find((p) => p.id === projectId) : undefined));
  const projectDevice = deviceOfProject(projectId);
  const hosts = useDevices((s) => s.devices?.hosts) ?? EMPTY_HOSTS;
  const capabilities = useDevices((s) => s.capabilities);
  const [pickedWorkspaceDevice, setPickedWorkspaceDevice] = useState<string | null>(device ?? null);
  // The phone runs nothing itself: without a choice, a chat outside a project goes to a connected computer.
  const phoneHost = IS_PHONE_APP ? (hosts.find((h) => h.connected) ?? hosts[0])?.nodeId ?? null : null;
  const [pickedAiDevice, setPickedAiDevice] = useState<string | null | undefined>(undefined);
  const [splitDevices, setSplitDevices] = useState(false);
  const workspaceDevice = projectId ? projectDevice : (pickedWorkspaceDevice ?? phoneHost);
  // By default AI runs on the same device as the workspace; split mode lets the user pick a separate AI host.
  const aiDevice = splitDevices && pickedAiDevice !== undefined ? pickedAiDevice : workspaceDevice;
  const canSplitDevices = hosts.length > 0 && (!IS_PHONE_APP || hosts.length > 1);

  // Reset manual AI override when switching projects.
  useEffect(() => {
    setPickedAiDevice(undefined);
    setSplitDevices(false);
  }, [projectId]);

  const deviceNameOf = useCallback(
    (id: string | null) =>
      id ? (hosts.find((h) => h.nodeId === id)?.name ?? t("shell.unknownDevice")) : t("chat.thisPc"),
    [hosts],
  );
  const [settings, setSettings] = useState<ChatSettings>(() => {
    const defaults = readChatDefaults();
    if (!agent || defaults.agent === agent) return defaults;
    return { ...defaults, agent, model: null, effort: null };
  });
  // The other agents of a group chat (the first one is the draft's own agent): all on the computer that has the files.
  const [addedGuests, setGuests] = useState<GroupMemberInput[]>(NO_GUESTS);
  const sameDevice = aiDevice === workspaceDevice && (aiDevice !== null || !IS_PHONE_APP);
  const hostCaps = aiDevice === null ? undefined : capabilities[aiDevice];
  const canGroup =
    sameDevice && GROUP_AGENTS.includes(settings.agent) && (aiDevice === null || hostCaps?.groupChats === true);
  // Known (not still loading), and too old to start one.
  const groupNeedsUpdate = sameDevice && hostCaps !== undefined && !hostCaps?.groupChats;
  const guests = canGroup ? addedGuests : NO_GUESTS;
  const isGroup = guests.length > 0;
  const canNonstop = canGroup && (aiDevice === null || hostCaps?.groupNonstop === true);
  const [nonstopEnabled, setNonstopEnabled] = useState(Boolean(initialNonstop));
  const [nonstopGoal, setNonstopGoal] = useState("");
  const [nonstopQuotaLimit, setNonstopQuotaLimit] = useState<number>(DEFAULT_QUOTA_LIMIT_PCT);
  const useNonstop = canNonstop && nonstopEnabled;
  const startAsGroup = isGroup || useNonstop;
  const members = useMemo<GroupMemberInput[]>(
    () => [{ agent: settings.agent, model: settings.model, effort: settings.effort }, ...guests],
    [guests, settings.agent, settings.effort, settings.model],
  );
  const [cwd, setCwd] = useState<string>("");
  const manualCwdRef = useRef(false);

  // Sync the draft's agent when started with an explicit agent (e.g. from Ctrl+K) while DraftChat is already mounted.
  useEffect(() => {
    if (view.kind !== "draft" || !view.agent) return;
    const target = view.agent;
    setSettings((cur) => (cur.agent === target ? cur : { ...cur, agent: target, model: null, effort: null }));
  }, [view]);

  // Keep the chosen model & effort valid once the AI device's catalog is loaded (and when switching device).
  const deviceProviders = useDeviceProviders(aiDevice);
  const providersLoaded = useModels((s) => (aiDevice ? Boolean(s.remoteLoaded[aiDevice]) : s.loaded));
  const lastCheckedDeviceRef = useRef<string | null | undefined>(undefined);
  useEffect(() => {
    if (lastCheckedDeviceRef.current === aiDevice) return;
    if (!providersLoaded || deviceProviders.length === 0) return;
    lastCheckedDeviceRef.current = aiDevice;
    let sanitizedLocal: ChatSettings | null = null;
    setSettings((cur) => {
      const currentProvider = deviceProviders.find((p) => p.agent === cur.agent);
      // Display an available built-in CLI if the default isn't installed, without overwriting the saved preference.
      if (!agent && currentProvider && !currentProvider.available) {
        const firstAvailable = deviceProviders.find((p) => p.available && GROUP_AGENTS.includes(p.agent));
        if (firstAvailable) {
          return { ...cur, agent: firstAvailable.agent, model: null, effort: null };
        }
      }
      if (cur.model !== null && !findModel(deviceProviders, cur.agent, cur.model)) {
        return { ...cur, model: null, effort: null };
      }
      const nextEffort = sanitizeEffort(deviceProviders, cur.agent, cur.model, cur.effort);
      if (nextEffort !== cur.effort) {
        const next = { ...cur, effort: nextEffort };
        if (aiDevice === null) sanitizedLocal = next;
        return next;
      }
      return cur;
    });
    if (sanitizedLocal) saveChatDefaults(sanitizedLocal);
    setGuests((cur) =>
      cur.some((m) => m.model !== null && !findModel(deviceProviders, m.agent, m.model))
        ? cur.map((m) => (findModel(deviceProviders, m.agent, m.model) ? m : { ...m, model: null, effort: null }))
        : cur,
    );
  }, [aiDevice, deviceProviders, providersLoaded]);

  useEffect(() => {
    if (projectId) return;
    let cancelled = false;
    manualCwdRef.current = false;
    setCwd("");
    ipc
      .defaultCwd(workspaceDevice)
      .then((dir) => {
        if (!cancelled && !manualCwdRef.current) setCwd(dir);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [projectId, workspaceDevice]);

  const onSettings = useCallback((next: ChatSettings) => {
    setSettings(next);
    saveChatDefaults(next);
  }, []);

  const browse = useCallback(async () => {
    try {
      const picked = await ipc.pickDirectory(cwd || undefined);
      if (picked) {
        manualCwdRef.current = true;
        setCwd(picked);
      }
    } catch (err) {
      toast({ tone: "danger", title: t("chat.folderUnavailable"), description: ipcErrorMessage(err) });
    }
  }, [cwd]);

  useFreshCapabilities(workspaceDevice === aiDevice ? null : workspaceDevice);
  const crossCheck = useMemo(
    () => validateCrossDevice(settings.agent, aiDevice, workspaceDevice, capabilities, (id) => deviceNameOf(id)),
    [settings.agent, aiDevice, workspaceDevice, capabilities, deviceNameOf],
  );

  const submit = useCallback(
    async (text: string, attachments: Attachment[]) => {
      if (!crossCheck.ok) {
        toast({
          tone: "danger",
          title: t("chat.startChatFailed"),
          description: crossCheck.reason ?? undefined,
        });
        return false;
      }
      try {
        const wantedPlanBypass = settings.permissionMode === "plan" && Boolean(settings.planAutoApprove);
        const trimmedGoal = nonstopGoal.trim();
        const effectivePrompt = text || (useNonstop ? trimmedGoal : "");
        const chat = startAsGroup
          ? await ipc.createGroupChat(
              {
                members: members.map((m) => ({ ...m, effort: sanitizeEffort(deviceProviders, m.agent, m.model, m.effort) })),
                // Another computer picks its own default folder.
                cwd: projectId || workspaceDevice ? null : cwd || null,
                projectId,
                permissionMode: settings.permissionMode,
                planAutoApprove: wantedPlanBypass,
                prompt: effectivePrompt,
                attachments,
                ...(useNonstop
                  ? {
                      nonstop: {
                        mode: "on" as const,
                        goal: trimmedGoal || effectivePrompt,
                        quotaLimit: nonstopQuotaLimit,
                      },
                    }
                  : {}),
              },
              aiDevice,
            )
          : await startChatWithDevices({
              input: {
                agent: settings.agent,
                cwd: projectId || workspaceDevice ? null : cwd || null,
                model: settings.model,
                effort: sanitizeEffort(deviceProviders, settings.agent, settings.model, settings.effort),
                permissionMode: settings.permissionMode,
                planAutoApprove: wantedPlanBypass,
                title: null,
                projectId,
                prompt: text,
                attachments,
              },
              aiDevice,
              workspaceDevice,
              project: project ?? null,
              workspaceCwd: cwd || null,
            });
        useLive.getState().hydrate([chat]);
        if (wantedPlanBypass && chat.planAutoApprove !== true) {
          toast({
            tone: "warn",
            title: t("chat.planBypassUnsupportedTitle"),
            description: t("chat.planBypassUnsupportedDesc"),
          });
        }
        useUi.getState().focusThread(chat.id);
        void useNav.getState().load();
        useDashboard.getState().scheduleRefresh();
        return true;
      } catch (err) {
        toast({ tone: "danger", title: t("chat.startChatFailed"), description: ipcErrorMessage(err) });
        return false;
      }
    },
    [aiDevice, crossCheck.ok, crossCheck.reason, cwd, deviceProviders, members, nonstopGoal, nonstopQuotaLimit, project, projectId, settings, startAsGroup, useNonstop, workspaceDevice],
  );

  const onMembers = useCallback(
    ([first, ...rest]: GroupMemberInput[]) => {
      if (first) onSettings({ ...settings, agent: first.agent, model: first.model, effort: first.effort });
      setGuests(rest);
    },
    [onSettings, settings],
  );
  const mentionable = useMemo(() => {
    if (!isGroup) return undefined;
    const handles = groupHandles(members, deviceProviders);
    return members.map((m, i) => ({ handle: handles[i] ?? "", agent: m.agent }));
  }, [deviceProviders, isGroup, members]);

  const toggleSplit = useCallback(() => {
    setSplitDevices((prev) => {
      if (prev) {
        setPickedAiDevice(undefined);
        return false;
      }
      setPickedAiDevice(workspaceDevice);
      return true;
    });
  }, [workspaceDevice]);

  const onWorkspaceDevice = useCallback(
    (next: string | null) => {
      setPickedWorkspaceDevice(next);
      // Not split: the AI follows the files.
      if (!splitDevices) setPickedAiDevice(undefined);
    },
    [splitDevices],
  );

  const hasAntigravity = useMemo(() => members.some((m) => m.agent === "antigravity"), [members]);
  const toolbar = useMemo(
    () => (
      <ChatSettingsBar
        value={settings}
        onChange={onSettings}
        device={aiDevice}
        permissionsOnly={isGroup}
        hasAntigravity={hasAntigravity}
      />
    ),
    [aiDevice, hasAntigravity, isGroup, onSettings, settings],
  );

  return (
    <div className="flex min-h-full flex-col px-4 md:px-6">
      <div
        className={cn(
          "mx-auto flex w-full max-w-3xl flex-1 flex-col items-center justify-center text-center",
          useNonstop ? "gap-2 py-3 [@media(min-height:780px)]:gap-3 [@media(min-height:780px)]:py-8" : "gap-3 py-6 [@media(min-height:740px)]:py-12",
        )}
      >
        <div
          className={cn(
            "flex size-11 items-center justify-center rounded-xl border bg-card animate-in fade-in-0 slide-in-from-bottom-2 fill-mode-backwards duration-300 ease-snappy",
            useNonstop && "[@media(max-height:740px)]:hidden",
          )}
        >
          <MessageSquarePlus className="size-5 text-muted-foreground" />
        </div>
        <h2
          className={cn(
            "font-semibold tracking-tight animate-in fade-in-0 slide-in-from-bottom-2 fill-mode-backwards duration-300 ease-snappy",
            useNonstop ? "text-xl [@media(min-height:740px)]:text-2xl" : "text-2xl",
          )}
          style={{ animationDelay: "40ms" }}
        >
          {t("chat.newChat")}
        </h2>
        <p
          className="max-w-md text-sm text-muted-foreground animate-in fade-in-0 slide-in-from-bottom-2 fill-mode-backwards duration-300 ease-snappy"
          style={{ animationDelay: "80ms" }}
        >
          {project ? (
            <span className="inline-flex flex-wrap items-center justify-center gap-1.5">
              <FolderGit2 className="size-4" />
              {t("chat.inProject")} <span className="font-medium text-foreground">{project.name}</span>
              <DeviceBadge device={workspaceDevice} />
            </span>
          ) : (
            t("chat.draftHint")
          )}
        </p>
        {projectId && <DraftContextPreview projectId={projectId} />}
        {canGroup && (
          <div className="flex w-full max-w-2xl flex-col items-center gap-2.5">
            <DraftParticipants members={members} onChange={onMembers} device={aiDevice} />
            {canNonstop && (
            <div className="flex w-full flex-col items-center gap-2">
              <Button
                type="button"
                variant={useNonstop ? "secondary" : "outline"}
                size="sm"
                aria-pressed={useNonstop}
                onClick={() => setNonstopEnabled((v) => !v)}
                className={cn(
                  "gap-1.5",
                  useNonstop && "border-live/45 bg-live/10 text-foreground hover:bg-live/15",
                )}
                title={t("chat.nonstopToggleHint")}
              >
                <Loop className={cn("size-3.5", useNonstop ? "text-live" : "text-muted-foreground")} aria-hidden />
                <span>{t("chat.nonstopTitle")}</span>
              </Button>
              {useNonstop && (
                <div className="flex w-full flex-col gap-2 rounded-xl border border-live/35 bg-card p-2.5 text-left animate-in fade-in-0 slide-in-from-top-1 duration-150">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs text-muted-foreground">{t("chat.nonstopHint")}</span>
                  </div>
                  <div className="flex flex-col gap-1">
                    <label htmlFor="draft-nonstop-goal" className="text-xs font-medium text-foreground">
                      {t("chat.nonstopGoalLabel")}
                    </label>
                    <Input
                      id="draft-nonstop-goal"
                      type="text"
                      value={nonstopGoal}
                      onChange={(e) => setNonstopGoal(e.target.value)}
                      placeholder={t("chat.nonstopGoalPlaceholder")}
                      className="h-8 text-xs"
                    />
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-medium text-foreground">{t("chat.nonstopQuotaLimit")}</span>
                    <div className="flex flex-wrap items-center gap-1" role="group" aria-label={t("chat.nonstopQuotaLimit")}>
                      {QUOTA_LIMIT_CHOICES.map((pct) => (
                        <Button
                          key={pct}
                          type="button"
                          size="xs"
                          variant={nonstopQuotaLimit === pct ? "default" : "outline"}
                          aria-pressed={nonstopQuotaLimit === pct}
                          className="h-6 px-2 font-mono text-[11px] tabular-nums"
                          onClick={() => setNonstopQuotaLimit(pct)}
                        >
                          {t("chat.nonstopQuotaLimitOption", { n: pct })}
                        </Button>
                      ))}
                    </div>
                  </div>
                  {needsNonstopPermissionWarning(settings.permissionMode) && (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-warn/35 bg-warn/10 px-2.5 py-1.5 text-[11px] text-warn">
                      <span className="flex min-w-0 items-center gap-1.5">
                        <AlertTriangle className="size-3.5 shrink-0" aria-hidden />
                        <span className="min-w-0">
                          {t("chat.nonstopPermissionWarn", { mode: permissionLabel(settings.permissionMode) })}
                        </span>
                      </span>
                      <Button
                        type="button"
                        variant="outline"
                        size="xs"
                        className="h-6 shrink-0 border-warn/40 bg-transparent px-2 text-[11px] text-foreground hover:bg-warn/15"
                        onClick={() => onSettings({ ...settings, permissionMode: "auto", planAutoApprove: false })}
                      >
                        {t("chat.nonstopSwitchAuto")}
                      </Button>
                    </div>
                  )}
                </div>
              )}
            </div>
            )}
          </div>
        )}
        {groupNeedsUpdate && (
          <p className="text-xs text-muted-foreground">{t("chat.groupOldHost", { device: deviceNameOf(aiDevice) })}</p>
        )}
        <DraftLaunchOptions
          inProject={projectId !== null}
          aiDevice={aiDevice}
          workspaceDevice={workspaceDevice}
          deviceNameOf={deviceNameOf}
          split={splitDevices}
          canSplit={canSplitDevices}
          onToggleSplit={toggleSplit}
          onAiDevice={setPickedAiDevice}
          onWorkspaceDevice={onWorkspaceDevice}
          cwd={cwd}
          onBrowse={() => void browse()}
          crossError={crossCheck.ok ? null : (crossCheck.reason ?? null)}
        />
      </div>
      {aiDevice === null &&
        [...new Set(members.map((m) => m.agent))].map((a) => <AgentAccessNotice key={a} agent={a} />)}
      <Composer
        threadId={null}
        projectId={projectId}
        slashAgent={settings.agent}
        slashCwd={project ? project.path : cwd || null}
        slashDevice={aiDevice}
        submit={submit}
        toolbar={toolbar}
        participants={mentionable}
        allowEmptySubmit={useNonstop && nonstopGoal.trim().length > 0}
        placeholder={t(
          useNonstop && nonstopGoal.trim().length > 0
            ? "chat.nonstopDraftOptionalPlaceholder"
            : isGroup
              ? "chat.groupPlaceholder"
              : IS_PHONE_APP
                ? "chat.draftPlaceholderMobile"
                : "chat.draftPlaceholder",
        )}
        active={false}
        onSent={noop}
        showPill={false}
        onPillClick={noop}
      />
    </div>
  );
}

function noop() {}
