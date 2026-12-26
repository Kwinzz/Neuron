/** Pure tool classification, unified labels, and fallback summaries (kept free of app/UI imports for `node --test`). */
import type { JsonValue } from "../../bindings/serde_json/JsonValue.ts";

/** Extract the base tool name (handles MCP-prefixed names like `mcp__server__Tool`, `default_api:Tool`, or Codex `server.Tool`). */
export function baseToolName(name: string): string {
  const afterUnderscore = name.lastIndexOf("__") >= 0 ? name.slice(name.lastIndexOf("__") + 2) : name;
  const afterColon =
    afterUnderscore.lastIndexOf(":") >= 0 ? afterUnderscore.slice(afterUnderscore.lastIndexOf(":") + 1) : afterUnderscore;
  const dot = afterColon.lastIndexOf(".");
  return dot >= 0 ? afterColon.slice(dot + 1) : afterColon;
}

/** Planning tools whose raw tool cards are folded into a single `TaskPlanCard`. */
const PLAN_TOOL_NAMES = new Set([
  "TaskCreate",
  "TaskUpdate",
  "TaskList",
  "TaskGet",
  "todo_list",
  "update_steps",
]);

export function isPlanToolName(name: string): boolean {
  return PLAN_TOOL_NAMES.has(baseToolName(name));
}

export type ToolCategory =
  | "read"
  | "list"
  | "glob"
  | "grep"
  | "edit"
  | "write"
  | "bash"
  | "web_search"
  | "web_fetch"
  | "subagent"
  | "other";

/** Normalizes equivalent Claude / Antigravity / Codex / remote tool names into one shared category. */
export function toolCategory(name: string): ToolCategory {
  const lower = baseToolName(name).toLowerCase();
  switch (lower) {
    case "read":
    case "read_file":
    case "view_file":
    case "view_file_outline":
    case "view_code_item":
    case "notebookread":
    case "remote_read":
      return "read";
    case "ls":
    case "list_dir":
      return "list";
    case "glob":
    case "find_by_name":
      return "glob";
    case "grep":
    case "grep_search":
    case "codebase_search":
    case "remote_search":
      return "grep";
    case "edit":
    case "multiedit":
    case "notebookedit":
    case "edit_file":
    case "replace_file_content":
    case "multi_replace_file_content":
    case "apply_patch":
    case "filechange":
    case "remote_edit":
      return "edit";
    case "write":
    case "write_file":
    case "write_to_file":
    case "remote_write":
      return "write";
    case "bash":
    case "powershell":
    case "bashoutput":
    case "command_status":
    case "shell":
    case "exec":
    case "run_command":
    case "execute_command":
    case "run_shell_command":
    case "remote_run":
      return "bash";
    case "websearch":
    case "search_web":
      return "web_search";
    case "webfetch":
    case "fetch_web":
    case "read_url_content":
      return "web_fetch";
    case "task":
    case "agent":
    case "invoke_subagent":
    case "browser_subagent":
      return "subagent";
    default:
      return "other";
  }
}

/** Readable unified label so equivalent tools look identical across Claude, Antigravity, and Codex. */
export function toolLabel(name: string): string {
  const base = baseToolName(name);
  const lower = base.toLowerCase();
  if (lower === "powershell") return "PowerShell";
  if (lower === "browser_subagent") return "Browser";
  switch (toolCategory(name)) {
    case "read":
      return "Read";
    case "list":
      return "LS";
    case "glob":
      return "Glob";
    case "grep":
      return "Grep";
    case "edit":
      return "Edit";
    case "write":
      return "Write";
    case "bash":
      return "Bash";
    case "web_search":
      return "WebSearch";
    case "web_fetch":
      return "WebFetch";
    case "subagent":
      return "Agent";
    case "other":
      return name;
  }
}

function asObj(v: JsonValue | undefined): Record<string, JsonValue> | null {
  return v !== undefined && v !== null && typeof v === "object" && !Array.isArray(v)
    ? (v as Record<string, JsonValue>)
    : null;
}

function getStr(obj: Record<string, JsonValue> | null, key: string): string | null {
  if (!obj) return null;
  const val = obj[key];
  return typeof val === "string" && val.trim().length > 0 ? val : null;
}

function firstString(obj: Record<string, JsonValue> | null, keys: readonly string[]): string | null {
  for (const key of keys) {
    const val = getStr(obj, key);
    if (val !== null) return val;
  }
  return null;
}

function fileName(path: string): string {
  const i = Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\"));
  return i >= 0 ? path.slice(i + 1) : path;
}

function oneLine(text: string, max = 60): string {
  const line = (text.split(/\r?\n/, 1)[0] ?? "").trim();
  return line.length <= max ? line : `${line.slice(0, max)}…`;
}

/** Fallback one-line summary when the backend did not attach `item.activity` (e.g. search_web, read_url_content, older history). */
export function toolSummary(name: string, input: JsonValue): string | null {
  const obj = asObj(input);
  if (!obj) return null;
  switch (toolCategory(name)) {
    case "read":
    case "write": {
      const p = firstString(obj, ["file_path", "path", "Path", "TargetFile", "AbsolutePath", "File", "notebook_path"]);
      return p ? fileName(p) : null;
    }
    case "list": {
      const p = firstString(obj, ["DirectoryPath", "path", "Path", "directory"]);
      return p ? fileName(p) : null;
    }
    case "edit": {
      const p = firstString(obj, ["file_path", "path", "Path", "TargetFile", "notebook_path"]);
      if (p) return fileName(p);
      const changes = Array.isArray(obj.changes) ? obj.changes : null;
      const first = changes && changes.length > 0 ? asObj(changes[0]) : null;
      const cp = firstString(first, ["path"]);
      if (!cp) return null;
      return changes && changes.length > 1 ? `${fileName(cp)} +${changes.length - 1}` : fileName(cp);
    }
    case "glob": {
      const pat = firstString(obj, ["pattern", "Pattern", "SearchDirectory", "path"]);
      return pat ? oneLine(pat, 48) : null;
    }
    case "grep": {
      const q = firstString(obj, ["pattern", "Query", "query", "SearchPath"]);
      return q ? oneLine(q, 48) : null;
    }
    case "bash": {
      const cmd = firstString(obj, ["command", "CommandLine", "Command", "cmd"]);
      return cmd ? oneLine(cmd, 60) : null;
    }
    case "web_search": {
      const q = firstString(obj, ["query", "Query"]);
      return q ? oneLine(q, 48) : null;
    }
    case "web_fetch": {
      const u = firstString(obj, ["url", "Url"]);
      return u ? oneLine(u, 60) : null;
    }
    case "subagent": {
      const d = firstString(obj, ["Role", "description", "TaskName", "TypeName", "Prompt", "prompt", "Task"]);
      return d ? oneLine(d, 48) : null;
    }
    case "other":
      return null;
  }
}
