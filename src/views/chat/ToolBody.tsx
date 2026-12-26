import type { ReactNode } from "react";
import type { JsonValue } from "@/bindings/serde_json/JsonValue";
import { Badge } from "@/components/ui/badge";
import { DiffView } from "./DiffView";
import { OutputBlock } from "./OutputBlock";
import { arr, asObject, num, prettyJson, str } from "./json";
import { toolCategory } from "./toolMeta";
import { t } from "@/i18n";

interface ToolBodyProps {
  name: string;
  input: JsonValue;
  output: string | null;
  outputTone?: "default" | "danger";
}

function FileHeader({ path }: { path: string | null }) {
  if (!path) return null;
  return (
    <div className="truncate font-mono text-xs text-muted-foreground select-text" title={path}>
      {path}
    </div>
  );
}

function extractEditPairs(obj: Record<string, JsonValue> | null): Array<{ oldText: string; newText: string }> {
  const pairs: Array<{ oldText: string; newText: string }> = [];
  for (const key of ["Edits", "edits", "ReplacementChunks"] as const) {
    const rawEdits = arr(obj, key);
    if (!rawEdits || rawEdits.length === 0) continue;
    for (const entry of rawEdits) {
      const editObj = asObject(entry);
      const oldStr = str(editObj, "Target") ?? str(editObj, "old_string") ?? str(editObj, "TargetContent");
      const newStr = str(editObj, "Replacement") ?? str(editObj, "new_string") ?? str(editObj, "ReplacementContent");
      if (oldStr !== null && newStr !== null) {
        pairs.push({ oldText: oldStr, newText: newStr });
      }
    }
    if (pairs.length > 0) return pairs;
  }
  const oldStr =
    str(obj, "old_string") ?? str(obj, "old_text") ?? str(obj, "Target") ?? str(obj, "TargetContent");
  const newStr =
    str(obj, "new_string") ?? str(obj, "new_text") ?? str(obj, "Replacement") ?? str(obj, "ReplacementContent");
  if (oldStr !== null && newStr !== null) {
    pairs.push({ oldText: oldStr, newText: newStr });
  }
  return pairs;
}

