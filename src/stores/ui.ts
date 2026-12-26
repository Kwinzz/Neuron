import { create } from "zustand";
import type { AgentKind } from "@/bindings/AgentKind";

/**
 * - home: Accueil (dashboard)
 * - draft: empty chat, created on its first message (optionally inside a project)
 * - thread: an existing chat
 * - project: a project page (context.md editor, git snapshot, chats)
 * - memory: global memory (~/.neuron/memory.md) and its MCP server
 * - extensions: plugins, skills and MCP servers of every agent
 * - settings: Paramètres
 */
export type ProjectTab = "context" | "chats" | "extensions";
export type ExtensionsTab = "plugins" | "skills" | "mcp" | "store";

export type View =
  | { kind: "home" }
  /** `device`: paired computer preselected for a chat outside any project (phone app). */
  | { kind: "draft"; projectId: string | null; agent?: AgentKind; device?: string; nonstop?: boolean }
  | { kind: "thread"; id: string }
  | { kind: "project"; id: string; tab?: ProjectTab }
  | { kind: "memory" }
  | { kind: "extensions"; tab?: ExtensionsTab }
  | { kind: "settings"; section?: SettingsSectionTarget };

export type SettingsSection =
  | "general"
  | "agents"
  | "context"
  | "devices"
  | "notifications"
  | "updates";

/** Includes legacy section ids (redirected by `resolveSettingsSection`) so existing callers keep working;
 *  `extensions` moved to its own view (`openSettings("extensions")` opens it). */
export type SettingsSectionTarget = SettingsSection | "background" | "shortcuts" | "costs" | "generic" | "extensions";

export function resolveSettingsSection(section?: SettingsSectionTarget): SettingsSection {
  if (!section) return "general";
  if (section === "background") return "general";
  if (section === "shortcuts") return "notifications";
  if (section === "generic") return "agents";
  if (section === "costs") return "updates";
  if (section === "extensions") return "agents";
  return section;
}

const DOCK_KEY = "neuron.dockOpen";

function readDockPref(): boolean {
  try {
    return localStorage.getItem(DOCK_KEY) !== "0";
  } catch {
    return true;
  }
}

function writeDockPref(open: boolean): void {
  try {
    localStorage.setItem(DOCK_KEY, open ? "1" : "0");
  } catch {
    /* storage unavailable — preference simply not persisted */
  }
}

interface UiState {
  view: View;
  paletteOpen: boolean;
  /** Keyboard shortcuts help dialog. */
  shortcutsOpen: boolean;
  dockOpen: boolean;
  /** Chat currently open (dock highlight, attention suppression). */
  focusedThreadId: string | null;
  /** Project filter selected for the dock (null = all). */
  selectedProjectId: string | null;
  /** Dock cards showing their sub-agents' terminals (this session only). */
  dockExpanded: Record<string, boolean>;

  navigate: (view: View) => void;
  setPaletteOpen: (open: boolean) => void;
  setShortcutsOpen: (open: boolean) => void;
  /** Open Paramètres (optionally on a section; legacy ids are redirected). */
  openSettings: (section?: SettingsSectionTarget) => void;
  togglePalette: () => void;
  setDockOpen: (open: boolean) => void;
  toggleDock: () => void;
  /** Open an empty chat (inside `projectId` and/or with `agent` when given, on `device` outside a project). No dialog:
   *  the chat is created on send. */
  startChat: (projectId?: string | null, agent?: AgentKind, device?: string) => void;
  /** Open an empty chat pre-configured for 24/7 autonomous mode (1 to 4 AIs). */
  startNonstop: (projectId?: string | null, device?: string) => void;
  /** Open a project page. */
  openProject: (id: string, tab?: ProjectTab) => void;
  /** Open an existing chat (null = back to Accueil). */
  focusThread: (id: string | null) => void;
  selectProject: (id: string | null) => void;
  setDockExpanded: (threadId: string, expanded: boolean) => void;
}

export const useUi = create<UiState>((set, get) => ({
  view: { kind: "home" },
  paletteOpen: false,
  shortcutsOpen: false,
  dockOpen: readDockPref(),
  focusedThreadId: null,
  selectedProjectId: null,
  dockExpanded: {},

  navigate: (view) => set({ view, paletteOpen: false, focusedThreadId: view.kind === "thread" ? view.id : null }),
  setPaletteOpen: (paletteOpen) => set({ paletteOpen }),
  setShortcutsOpen: (shortcutsOpen) => set({ shortcutsOpen, paletteOpen: false }),
  openSettings: (section) =>
    get().navigate(
      section === "extensions"
        ? { kind: "extensions" }
        : section
          ? { kind: "settings", section: resolveSettingsSection(section) }
          : { kind: "settings" },
    ),
  togglePalette: () => set({ paletteOpen: !get().paletteOpen }),
  setDockOpen: (dockOpen) => {
    writeDockPref(dockOpen);
    set({ dockOpen });
  },
  toggleDock: () => get().setDockOpen(!get().dockOpen),
  startChat: (projectId = null, agent, device) =>
    get().navigate({ kind: "draft", projectId, ...(agent ? { agent } : {}), ...(device ? { device } : {}) }),
  startNonstop: (projectId = null, device) =>
    get().navigate({ kind: "draft", projectId, nonstop: true, ...(device ? { device } : {}) }),
  openProject: (id, tab) => get().navigate(tab ? { kind: "project", id, tab } : { kind: "project", id }),
  focusThread: (id) => get().navigate(id ? { kind: "thread", id } : { kind: "home" }),
  selectProject: (selectedProjectId) => set({ selectedProjectId }),
  setDockExpanded: (threadId, expanded) => set({ dockExpanded: { ...get().dockExpanded, [threadId]: expanded } }),
}));
