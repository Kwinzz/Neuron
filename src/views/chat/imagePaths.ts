import { hasControlOrBidi, isUnsafeLocalPath, parseSafeFileUrl } from "../../components/markdown/security.ts";

/** Image files an agent can point at in its answer. */
const IMAGE_EXT = /\.(?:png|jpe?g|gif|webp|bmp|svg|avif)$/i;
const MAX_PATHS = 24;

/** Markdown link / image targets: `](<path>)`, `](path)`, or `](path with spaces)` with optional `"title"`. */
const LINK_TARGET = /\]\(\s*(?:<([^>\n]+)>|([^)\n]+?))(?:\s+"[^"\n]*")?\s*\)/g;
/** Inline code spans: `C:\out\fox.png`. */
const CODE_SPAN = /`([^`\n]+)`/g;
/** Bare paths in prose (no spaces): C:\out\fox.png, ./img/a.webp, fox.png. */
const BARE_PATH = /(?:^|[\s(["'])((?:[A-Za-z]:)?[^\s"'()<>[\]`|*]+\.(?:png|jpe?g|gif|webp|bmp|svg|avif))(?=$|[\s)"'\]]|[.,;:!?](?:\s|$))/gim;

function clean(candidate: string): string | null {
  const trimmed = candidate.trim();
  if (!trimmed || hasControlOrBidi(trimmed) || /[\r\n\t]/.test(trimmed)) return null;

  let path: string;
  if (/^file:/i.test(trimmed)) {
    const safe = parseSafeFileUrl(trimmed);
    if (!safe) return null;
    path = safe;
  } else {
    // Reject UNC shares (`//host`, `\\host`), Windows device paths (`\\?\`, `\\.\`), and any URL scheme (`http:`, `ftp:`, `smb:`, `javascript:`, etc.).
    if (/^(?:\/\/|\\\\)/.test(trimmed)) return null;
    if (/^[A-Za-z][A-Za-z0-9+.-]+:/.test(trimmed)) return null;
    try {
      path = decodeURIComponent(trimmed); // decode %20 as well as encoded traversal/control sequences so checks apply to the real path
    } catch {
      try {
        path = decodeURI(trimmed);
      } catch {
        path = trimmed;
      }
    }
  }

  if (isUnsafeLocalPath(path)) return null;
  return IMAGE_EXT.test(path) ? path : null;
}

/**
 * Local image paths mentioned in an agent message (links, inline code, bare paths), in order of appearance,
 * without duplicates. The backend keeps only the ones that really exist.
 */
export function extractImagePaths(text: string): string[] {
  const found: string[] = [];
  const seen = new Set<string>();
  const add = (candidate: string | undefined) => {
    if (!candidate || found.length >= MAX_PATHS) return;
    const path = clean(candidate);
    if (path && !seen.has(path.toLowerCase())) {
      seen.add(path.toLowerCase());
      found.push(path);
    }
  };
  for (const m of text.matchAll(LINK_TARGET)) add(m[1] ?? m[2]);
  for (const m of text.matchAll(CODE_SPAN)) add(m[1]);
  // A bare name already covered by a longer path (e.g. a link target or space-containing filename) is the same file.
  const norm = (p: string) => p.replaceAll("\\", "/").toLowerCase();
  const proseOnly = text.replace(LINK_TARGET, " ").replace(CODE_SPAN, " ");
  for (const m of proseOnly.matchAll(BARE_PATH)) {
    const bare = m[1];
    if (bare && !found.some((f) => norm(f).endsWith(`/${norm(bare)}`))) add(bare);
  }
  return found;
}
