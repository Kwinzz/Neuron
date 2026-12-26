import assert from "node:assert/strict";
import test from "node:test";
import { baseToolName, toolCategory, toolLabel, toolSummary } from "./toolLabels.ts";

test("toolLabel maps equivalent Claude, Antigravity, Codex, and remote tools to the same readable label", () => {
  const cases: Array<[string[], string]> = [
    [["Read", "read_file", "view_file", "view_file_outline", "view_code_item", "mcp__neuron_remote__remote_read"], "Read"],
    [["LS", "list_dir"], "LS"],
    [["Glob", "find_by_name"], "Glob"],
    [["Grep", "grep_search", "codebase_search", "mcp__neuron_remote__remote_search"], "Grep"],
    [
      ["Edit", "MultiEdit", "edit_file", "replace_file_content", "multi_replace_file_content", "FileChange", "remote_edit"],
      "Edit",
    ],
    [["Write", "write_file", "write_to_file", "remote_write"], "Write"],
    [["Bash", "Shell", "BashOutput", "command_status", "run_command", "execute_command", "run_shell_command", "default_api:run_command", "remote_run"], "Bash"],
    [["PowerShell"], "PowerShell"],
    [["WebSearch", "search_web"], "WebSearch"],
    [["WebFetch", "fetch_web", "read_url_content"], "WebFetch"],
    [["Agent", "Task", "invoke_subagent"], "Agent"],
    [["browser_subagent"], "Browser"],
  ];

  for (const [names, expected] of cases) {
    for (const name of names) {
      assert.equal(toolLabel(name), expected, `expected toolLabel(${name}) === ${expected}`);
    }
  }
  // Unknown / custom MCP tools keep their original name.
  assert.equal(toolLabel("mcp__neuron__neuron_memory"), "mcp__neuron__neuron_memory");
  assert.equal(baseToolName("default_api:run_command"), "run_command");
  assert.equal(toolCategory("codex.Shell"), "bash");
});

test("toolSummary extracts readable fallback summaries across Claude, Antigravity, and Codex schemas", () => {
  assert.equal(toolSummary("view_file", { AbsolutePath: "C:\\repo\\src\\App.tsx" }), "App.tsx");
  assert.equal(toolSummary("run_command", { CommandLine: "npm run build\nnext line" }), "npm run build");
  assert.equal(toolSummary("Shell", { command: "cargo test" }), "cargo test");
  assert.equal(toolSummary("grep_search", { Query: "useStickToBottom", SearchPath: "src" }), "useStickToBottom");
  assert.equal(toolSummary("search_web", { query: "tauri v2 csp" }), "tauri v2 csp");
  assert.equal(toolSummary("read_url_content", { Url: "https://example.com/docs" }), "https://example.com/docs");
  assert.equal(toolSummary("view_file_outline", { AbsolutePath: "C:\\repo\\src\\App.tsx" }), "App.tsx");
  assert.equal(toolSummary("FileChange", { changes: [{ kind: "update", path: "src/main.rs" }] }), "main.rs");
  assert.equal(
    toolSummary("FileChange", {
      changes: [
        { kind: "update", path: "src/main.rs" },
        { kind: "add", path: "src/lib.rs" },
      ],
    }),
    "main.rs +1",
  );
  assert.equal(toolSummary("invoke_subagent", { Role: "Codebase Researcher" }), "Codebase Researcher");
});
