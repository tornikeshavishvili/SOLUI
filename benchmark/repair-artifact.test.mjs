import assert from "node:assert/strict";
import test from "node:test";
import { compile } from "../dist/index.js";
import { applyArtifactEdits, artifactEditSchema } from "./repair-artifact.mjs";
import { fieldRepair } from "./repair-field.mjs";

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

test("repairs only the action operand identified by the compiler's form-field diagnostic", () => {
  const source = 'app formDemo version=1 { state textValue value=""; action save { set textValue from=missing; } ' +
    'page main "Form" { form details action=save { input date "Visit" type=date; input email "Email" type=email; ' +
    'button done "Save" submit=true; } text output bind=textValue; } }';
  let correction;
  assert.throws(() => compile(source), error => {
    correction = fieldRepair({ source }, error);
    return Boolean(correction);
  });
  assert.deepEqual(correction.request.json_schema.properties.field.enum, ["date", "email"]);
  assert.ok(correction.messages.every(message => !message.content.includes(source)));
  assert.throws(() => correction.apply({ field: "missing" }), /listed form field names/);
  const patched = correction.apply({ field: "email" });
  assert.equal(patched.source, source.replace("from=missing", 'from="email"'));
  assert.doesNotThrow(() => compile(patched.source));
});
