import assert from "node:assert/strict";
import test from "node:test";
import { compile } from "../dist/index.js";
import { applyArtifactEdits, applyExcerptEdit, artifactEditSchema, directoryDescriptionRepair, directoryPlaceholderRepair, rejectedEditFeedback } from "./repair-artifact.mjs";
import { directoryReferenceRepair, fieldRepair } from "./repair-field.mjs";
import { directoryReferences } from "./directory-references.mjs";
import { directoryCopy } from "./directory-case.mjs";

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

test("a rejected exact edit retains the last browser defect and leaves the draft intact", () => {
  const artifact = { css: "main{outline-offset:0}input{outline-offset:0}" };
  const defect = "The Booking main focus outline paints over the Arabic notice.";
  let feedback = [defect];
  for (const find of ["outline-offset:0", "outline-offset:-3px"]) {
    assert.throws(() => applyArtifactEdits(artifact, { edits: [{ field: "css", find, replace: "outline-offset:3px" }] }, true), error => {
      feedback = rejectedEditFeedback(error, feedback);
      return true;
    });
    assert.equal(feedback.length, 2);
    assert.equal(feedback[0], defect);
    assert.match(feedback[1], /^Rejected edit\. Find text must match exactly once/);
    assert.equal(artifact.css, "main{outline-offset:0}input{outline-offset:0}");
  }
  assert.match(feedback[1], /including whitespace and punctuation/);
  const repaired = applyArtifactEdits(artifact, { edits: [{
    field: "css", find: "main{outline-offset:0}", replace: "main{outline-offset:3px}",
  }] }, true);
  assert.equal(repaired.css, "main{outline-offset:3px}input{outline-offset:0}");
});

test("excerpt edits accept a unique local match and protect identical text outside it", () => {
  const excerpt = 'set saved value="";';
  const original = { source: 'state saved value=""; action save { ' + excerpt + ' }', css: "" };
  const patch = { find: 'value=""', replace: "from=name" };
  const edited = applyExcerptEdit(original, "source", excerpt, patch);
  assert.deepEqual(edited, {
    artifact: { ...original, source: 'state saved value=""; action save { set saved from=name; }' },
    excerpt: "set saved from=name;",
  });
  assert.throws(() => applyExcerptEdit(original, "source", edited.excerpt, { find: "from=name", replace: "from=email" }), /exactly once/);
  assert.throws(() => applyExcerptEdit({ source: original.source + excerpt }, "source", excerpt, patch), /exactly once/);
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

test("repairs action and status references without changing the surrounding source or service provider", () => {
  const reference = directoryReferences(directoryCopy.description, true, true, true).solui;
  const source = reference.source.replace("action=lookup", "action=missing").replace("bind=problem", "bind=unbound");
  let action;
  assert.throws(() => compile(source), error => {
    action = directoryReferenceRepair({ ...reference, source }, error);
    return action?.kind === "action";
  });
  assert.throws(() => action.apply({ id: "missing" }), /listed action ID/);
  const remapped = action.apply({ id: "lookup" });
  assert.equal(remapped.source, source.replace("action=missing", 'action="lookup"'));
  let state;
  assert.throws(() => compile(remapped.source), error => {
    state = directoryReferenceRepair(remapped, error);
    return state?.kind === "state";
  });
  assert.ok(state.messages[1].content.includes("directorySearch writes feedback to problem"));
  const patched = state.apply({ id: "problem" });
  assert.equal(patched.source, remapped.source.replace("bind=unbound", 'bind="problem"'));
  assert.equal(patched.host, reference.host);
  assert.doesNotThrow(() => compile(patched.source));
});

test("scopes a description repair to a single rendered value with one source match", () => {
  const expected = directoryCopy.description;
  const observations = [JSON.stringify({ description: { expected, observed: "Copy" } })];
  for (const [field, original] of [
    ["source", 'text intro "Copy";'],
    ["html", "<p>Copy</p>"],
    ["jsx", "<Typography>Copy</Typography>"],
  ]) {
    const artifact = { [field]: original };
    const repair = directoryDescriptionRepair(artifact, observations, expected);
    assert.equal(repair.kind, "description");
    assert.deepEqual(repair.apply({ replace: expected }), { [field]: original.replace("Copy", expected) });
    assert.throws(() => repair.apply({ replace: "Other" }), /exact requested description/);
    assert.equal(directoryDescriptionRepair({ [field]: original.repeat(2) }, observations, expected), undefined);
    assert.equal(directoryDescriptionRepair(artifact, [...observations, JSON.stringify({ description: { expected, observed: "Other" } })], expected), undefined);
  }
});

test("removes just a single optional low-contrast placeholder with model approval", () => {
  const observed = [JSON.stringify({ placeholder: "Name or team." })];
  for (const [field, source] of [
    ["source", 'input search "Search" placeholder="Name or team." required=true;'],
    ["html", '<input id="search" placeholder="Name or team." required>'],
    ["jsx", "<OutlinedInput placeholder = 'Name or team.' required />"],
  ]) {
    const artifact = { [field]: source };
    const repair = directoryPlaceholderRepair(artifact, observed);
    assert.equal(repair.kind, "placeholder");
    assert.throws(() => repair.apply({ decision: "keep" }), /Choose remove/);
    assert.deepEqual(repair.apply({ decision: "remove" }), { [field]: source.replace(/placeholder\s*=\s*["']Name or team\.["']/, "") });
    assert.equal(directoryPlaceholderRepair({ [field]: source.repeat(2) }, observed), undefined);
    assert.equal(directoryPlaceholderRepair(artifact, [JSON.stringify({ placeholder: "Name or team!" })]), undefined);
  }
});
