/**
 * Shared frontend security helpers (pure TypeScript, no `@/` aliases so `node --test` runs them directly).
 * Covers: hidden/bidi character neutralization, safe inline `data:` image filtering, local path validation,
 * permission payload inspection, and CSS-injection-free chart style generation.
 */

/**
 * Invisible / bidirectional / dangerous control characters that can spoof commands, paths, or URLs:
 * - ASCII C0 controls except TAB (\x09) and LF (\x0A), plus DEL (\x7F) and C1 controls (\x80-\x9F)
 * - Soft hyphen (\u00AD)
 * - Arabic letter mark (\u061C), LRM/RLM (\u200E-\u200F)
 * - Zero-width chars (\u200B-\u200D, \u2060-\u2064, \uFEFF)
 * - Unicode Bidi overrides/embeddings/isolates (\u202A-\u202E, \u2066-\u2069)
 * - Line/paragraph separators (\u2028-\u2029)
 * - Unicode Tag block (\u{E0000}-\u{E007F}, used for invisible prompt injection)
 */
const HIDDEN_OR_BIDI_RE =
  /[\u0000-\u0008\u000B-\u001F\u007F-\u009F\u00AD\u061C\u200B-\u200F\u2028-\u202E\u2060-\u2069\uFEFF\u{E0000}-\u{E007F}]/gu;

/** Same pattern without global flag for fast membership tests. */
const HAS_HIDDEN_OR_BIDI_RE =
  /[\u0000-\u0008\u000B-\u001F\u007F-\u009F\u00AD\u061C\u200B-\u200F\u2028-\u202E\u2060-\u2069\uFEFF\u{E0000}-\u{E007F}]/u;

export function hasControlOrBidi(text: string): boolean {
  return HAS_HIDDEN_OR_BIDI_RE.test(text);
}

const EMOJI_END_RE = /\p{Extended_Pictographic}[\uFE0F\u{1F3FB}-\u{1F3FF}]?$/u;
const EMOJI_START_RE = /^\p{Extended_Pictographic}/u;

function formatCodePoint(ch: string): string {
  const cp = ch.codePointAt(0) ?? 0;
  return `U+${cp.toString(16).toUpperCase().padStart(4, "0")}`;
}

export interface RevealResult {
  text: string;
  count: number;
  codes: string[];
}

/**
 * Replaces every dangerous control, zero-width, tag, or Bidi override character with an explicit `[U+XXXX]` marker
 * so nothing can visually reverse or hide part of a command, path, or permission prompt.
 */
export function revealHiddenChars(text: string): RevealResult {
  let count = 0;
  const codeSet = new Set<string>();
  // Windows line endings and joined emoji (👨‍💻) are ordinary text: flagging them would teach to ignore the warning.
  const out = text.replace(/\r\n/g, "\n").replace(HIDDEN_OR_BIDI_RE, (ch, at: number, whole: string) => {
    if (ch === "\u200D" && EMOJI_END_RE.test(whole.slice(Math.max(0, at - 6), at)) && EMOJI_START_RE.test(whole.slice(at + 1, at + 3))) {
      return ch;
    }
    count += 1;
    const code = formatCodePoint(ch);
    codeSet.add(code);
    return `[${code}]`;
  });
  return { text: out, count, codes: [...codeSet] };
}

/** Recursively neutralizes hidden/bidi/control characters across an arbitrary JSON tool input. */
export function revealHiddenInJson<T>(value: T): { value: T; count: number; codes: string[] } {
  let total = 0;
  const codeSet = new Set<string>();

  const walk = (node: unknown): unknown => {
    if (typeof node === "string") {
      const res = revealHiddenChars(node);
      if (res.count > 0) {
        total += res.count;
        for (const c of res.codes) codeSet.add(c);
      }
      return res.text;
    }
    if (Array.isArray(node)) {
      return node.map(walk);
    }
    if (node !== null && typeof node === "object") {
      const out: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
        const keyRes = revealHiddenChars(k);
        if (keyRes.count > 0) {
          total += keyRes.count;
          for (const c of keyRes.codes) codeSet.add(c);
        }
        out[keyRes.text] = walk(v);
      }
      return out;
    }
    return node;
  };

  return { value: walk(value) as T, count: total, codes: [...codeSet] };
}

/**
 * Only safe raster data URLs (base64-encoded) may render inside Markdown `<img>`.
 * Explicitly blocks `data:image/svg+xml` (active SVG content) and non-image schemes.
 */
const SAFE_DATA_IMAGE_RE = /^data:image\/(?:png|jpe?g|gif|webp|avif|bmp);base64,[A-Za-z0-9+/=\s]+$/i;

