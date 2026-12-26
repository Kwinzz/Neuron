import { defaultUrlTransform } from "react-markdown";
import { hasControlOrBidi, isUnsafeLocalPath, parseSafeFileUrl } from "./security.ts";

/**
 * A Windows drive path (`C:\…`, `C:/…`), possibly written `/C:/…`, or a local `file:` URL. The parser has already
 * percent-encoded the backslashes (`C:%5CUsers…`).
 */
const LOCAL_DRIVE_HREF = /^\/?[A-Za-z]:(?:[\\/]|%5C)/i;

/**
 * react-markdown's URL filter, except local file paths: agents (Codex especially) link the files they touched
 * (`[main.rs](C:\…\main.rs:12)`), which the default filter empties. Remote `file://host/` and UNC paths are rejected.
 * Local links never become a navigable href (see `MarkdownLink`).
 */
export function chatUrlTransform(url: string): string {
  if (hasControlOrBidi(url) || /[\r\n\t]/.test(url)) return "";
  if (/^file:/i.test(url)) return parseSafeFileUrl(url) ? url : "";
  if (LOCAL_DRIVE_HREF.test(url)) {
    const target = linkTarget(url);
    return target?.kind === "file" ? url : "";
  }
  if (/^(?:\/\/|\\\\)/.test(url)) return "";
  return defaultUrlTransform(url);
}

export type LinkTarget = { kind: "web"; url: string } | { kind: "file"; path: string; folder: string } | null;

/** What clicking a link in an answer does: open a web page, open the folder of a local file, or nothing. */
export function linkTarget(href: string | undefined): LinkTarget {
  if (!href) return null;
  const trimmed = href.trim();
  if (!trimmed || hasControlOrBidi(trimmed) || /[\r\n\t]/.test(trimmed)) return null;

  if (/^https?:/i.test(trimmed)) {
    if (!/^https?:\/\//i.test(trimmed)) return null;
    try {
      const parsed = new URL(trimmed);
      if ((parsed.protocol !== "http:" && parsed.protocol !== "https:") || !parsed.hostname) return null;
      return { kind: "web", url: trimmed };
    } catch {
      return null;
    }
  }
  if (/^mailto:/i.test(trimmed)) {
    if (/\s/.test(trimmed) || trimmed.length <= "mailto:".length) return null;
    return { kind: "web", url: trimmed };
  }

  let path = trimmed;
  if (/^file:/i.test(path)) {
    const safe = parseSafeFileUrl(path);
    if (!safe) return null;
    path = safe;
  } else {
    // Reject UNC shares, Windows device paths, and unknown URL schemes early.
    if (/^(?:\/\/|\\\\)/.test(path)) return null;
    // #L12-L20, before decoding and in the last segment only: a folder may be named `C#` (or `C%23` in a URL).
    path = path.replace(/#(?:(?!%5C)[^\\/])*$/i, "");
    try {
      path = decodeURIComponent(path);
    } catch {
      // Not percent-encoded: keep it as written.
    }
    path = path.replace(/^\/([A-Za-z]:[\\/])/, "$1"); // /C:/… → C:/…
  }

  path = path.replace(/:\d+(?::\d+)?$/, ""); // main.rs:12:5
  if (isUnsafeLocalPath(path)) return null;

  const windows = /^[A-Za-z]:[\\/]/.test(path);
  if (!windows && !path.startsWith("/")) return null;
  const sep = Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\"));
  // A folder link opens itself; a file link (last segment with an extension) opens its folder.
  const last = path.slice(sep + 1);
  const folder = last.includes(".") && sep > 0 ? path.slice(0, windows && sep === 2 ? 3 : sep) : path;
  return { kind: "file", path, folder };
}