function renderInput(name: string, input: JsonValue): ReactNode {
  const category = toolCategory(name);
  const obj = asObject(input);

  if (category === "edit") {
    const pairs = extractEditPairs(obj);
    const path = str(obj, "file_path") ?? str(obj, "path") ?? str(obj, "Path") ?? str(obj, "TargetFile");
    if (pairs.length > 0) {
      return (
        <div className="flex min-w-0 flex-col gap-2">
          <FileHeader path={path} />
          {pairs.map((p, idx) => (
            <DiffView key={idx} oldText={p.oldText} newText={p.newText} />
          ))}
        </div>
      );
    }
    const changes = arr(obj, "changes");
    if (changes && changes.length > 0) {
      const entries = changes
        .map((c) => {
          const item = asObject(c);
          const p = str(item, "path");
          const kind = str(item, "kind");
          return p ? { path: p, kind } : null;
        })
        .filter((e): e is { path: string; kind: string | null } => e !== null);
      if (entries.length > 0) {
        return (
          <div className="flex min-w-0 flex-col gap-1 font-mono text-xs">
            {entries.map((entry, idx) => (
              <div key={idx} className="flex min-w-0 items-center gap-2">
                {entry.kind && (
                  <Badge variant="secondary" className="h-auto shrink-0 font-mono text-[11px]">
                    {entry.kind}
                  </Badge>
                )}
                <span className="min-w-0 truncate text-foreground select-text" title={entry.path}>
                  {entry.path}
                </span>
              </div>
            ))}
          </div>
        );
      }
    }
  }

  if (category === "write") {
    const content = str(obj, "content") ?? str(obj, "Content") ?? str(obj, "CodeContent");
    if (content !== null) {
      return (
        <div className="flex min-w-0 flex-col gap-2">
          <FileHeader path={str(obj, "file_path") ?? str(obj, "path") ?? str(obj, "Path") ?? str(obj, "TargetFile")} />
          <OutputBlock text={content} maxLines={40} />
        </div>
      );
    }
  }

  if (category === "bash") {
    const command = str(obj, "command") ?? str(obj, "CommandLine") ?? str(obj, "Command") ?? str(obj, "cmd");
    if (command !== null) {
      const description = str(obj, "description") ?? str(obj, "toolSummary");
      const cwd = str(obj, "cwd") ?? str(obj, "Cwd");
      return (
        <div className="flex min-w-0 flex-col gap-1.5">
          {description && <p className="wrap-anywhere text-xs text-muted-foreground">{description}</p>}
          {cwd && <FileHeader path={cwd} />}
          <pre className="rounded-md border bg-muted/40 px-3 py-2 font-mono text-xs text-foreground whitespace-pre-wrap break-all select-text">
            <span className="select-none text-muted-foreground">$ </span>
            {command}
          </pre>
        </div>
      );
    }
  }

  if (category === "read") {
    const filePath =
      str(obj, "file_path") ??
      str(obj, "path") ??
      str(obj, "Path") ??
      str(obj, "AbsolutePath") ??
      str(obj, "TargetFile") ??
      str(obj, "File") ??
      str(obj, "notebook_path");
    if (filePath !== null) {
      const start = num(obj, "offset") ?? num(obj, "StartLine");
      const end = num(obj, "limit") ?? num(obj, "EndLine");
      const isLineRange = num(obj, "StartLine") !== null || num(obj, "EndLine") !== null;
      return (
        <div className="flex flex-wrap items-center gap-2 font-mono text-xs">
          <span className="min-w-0 wrap-anywhere text-foreground select-text">{filePath}</span>
          {start !== null && (
            <Badge variant="secondary" className="h-auto max-w-full font-mono whitespace-normal wrap-anywhere text-left">
              {isLineRange ? `L${start}` : `offset ${start}`}
            </Badge>
          )}
          {end !== null && (
            <Badge variant="secondary" className="h-auto max-w-full font-mono whitespace-normal wrap-anywhere text-left">
              {isLineRange ? `→ L${end}` : `limit ${end}`}
            </Badge>
          )}
        </div>
      );
    }
  }

  if (category === "list") {
    const dir = str(obj, "DirectoryPath") ?? str(obj, "path") ?? str(obj, "Path") ?? str(obj, "directory");
    if (dir !== null) {
      return (
        <div className="flex flex-wrap items-center gap-2 font-mono text-xs">
          <span className="min-w-0 wrap-anywhere text-foreground select-text">{dir}</span>
        </div>
      );
    }
  }

  if (category === "glob") {
    const pattern = str(obj, "pattern") ?? str(obj, "Pattern");
    const path = str(obj, "path") ?? str(obj, "SearchDirectory");
    if (pattern !== null || path !== null) {
      return (
        <div className="flex flex-wrap items-center gap-2 font-mono text-xs">
          {pattern && (
            <Badge variant="secondary" className="h-auto max-w-full font-mono whitespace-normal wrap-anywhere text-left select-text">
              {pattern}
            </Badge>
          )}
          {path && <span className="min-w-0 wrap-anywhere text-muted-foreground select-text">{path}</span>}
        </div>
      );
    }
  }

  if (category === "grep") {
    const pattern = str(obj, "pattern") ?? str(obj, "Query") ?? str(obj, "query");
    if (pattern !== null) {
      const targetDirs = arr(obj, "TargetDirectories")
        ?.map((v) => (typeof v === "string" ? v : null))
        .filter((v): v is string => v !== null);
      const path = str(obj, "path") ?? str(obj, "SearchPath") ?? (targetDirs && targetDirs.length > 0 ? targetDirs.join(", ") : null);
      const glob = str(obj, "glob") ?? str(obj, "mode");
      return (
        <div className="flex flex-wrap items-center gap-2 font-mono text-xs">
          <Badge variant="secondary" className="h-auto max-w-full font-mono whitespace-normal wrap-anywhere text-left select-text">
            {pattern}
          </Badge>
          {path && <span className="min-w-0 wrap-anywhere text-muted-foreground select-text">{path}</span>}
          {glob && (
            <Badge variant="secondary" className="h-auto max-w-full font-mono whitespace-normal wrap-anywhere text-left">
              {glob}
            </Badge>
          )}
        </div>
      );
    }
  }

  if (category === "web_search") {
    const query = str(obj, "query") ?? str(obj, "Query");
    if (query !== null) {
      const domain = str(obj, "domain");
      return (
        <div className="flex flex-wrap items-center gap-2 font-mono text-xs">
          <Badge variant="secondary" className="h-auto max-w-full font-mono whitespace-normal wrap-anywhere text-left select-text">
            {query}
          </Badge>
          {domain && <span className="min-w-0 wrap-anywhere text-muted-foreground select-text">{domain}</span>}
        </div>
      );
    }
  }

  if (category === "web_fetch") {
    const url = str(obj, "url") ?? str(obj, "Url");
    if (url !== null) {
      const prompt = str(obj, "prompt");
      return (
        <div className="flex min-w-0 flex-col gap-1.5">
          <span className="min-w-0 font-mono text-xs wrap-anywhere text-foreground select-text">{url}</span>
          {prompt && <p className="wrap-anywhere text-xs text-muted-foreground select-text">{prompt}</p>}
        </div>
      );
    }
  }

  if (category === "subagent") {
    const role = str(obj, "Role") ?? str(obj, "subagent_type") ?? str(obj, "TypeName") ?? str(obj, "TaskName");
    const prompt = str(obj, "description") ?? str(obj, "Prompt") ?? str(obj, "prompt") ?? str(obj, "Task");
    if (role !== null || prompt !== null) {
      return (
        <div className="flex min-w-0 flex-col gap-1.5">
          {role && (
            <Badge variant="secondary" className="w-fit font-mono text-xs">
              {role}
            </Badge>
          )}
          {prompt && <p className="whitespace-pre-wrap wrap-anywhere text-xs text-muted-foreground select-text">{prompt}</p>}
        </div>
      );
    }
  }

  return <OutputBlock text={prettyJson(input)} maxLines={60} />;
}

export function ToolBody({ name, input, output, outputTone = "default" }: ToolBodyProps) {
  return (
    <div className="flex min-w-0 flex-col gap-3">
      {renderInput(name, input)}
      {output !== null && output.length > 0 && (
        <div className="flex min-w-0 flex-col gap-1.5">
          <div className="text-xs font-medium text-muted-foreground">{t("chat.output")}</div>
          <OutputBlock text={output} maxLines={60} tone={outputTone} />
        </div>
      )}
    </div>
  );
}
