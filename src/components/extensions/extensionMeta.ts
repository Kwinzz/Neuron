import type { AgentKind } from "@/bindings/AgentKind";
import type { ExtensionScope } from "@/bindings/ExtensionScope";
import type { McpServerEntry } from "@/bindings/McpServerEntry";
import type { McpTransport } from "@/bindings/McpTransport";
import type { PluginComponents } from "@/bindings/PluginComponents";
import type { PluginEntry } from "@/bindings/PluginEntry";
import type { SkillEntry } from "@/bindings/SkillEntry";
import { t } from "@/i18n";

export const EXTENSION_AGENTS: readonly AgentKind[] = ["claude_code", "antigravity", "codex"];

export function isProjectScope(scope: ExtensionScope): boolean {
  return scope === "project" || scope === "local" || scope === "plugin";
}

export function scopeLabel(scope: ExtensionScope): string {
  switch (scope) {
    case "project":
      return t("extensions.scopeProject");
    case "local":
      return t("extensions.scopeLocal");
    case "plugin":
      return t("extensions.scopePlugin");
    case "user":
      return t("extensions.scopeUser");
    case "builtin":
      return t("extensions.scopeBuiltin");
    case "neuron_managed":
      return t("extensions.scopeNeuron");
  }
}

export function formatTransport(transport: McpTransport): { badge: string; detail: string; isUrl: boolean } {
  switch (transport.kind) {
    case "stdio": {
      const parts = [transport.command, ...transport.args].filter(Boolean);
      return { badge: "stdio", detail: parts.join(" "), isUrl: false };
    }
    case "http":
      return { badge: "http", detail: transport.url, isUrl: true };
    case "sse":
      return { badge: "sse", detail: transport.url, isUrl: true };
  }
}

export function matchesMcpQuery(entry: McpServerEntry, q: string): boolean {
  if (!q) return true;
  const tr = formatTransport(entry.transport);
  return (
    entry.name.toLowerCase().includes(q) ||
    tr.detail.toLowerCase().includes(q) ||
    tr.badge.includes(q) ||
    (entry.pluginName?.toLowerCase().includes(q) ?? false) ||
    entry.envKeys.some((k) => k.toLowerCase().includes(q)) ||
    entry.headerKeys.some((k) => k.toLowerCase().includes(q))
  );
}

export function matchesSkillQuery(entry: SkillEntry, q: string): boolean {
  if (!q) return true;
  return (
    entry.name.toLowerCase().includes(q) ||
    entry.description.toLowerCase().includes(q) ||
    (entry.pluginName?.toLowerCase().includes(q) ?? false) ||
    entry.filePath.toLowerCase().includes(q)
  );
}

export function matchesPluginQuery(entry: PluginEntry, q: string): boolean {
  if (!q) return true;
  return (
    entry.id.toLowerCase().includes(q) ||
    (entry.displayName?.toLowerCase().includes(q) ?? false) ||
    entry.description.toLowerCase().includes(q) ||
    (entry.author?.toLowerCase().includes(q) ?? false) ||
    (entry.category?.toLowerCase().includes(q) ?? false)
  );
}

/** Chips describing what a plugin brings, in a fixed order (empty kinds omitted). */
export function pluginComponentLabels(c: PluginComponents): { key: string; label: string; hint: string | null }[] {
  const out: { key: string; label: string; hint: string | null }[] = [];
  if (c.skills > 0) out.push({ key: "skills", label: t("extensions.pluginSkills", { n: c.skills }), hint: null });
  if (c.commands > 0) out.push({ key: "commands", label: t("extensions.pluginCommands", { n: c.commands }), hint: null });
  if (c.agents > 0) out.push({ key: "agents", label: t("extensions.pluginAgents", { n: c.agents }), hint: null });
  if (c.mcpServers > 0) out.push({ key: "mcp", label: t("extensions.pluginMcp", { n: c.mcpServers }), hint: null });
  if (c.apps > 0) out.push({ key: "apps", label: t("extensions.pluginApps", { n: c.apps }), hint: null });
  if (c.lspServers > 0) out.push({ key: "lsp", label: t("extensions.pluginLsp", { n: c.lspServers }), hint: null });
  if (c.hooks) out.push({ key: "hooks", label: t("extensions.pluginHooks"), hint: t("extensions.pluginHooksHint") });
  return out;
}

/** Key linking a skill to the plugin that ships it (`agent:pluginName`). */
export function pluginSkillKey(agent: AgentKind, pluginName: string): string {
  return `${agent}:${pluginName}`;
}