export function isSafeDataImageUrl(url: string): boolean {
  const trimmed = url.trim();
  if (!trimmed || hasControlOrBidi(trimmed)) return false;
  return SAFE_DATA_IMAGE_RE.test(trimmed);
}

/**
 * Returns true if a local path candidate is unsafe:
 * - control / NUL / bidi characters
 * - UNC network share (`//host/...`, `\\host\...`) or Windows device/extended path (`\\?\`, `\\.\`, `//?/`, `//./`)
 * - any URL scheme (`ftp:`, `smb:`, `javascript:`, etc. — excluding 1-letter Windows drive `C:`)
 * - parent directory traversal segment (`..`)
 */
export function isUnsafeLocalPath(path: string): boolean {
  if (!path || hasControlOrBidi(path) || /[\r\n\t]/.test(path)) return true;
  // UNC share (`//host`, `\\host`) or Windows device/extended path (`\\?\`, `\\.\`, `//?/`, `//./`).
  if (/^(?:\/\/|\\\\)/.test(path)) return true;
  // Any non-drive URL scheme (`foo:...`, length >= 2 before `:`).
  if (/^[A-Za-z][A-Za-z0-9+.-]+:/.test(path)) return true;
  // Traversal segment `..` (either raw or remaining after decode).
  if (/(?:^|[\\/])\.\.(?:[\\/]|$)/.test(path)) return true;
  return false;
}

/**
 * Parses a `file:` URL strictly: rejects remote hosts (only empty host or `localhost` allowed),
 * rejects quad-slash UNC (`file:////host/...`), rejects encoded NUL / traversal / control characters.
 */
export function parseSafeFileUrl(raw: string): string | null {
  if (hasControlOrBidi(raw) || /[\r\n\t]/.test(raw)) return null;
  // `new URL()` collapses `..` segments before exposing `pathname`, so reject traversal on the raw input first.
  const withoutHash = raw.split(/[?#]/, 1)[0] ?? raw;
  if (/(?:[\\/]|%2f|%5c)(?:\.|%2e){2}(?:[\\/]|%2f|%5c|$)/i.test(withoutHash)) return null;
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    return null;
  }
  if (parsed.protocol !== "file:") return null;
  const host = parsed.hostname.toLowerCase();
  if (host !== "" && host !== "localhost") return null;
  // Reject quad-slash `file:////attacker.com/share` where pathname begins with `//`.
  if (parsed.pathname.startsWith("//")) return null;
  let decoded: string;
  try {
    decoded = decodeURIComponent(parsed.pathname);
  } catch {
    return null;
  }
  // Convert `/C:/foo` -> `C:/foo` on Windows file URLs.
  decoded = decoded.replace(/^\/([A-Za-z]:[\\/])/, "$1");
  return isUnsafeLocalPath(decoded) ? null : decoded;
}

/** Keys already rendered by `ToolBody` per tool family, so `PermissionCard` can surface any extra hidden fields. */
const RENDERED_KEYS_BY_TOOL: Record<string, ReadonlySet<string>> = {
  Bash: new Set(["command", "CommandLine", "description", "toolSummary", "cwd"]),
  PowerShell: new Set(["command", "CommandLine", "description", "toolSummary", "cwd"]),
  remote_run: new Set(["command", "CommandLine", "description", "toolSummary", "cwd"]),
  run_command: new Set(["command", "CommandLine", "description", "toolSummary", "cwd"]),
  Edit: new Set(["file_path", "path", "Path", "old_string", "new_string", "old_text", "new_text", "Target", "Replacement", "Edits"]),
  remote_edit: new Set(["file_path", "path", "Path", "old_string", "new_string", "old_text", "new_text", "Target", "Replacement", "Edits"]),
  edit_file: new Set(["file_path", "path", "Path", "old_string", "new_string", "old_text", "new_text", "Target", "Replacement", "Edits"]),
  MultiEdit: new Set(["file_path", "edits"]),
  Write: new Set(["file_path", "path", "Path", "content", "Content"]),
  remote_write: new Set(["file_path", "path", "Path", "content", "Content"]),
  write_file: new Set(["file_path", "path", "Path", "content", "Content"]),
  Read: new Set(["file_path", "path", "Path", "offset", "limit", "StartLine", "EndLine"]),
  remote_read: new Set(["file_path", "path", "Path", "offset", "limit", "StartLine", "EndLine"]),
  read_file: new Set(["file_path", "path", "Path", "offset", "limit", "StartLine", "EndLine"]),
  Glob: new Set(["pattern", "path"]),
  Grep: new Set(["pattern", "path", "glob", "mode"]),
  remote_search: new Set(["pattern", "path", "glob", "mode"]),
};

const COMMAND_TOOLS = new Set(["Bash", "PowerShell", "remote_run", "run_command"]);

function baseName(toolName: string): string {
  const parts = toolName.split("__");
  return parts[parts.length - 1] ?? toolName;
}

export interface PermissionInspection {
  /** Exact shell command if the tool executes one (never truncated, always shown at top of card). */
  command: string | null;
  /** Working directory for a shell command, if provided. */
  cwd: string | null;
  /** Extra parameters present in `input` that `ToolBody` does not render (e.g. `env`, `dangerouslyDisableSandbox`, `Cwd`). */
  extraFields: Record<string, unknown> | null;
}

/**
 * Inspects a permission request's input to ensure the real command is never obscured and no extra parameters
 * (like `dangerouslyDisableSandbox`, `env`, `Cwd`, `args`, `stdin`) are silently omitted by `ToolBody`.
 */
export function inspectPermissionInput(toolName: string, input: unknown): PermissionInspection {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return { command: null, cwd: null, extraFields: null };
  }
  const obj = input as Record<string, unknown>;
  const base = baseName(toolName);
  const renderedKeys = RENDERED_KEYS_BY_TOOL[base];

  let command: string | null = null;
  let cwd: string | null = null;
  if (COMMAND_TOOLS.has(base)) {
    const rawCmd = obj.command ?? obj.CommandLine ?? obj.cmd;
    if (typeof rawCmd === "string" && rawCmd.length > 0) command = rawCmd;
    const rawCwd = obj.cwd ?? obj.Cwd;
    if (typeof rawCwd === "string" && rawCwd.length > 0) cwd = rawCwd;
  }

  let extraFields: Record<string, unknown> | null = null;
  if (renderedKeys) {
    for (const [k, v] of Object.entries(obj)) {
      // Two spellings of the command: the one that isn't displayed must show, it may be the one that runs.
      const otherCommand = command !== null && (k === "command" || k === "CommandLine") && v !== command;
      if ((renderedKeys.has(k) && !otherCommand) || (command !== null && k === "Cwd") || v === undefined || v === null) continue;
      if (!extraFields) extraFields = {};
      extraFields[k] = v;
    }
  }

  return { command, cwd, extraFields };
}

