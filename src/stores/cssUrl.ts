/**
 * Safely wraps a URL for a CSS `url("...")` value, escaping backslashes, double quotes,
 * and stripping line breaks / control chars so a file path can never break out of CSS.
 */
export function cssUrl(raw: string): string {
  const cleaned = raw.replace(/[\r\n\0-\x1f\x7f]/g, "");
  const escaped = cleaned.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
  return `url("${escaped}")`;
}
