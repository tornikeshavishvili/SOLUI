import assert from "node:assert/strict";
import test from "node:test";
import { applyArtifactEdits, artifactEditSchema } from "./repair-artifact.mjs";

test("applies only unique, ordered edits to declared source fields", () => {
  const artifact = { html: '<main role="application">Before</main>', css: "main{}", js: "" };
  const fixed = applyArtifactEdits(artifact, { edits: [
    { field: "html", find: ' role="application"', replace: "" },
    { field: "html", find: "Before", replace: "$&" },
  ] });
  assert.deepEqual(fixed, { ...artifact, html: "<main>$&</main>" });
  assert.equal(artifact.html, '<main role="application">Before</main>');
  assert.throws(() => applyArtifactEdits(artifact, { edits: [
    { field: "html", find: "Before", replace: "Before" },
  ] }, true), /must change/);
  assert.deepEqual(artifactEditSchema(["html", "css"]).properties.edits.items.properties.field, { enum: ["html", "css"] });
  for (const edit of [
    { field: "missing", find: "Before", replace: "After" },
    { field: "html", find: "main", replace: "section" },
    { field: "html", find: "", replace: "New" },
  ]) {
    assert.throws(() => applyArtifactEdits(artifact, { edits: [edit] }));
  }
});
