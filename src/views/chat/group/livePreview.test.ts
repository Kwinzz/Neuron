import assert from "node:assert/strict";
import test from "node:test";
import { extractLivePreview } from "./livePreview.ts";

test("extractLivePreview keeps short streaming text intact without ellipsis", () => {
  assert.equal(extractLivePreview("Ligne 1\nLigne 2", true), "Ligne 1\nLigne 2");
});

test("extractLivePreview bounds long streaming text to the latest lines and stays O(1)", () => {
  const long = Array.from({ length: 200 }, (_, i) => `Étape ${i + 1} — vérification détaillée du module.`).join("\n");
  const out = extractLivePreview(long, true);
  assert.ok(out.startsWith("… "), "should indicate clipped head");
  assert.ok(out.length <= 270, `expected bounded preview, got ${out.length} chars`);
  assert.ok(out.includes("Étape 200"), "should show the latest line being written");
  assert.ok(!out.includes("Étape 1 "), "should drop ancient lines");
});

test("extractLivePreview strips hidden neuron summary lines and app directives", () => {
  const text = "Résultat final.\n<!-- neuron: ok | résumé caché -->";
  assert.equal(extractLivePreview(text, false), "Résultat final.");
});
