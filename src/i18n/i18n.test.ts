import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));

function placeholders(template: string): string[] {
  return [...new Set([...template.matchAll(/\{([a-zA-Z0-9_]+)\}/g)].map((m) => m[1]!))].sort();
}

test("i18n fr and en namespaces have identical keys, kinds, and placeholder variables", async () => {
  const frDir = join(here, "fr");
  const enDir = join(here, "en");
  const frFiles = readdirSync(frDir).filter((f) => f.endsWith(".ts")).sort();
  const enFiles = readdirSync(enDir).filter((f) => f.endsWith(".ts")).sort();
  assert.deepEqual(enFiles, frFiles, "fr and en namespace file lists must match");

  const mismatches: string[] = [];
  for (const file of frFiles) {
    const frMod = (await import(pathToFileURL(join(frDir, file)).href)) as { default: Record<string, unknown> };
    const enMod = (await import(pathToFileURL(join(enDir, file)).href)) as { default: Record<string, unknown> };
    const frKeys = Object.keys(frMod.default).sort();
    const enKeys = Object.keys(enMod.default).sort();
    assert.deepEqual(enKeys, frKeys, `${file}: fr and en keys must match`);

    for (const key of frKeys) {
      const frVal = frMod.default[key];
      const enVal = enMod.default[key];
      if (typeof frVal !== typeof enVal) {
        mismatches.push(`${file}.${key}: type ${typeof frVal} vs ${typeof enVal}`);
        continue;
      }
      if (typeof frVal === "string" && typeof enVal === "string") {
        const frVars = placeholders(frVal);
        const enVars = placeholders(enVal);
        if (frVars.join(",") !== enVars.join(",")) {
          mismatches.push(`${file}.${key}: fr={${frVars.join(",")}} vs en={${enVars.join(",")}}`);
        }
      }
    }
  }
  assert.deepEqual(mismatches, [], `i18n mismatches:\n${mismatches.join("\n")}`);
});