/** Strict CSS identifier (`[A-Za-z0-9_-]+`) for chart IDs and CSS custom property names. */
const SAFE_CSS_IDENT_RE = /^[A-Za-z0-9_-]+$/;
/** Safe CSS color value: hex, rgb/hsl/oklch/color-mix/var, named colors — no `;`, `{`, `}`, `<`, `>`, quotes, `url(`, comments. */
const SAFE_CSS_COLOR_CHARS_RE = /^[A-Za-z0-9#(),.%/\s+-]+$/;
const UNSAFE_CSS_VALUE_RE = /url\s*\(|expression\s*\(|@import|\/\*|\*\/|javascript:/i;

export function sanitizeChartId(id: string): string {
  return id.replace(/[^A-Za-z0-9_-]/g, "");
}

export function isSafeCssColor(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 160) return false;
  if (!SAFE_CSS_COLOR_CHARS_RE.test(trimmed)) return false;
  if (UNSAFE_CSS_VALUE_RE.test(trimmed)) return false;
  return true;
}

/**
 * Generates CSS rules for `ChartStyle` after strictly validating the chart ID, custom property keys, and color values,
 * eliminating CSS injection and `</style>` breakout vectors.
 */
export function buildChartStyleCss(
  id: string,
  config: Record<string, { color?: string; theme?: Record<string, string> }>,
  themes: Record<string, string>,
): string | null {
  const safeId = sanitizeChartId(id);
  if (!safeId) return null;

  const entries = Object.entries(config).filter(
    ([key, item]) => SAFE_CSS_IDENT_RE.test(key) && Boolean(item.theme ?? item.color),
  );
  if (entries.length === 0) return null;

  const blocks: string[] = [];
  for (const [theme, prefix] of Object.entries(themes)) {
    const declarations: string[] = [];
    for (const [key, item] of entries) {
      const color = item.theme?.[theme] ?? item.color;
      if (color && isSafeCssColor(color)) {
        declarations.push(`  --color-${key}: ${color.trim()};`);
      }
    }
    if (declarations.length > 0) {
      const selector = prefix ? `${prefix} [data-chart="${safeId}"]` : `[data-chart="${safeId}"]`;
      blocks.push(`${selector} {\n${declarations.join("\n")}\n}`);
    }
  }
  return blocks.length > 0 ? blocks.join("\n") : null;
}
