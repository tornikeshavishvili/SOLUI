import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { compile } from "../dist/compiler.js";
import { SourceError } from "../dist/language.js";
import { compareRuns, summarizeRuns } from "../dist/metrics.js";
import { applyDiagnosticEdit, replaceDeclaration, replaceProperty } from "../dist/repair.js";
import { languageGuide } from "../dist/guide.js";
import { codexWorkCall } from "../benchmark/codex-trial.mjs";

const example = await readFile(new URL("../examples/appointment.solui", import.meta.url), "utf8");

test("emits deterministic browser assets and source locations for expanded component instances", () => {
  const output = compile(example);
  assert.deepEqual(output, compile(example));
  assert.match(output.html, /<main data-solui="booking"/);
  const entry = output.sourceMap["bookingHelp--helpCard--helpTitle"];
  assert.match(example.slice(entry.location.start, entry.location.end), /^heading helpTitle/);
  assert.match(example.slice(entry.instance.start, entry.instance.end), /^use bookingHelp/);
});

test("escapes content and reports unsupported operations", () => {
  const source = 'app a version=1 title="<script>" { page p title=p { text t label="<img>"; } }';
  assert.doesNotMatch(compile(source).html, /<img>/);
  assert.throws(() => compile(source.replace("text t", "script t")), SourceError);
  assert.throws(() => compile(example.replace("go receipt", "go missing")), /Unknown page missing/);
  assert.throws(() => compile(example.replace("version=1", "version=2")), /Supported language version/);
  assert.throws(() => compile(example.replace("app appointment", "app appointment desk")), error =>
    /Expected = after property desk/.test(error.message) && error.detail.hint.includes("one identifier after app"));
});

test("identifies a duplicate positional label and a title after a property", () => {
  const duplicate = 'app demo version=1 { page home { heading title "Preferences" "Settings"; } }';
  assert.throws(() => compile(duplicate), error => {
    assert.match(error.message, /Unexpected quoted text in heading title/);
    assert.match(error.detail.hint, /single label/);
    assert.equal(duplicate.slice(error.location.start, error.location.end), '"Settings"');
    const [previous] = error.detail.related;
    assert.equal(duplicate.slice(previous.location.start, previous.location.end), '"Preferences"');
    return true;
  });

  const misplaced = 'app demo version=1 "Preferences" { page home { heading title "Settings"; } }';
  assert.throws(() => compile(misplaced), error => {
    assert.match(error.message, /Unexpected quoted text in app demo/);
    assert.match(error.detail.hint, /title immediately after the ID.*title="text"/);
    assert.equal(misplaced.slice(error.location.start, error.location.end), '"Preferences"');
    return true;
  });
});

test("points an extra main declaration to the page that supplies the landmark", () => {
  const source = 'app demo version=1 { page home "Settings" { main content { heading title "Preferences"; } } }';
  assert.throws(() => compile(source), error => {
    assert.match(error.message, /Unknown visual element main/);
    assert.match(error.detail.hint, /page supplies the browser main landmark/);
    assert.equal(source.slice(error.location.start, error.location.end), "main");
    assert.match(source.slice(error.detail.related[0].location.start), /^page home/);
    return true;
  });
});

test("benchmark accounting includes failed runs and counts cached input once", () => {
  const record = {
    task: "repair", stack: "solui", model: "example", tokenizer: "example",
    protocol: "trial", mode: "text", elapsedMs: 100, repairIterations: 1, defects: 0, regressions: 0,
    calls: [{ input: 40, output: 10, cachedInput: 10 }],
  };
  const [report] = summarizeRuns([
    { ...record, id: "a", verified: true },
    { ...record, id: "b", verified: false, defects: 1 },
    { ...record, id: "c", stack: "comparison", verified: false },
  ]);
  assert.equal(report.successRate, 0.5);
  assert.equal(report.tokensPerVerifiedTask, 100);
  assert.equal(report.cachedInputTokens, 20);
  assert.equal(report.defects, 1);
  const [withFailure] = summarizeRuns([
    { ...record, id: "a", verified: true },
    { ...record, id: "b", verified: false, calls: [] },
  ]);
  assert.equal(withFailure.successRate, 0.5);
  assert.equal(withFailure.incompleteUsage, 1);
  assert.equal(withFailure.totalTokens, 50);
  assert.equal(withFailure.tokensPerVerifiedTask, null);
  const first = { ...record, id: "a", verified: true };
  const next = { ...first, protocol: "revised-trial", calls: [{ input: 20, output: 10 }] };
  assert.deepEqual(summarizeRuns([first, next]).map(group => group.totalTokens), [50, 30]);
  assert.throws(() => summarizeRuns([first, first]), /Duplicate run ID a in trial/);
});

test("Codex session accounting compares work from cumulative counters", () => {
  const setup = { input: 100, output: 5, cachedInput: 50 };
  const draft = { input: 220, output: 15, cachedInput: 100, promptBytes: 60 };
  const revision = { input: 360, output: 20, cachedInput: 200, promptBytes: 40 };
  const firstCall = codexWorkCall(draft, setup, setup);
  const secondCall = codexWorkCall(revision, draft, setup);
  assert.deepEqual([firstCall.input, firstCall.output, firstCall.cachedInput, firstCall.workInput], [120, 10, 50, 20]);
  assert.deepEqual([secondCall.input, secondCall.output, secondCall.cachedInput, secondCall.workInput], [140, 5, 100, 40]);
  assert.throws(() => codexWorkCall(draft, revision, setup), /inconsistent/);
  const run = {
    id: "candidate", pair: "a", task: "booking", protocol: "trial", mode: "text", model: "example", tokenizer: "example",
    stack: "solui", verified: true, elapsedMs: 100, defects: 0, repairIterations: 0, regressions: 0,
    calls: [firstCall, secondCall],
  };
  const baseline = { ...run, id: "baseline", stack: "html-css-js", calls: [firstCall, { ...secondCall, workInput: 60 }] };
  const { totals, comparisons } = compareRuns([run, baseline]);
  assert.equal(totals[0].totalTokens, 275);
  assert.equal(totals[0].estimatedPeakWorkInputTokens, 40);
  assert.equal(totals[0].estimatedWorkTokensPerVerifiedTask, 75);
  assert.deepEqual(comparisons[0].estimatedVerifiedPairWorkTokens, { candidate: 75, baseline: 95 });
  const partial = { ...baseline, calls: [firstCall, { ...secondCall, workInput: null }] };
  assert.equal(compareRuns([run, partial]).comparisons[0].estimatedVerifiedPairWorkTokens, undefined);
});

test("paired benchmark accounting retains failures, missing partners, and quality gaps", () => {
  const record = {
    task: "booking", stack: "solui", model: "example", tokenizer: "example",
    protocol: "trial", mode: "text", elapsedMs: 100, repairIterations: 0, defects: 0, regressions: 0,
    calls: [{ input: 40, output: 10 }], verified: true,
  };
  const paired = [
    { ...record, id: "candidate-a", pair: "a", elapsedMs: 200, calls: [{ input: 40, output: 10 }, { input: 10, output: 2 }], rounds: [
      { revision: false, defects: [], manualChecks: [], tokens: { input: 40, output: 10 }, elapsedMs: 160 },
      { revision: true, defects: [], manualChecks: [], tokens: { input: 10, output: 2 }, elapsedMs: 39 },
    ] },
    { ...record, id: "baseline-a", pair: "a", stack: "html-css-js", rounds: [
      { revision: false, defects: [], manualChecks: ["Check label contrast"], tokens: { input: 40, output: 10 } },
    ] },
    { ...record, id: "example/booking/2/solui", verified: false, repairIterations: 1, defects: 1, rounds: [
      { revision: false, defects: ["Compile failed", "Invalid input"], tokens: { input: 40, output: 10 } },
      { revision: false, defects: ["Still fails"], tokens: null },
    ], usageComplete: false },
    { ...record, id: "example/2/html-css-js", stack: "html-css-js" },
    { ...record, id: "candidate-c", pair: "c", verified: false, calls: [] },
  ];
  const report = compareRuns(paired);
  const [comparison] = report.comparisons;
  assert.equal(comparison.pairedRuns, 2);
  assert.equal(comparison.verifiedPairs, 1);
  assert.deepEqual(comparison.verifiedPairTokens, { candidate: 62, baseline: 50 });
  assert.deepEqual(comparison.verifiedPairPeakInputTokens, { candidate: 40, baseline: 40 });
  assert.deepEqual(comparison.verifiedPairElapsedMs, { candidate: 200, baseline: 100 });
  assert.deepEqual(comparison.pairs[0].candidate.evidence.revision, { rounds: 1, totalTokens: 12, elapsedMs: 39 });
  assert.deepEqual(comparison.pairs[0].baseline.evidence.manualChecks, ["Check label contrast"]);
  assert.equal(comparison.pairs[1].candidate.evidence.defectReports, 3);
  assert.equal(comparison.pairs[1].candidate.evidence.failedRounds, 2);
  assert.equal(comparison.pairs[2].baseline, null);
  assert.equal(report.totals[0].tokensPerVerifiedTask, null);
  const [missingUsage] = compareRuns([paired[0], { ...paired[1], usageComplete: false }]).comparisons;
  assert.equal(missingUsage.verifiedPairTokens, null);
  assert.equal(missingUsage.verifiedPairPeakInputTokens, null);
  assert.throws(() => compareRuns([...paired, { ...paired[0], id: "different-run" }]), /Duplicate benchmark pair/);
  assert.throws(() => compareRuns([{ ...record, id: "opaque" }]), /Missing pair identifier/);
});

const board = await readFile("examples/workboard.solui", "utf8");

test("resolves translated labels, typed instances, form fields and dynamic row locations", () => {
  const app = compile(board.replace("version=1", "version=1 lang=ka"));
  assert.match(app.html, /პროექტების დაფა/);
  assert.match(app.html, /<h1 data-solui="directoryTitle--titleText">Project directory/);
  assert.match(app.html, /<h2 data-solui="createTitle--titleText">New project/);
  assert.throws(() => compile(board.replace("version=1", "version=1 lang=de")), /Missing translation/);
  assert.throws(() => compile(board.replace('title="Project directory" level=1', 'title="Project directory" level="1"')), /parameter level/);
  assert.throws(() => compile(board.replace("$form.owner", "$form.missing")), /form input missing/);
  assert.throws(() => compile(board.replace("field=owner", "field=unknown")), /Missing collection field/);
  const repair = replaceProperty(board, "cards--project--actions--done--item--atlas", "label", "Mark complete", "Finish");
  assert.match(repair.source, /button done "Finish"/);
  assert.deepEqual(repair.affected, ["cards--project--actions--done"]);
  assert.throws(() => replaceProperty(board, "search--item--atlas", "label", "Find projects", "Search"), /Unknown rendered ID/);
});

test("rejects ambiguous declarations and invalid references before producing an app", () => {
  assert.throws(() => compile(board.replace("item atlas", "item habitat")), /Duplicate collection key/);
  assert.throws(() => compile(board.replace("open composer", "open missing")), /Unknown dialog/);
  assert.throws(() => compile(board.replace('input name "Project name"', 'input name "Project name" label=Another')), /Duplicate property/);
  assert.throws(() => compile(board.replace("type=search", "type=search name=dataset")), /reserved form field/);
  assert.throws(() => compile(board.replace("level=2 field=name", "level=2 field=name label=redundant")), /exclusive content/);
  assert.throws(() => compile(board.replace("version=1", "version=1 lang=abcd")), /Invalid language tag/);
});

test("locates a mismatched field reference at the action value and reports choices from its form", () => {
  const source = example.replace("from=email", "from=badField");
  assert.throws(() => compile(source), error => {
    if (!(error instanceof SourceError) || !error.detail) return false;
    const { start, end } = error.location;
    const form = error.detail.related[0].location;
    return error.message.includes("requires form input badField") && source.slice(start, end) === "badField" &&
      error.detail.hint === 'Read a field from the attached form. Available names ["date","email"].' &&
      JSON.stringify(error.detail.formReference) === JSON.stringify({ names: ["date", "email"], prefix: "" }) &&
      source.slice(form.start, form.end).startsWith("form bookingForm ");
  });
  const duplicate = example.replace('state confirmation value="";',
    'state confirmation value="";\n  state confirmation value="";');
  assert.throws(() => compile(duplicate), error =>
    error instanceof SourceError && /Duplicate top-level ID confirmation/.test(error.message) &&
    error.detail?.related.length === 1 && error.detail.related[0].location.line < error.location.line);
});

test("identifies both page declarations that render a duplicate ID", () => {
  const duplicate = example.replace("text confirmationLabel", "text intro");
  assert.throws(() => compile(duplicate), error => {
    if (!(error instanceof SourceError) || !error.detail) return false;
    const first = error.detail.related[0].location;
    return error.message === "Duplicate rendered ID intro" &&
      duplicate.slice(error.location.start, error.location.end) === "intro" &&
      duplicate.slice(first.start, first.end).startsWith("text intro") &&
      error.detail.hint.startsWith('The declarations are on pages "booking" and "receipt".');
  });
});

test("locates an unknown action reference and reports available declarations", async () => {
  const directory = await readFile("examples/directory.solui", "utf8");
  const source = directory.replace("action=lookup", "action=missingLookup");
  assert.throws(() => compile(source), error => {
    if (!(error instanceof SourceError) || error.message !== "Unknown action missingLookup") return false;
    const related = error.detail.related.map(({ location }) => source.slice(location.start, location.end));
    return source.slice(error.location.start, error.location.end) === "missingLookup" &&
      error.detail.hint === 'Reference a declared action. Available names ["lookup","addContact"].' &&
      JSON.stringify(related) === '["lookup","addContact"]';
  });
});

test("points at an unsupported text property and explains the binding syntax", () => {
  const source = example.replace("bind=confirmation", "value = confirmation");
  assert.throws(() => compile(source), error => {
    assert.ok(error instanceof SourceError);
    assert.equal(error.message, "Unknown property value on text");
    assert.equal(source.slice(error.location.start, error.location.end), "value");
    assert.match(error.detail.hint, /bind=stateId.*label=/);
    assert.equal(error.detail.property.name, "value");
    assert.ok(error.detail.property.choices.includes("bind"));
    assert(error.detail.edit.choices.includes("bind"));
    assert(!error.detail.edit.choices.includes("field"));
    return true;
  });
});

test("points at unknown navigation targets in both actions and links", () => {
  for (const [from, to, expected] of [["go receipt", "go missing", "missing"], ["to=receipt", 'to="missing"', '"missing"']]) {
    const source = example.replace(from, to);
    assert.throws(() => compile(source), error => {
      assert.ok(error instanceof SourceError);
      assert.equal(error.message, "Unknown page missing");
      assert.equal(source.slice(error.location.start, error.location.end), expected);
      assert.deepEqual(error.detail.reference, { kind: "page", names: ["booking", "receipt"], expected });
      for (const [index, item] of error.detail.related.entries()) {
        assert.equal(source.slice(item.location.start, item.location.end), error.detail.reference.names[index]);
      }
      return true;
    });
  }
});

test("compiler edits repair only the chosen token for declarations, values and property names", () => {
  const reference = compile(example);
  const cases = [
    ["go receipt", "go missing", "receipt", "identifier"],
    ["set confirmation", "set missing", "confirmation", "identifier"],
    ["to=receipt", 'to="missing"', "receipt", "value"],
    ["to=receipt", 'to="\\u006dissing"', "receipt", "value"],
    ["action=book", "action=missing", "book", "value"],
    ["from=email", "from=missing", "email", "value"],
    ["bind=confirmation", "bind=missing", "confirmation", "value"],
    ["bind=confirmation", "output=confirmation", "bind", "property"],
  ];
  for (const [from, to, choice, kind] of cases) {
    const broken = example.replace(from, to);
    assert.notEqual(broken, example);
    assert.throws(() => compile(broken), error => {
      const edit = error.detail.edit;
      assert.equal(edit.kind, kind);
      const { start, end } = edit.location;
      assert.equal(broken.slice(start, end), edit.expected);
      assert.throws(() => applyDiagnosticEdit(broken, edit, "undeclared-choice"), /one of the options/);
      assert.throws(() => applyDiagnosticEdit(" " + broken, edit, choice), /location changed/);
      const fixed = applyDiagnosticEdit(broken, edit, choice).source;
      assert.equal(fixed.slice(0, start), broken.slice(0, start));
      assert(fixed.endsWith(broken.slice(end)));
      const app = compile(fixed);
      assert.equal(app.html, reference.html);
      assert.equal(app.js, reference.js);
      return true;
    });
  }
});

test("compiler edit choices for shared actions are available in every attached form", () => {
  const source = `app shared version=1 {
state status="";
action save { set status from=missing; }
page home "Profile" {
  form first=save { input firstShared "Full name" name="full name"; input firstOnly "Department"; }
  form second=save { input secondShared "Full name" name="full name"; input secondOnly "Office"; }
}
}`;
  assert.throws(() => compile(source), error => {
    const edit = error.detail.edit;
    assert.deepEqual(edit.choices, ["full name"]);
    const fixed = applyDiagnosticEdit(source, edit, "full name").source;
    assert.doesNotThrow(() => compile(fixed));
    assert.match(fixed, /from="full name"/);
    return true;
  });
  const unshared = source.replace('name="full name"; input secondOnly', 'name=disjoint; input secondOnly');
  assert.throws(() => compile(unshared), error => error.detail.edit === undefined && /requires form input/.test(error.message));
});

test("a collection field rename remains available in repeat templates", () => {
  const source = 'app catalogue version=1 { collection entries { item first name="Item"; } ' +
    'page home "Home" { repeat results=entries { text result output=name; } } }';
  assert.throws(() => compile(source), error => {
    const edit = error.detail.edit;
    assert(edit.choices.includes("field"));
    const fixed = applyDiagnosticEdit(source, edit, "field");
    assert.match(compile(fixed.source).html, /data-field="name"/);
    return true;
  });
});

test("validates opt-in service deadlines", async () => {
  const directory = await readFile("examples/directory.solui", "utf8");
  assert.doesNotThrow(() => compile(directory));
  for (const timeout of ["0", "-1", "0.5", "2147483648", '"short"']) {
    assert.throws(() => compile(directory.replace("timeout=10000", "timeout=" + timeout)), /positive integer in milliseconds/);
  }
  assert.throws(() => compile(directory.replace("timeout=10000", 'timeoutMessage="Try later"')), /timeoutMessage requires timeout/);
});

test("validates service outcome actions and prevents automatic request cycles", () => {
  const source = `app app version=1 {
    state phase=idle; state result=""; state nextPhase=idle; state nextResult="";
    service first status=phase result=result timeout=500 onEmpty=retry;
    service second status=nextPhase result=nextResult;
    action retry { request second query="$state.result"; }
    page home "Home" { heading title "Home"; }
  }`;
  assert.doesNotThrow(() => compile(source));
  assert.throws(() => compile(source.replace("onEmpty=retry", "onEmpty=missing")), /Unknown action missing/);
  assert.throws(() => compile(source.replace("timeout=500 onEmpty=retry", "onTimeout=retry")), /onTimeout requires timeout/);
  assert.throws(() => compile(source.replace("$state.result", "$form.query")), /cannot read form fields/);
  assert.throws(() => compile(source.replace("request second", "request first")), /cycle of automatic requests/);
  assert.throws(() => compile(source.replace("result=nextResult;", "result=nextResult onSuccess=returnToFirst;")
    .replace('    page home', '    action returnToFirst { request first; } page home')), /cycle of automatic requests/);
});

test("applies local language metadata to form controls, live text and component parameters", () => {
  const source = 'app localized "Support" version=1 lang=en {' +
    'message fieldName en="Appointment" ar="موعد";' +
    'component dateControl { param lang; input date message=fieldName type=date lang="$lang" dir=rtl; }' +
    'page home "Support" { use dateBlock component=dateControl lang=ar-EG; text notice message=fieldName lang=ar live=true; } }';
  const { html } = compile(source);
  assert.match(html, /data-solui="dateBlock"><fieldset class="field date-field" lang="ar-EG" dir="rtl"><legend><label[^>]+>موعد<\/label>/);
  assert.match(html, /data-solui="notice" lang="ar".*data-solui-status-text[^>]+lang="ar">موعد<\/span>/);
  assert.throws(() => compile(source.replace("lang=ar live=true", 'lang="ar bad" live=true')), /Invalid language tag/);
  assert.throws(() => compile(source.replace("dir=rtl", "dir=vertical")), /Invalid text direction/);
});

test("requires one label source for each select option", () => {
  const source = 'app choices version=1 { message optionLabel en="First"; page home "Home" {' +
    'select selection "Category" { option first value=first message=optionLabel; } } }';
  assert.match(compile(source).html, /<option value="first">First<\/option>/);
  assert.throws(() => compile(source.replace("message=optionLabel", "")), /Specify exactly one of label or message/);
  assert.throws(() => compile(source.replace("message=optionLabel", 'label="First" message=optionLabel')), /Specify exactly one of label or message/);
  assert.throws(() => compile(source.replace("message=optionLabel", "message=optionLabel lang=ar")), /Missing translation ar for optionLabel/);
});

test("rejects case-equivalent translation keys at both source locations", () => {
  const source = 'app languages version=1 { message label en="First" EN="Second"; page home "Home" { heading title message=label; } }';
  assert.throws(() => compile(source), error => {
    assert.match(error.message, /Duplicate translation for EN/);
    assert.equal(source.slice(error.location.start, error.location.end), "EN");
    const first = error.detail.related[0].location;
    assert.equal(source.slice(first.start, first.end), "en");
    return true;
  });
});

test("validates service feedback outputs and renders an atomic status region", async () => {
  const directory = await readFile("examples/directory.solui", "utf8");
  assert.match(compile(directory).html, /data-solui="searchStatus"[^>]+role="status" aria-atomic="true" aria-live="off"><span data-solui-status-text aria-live="polite" aria-atomic="true"><\/span><\/p>/);
  assert.throws(() => compile(directory.replace("feedback=searchFeedback", "feedback=busy")), /feedback requires a text state/);
  assert.throws(() => compile(directory.replace("feedback=searchFeedback", "feedback=issue")), /outputs must be distinct: issue/);
  assert.throws(() => compile(directory.replace("feedback=searchFeedback", "")), /messages require a feedback state/);
  assert.throws(() => compile(directory.replace("feedback=searchFeedback", "feedback=searchFeedback announceResult=true")), /requires a scalar result/);
});

test("bounds collections by their expanded multi-element layout", () => {
  const rows = count => Array.from({ length: count }, (_, index) => 'item row' + index + ' name="Record";').join("");
  const detail = Array.from({ length: 10 }, (_, index) => 'text field' + index + ' field=name;').join("");
  const app = count => 'app catalogue version=1 { collection records {' + rows(count) +
    '} page home "Catalogue" { repeat results collection=records { card record {' + detail + '} } } }';
  assert.doesNotThrow(() => compile(app(1000)));
  assert.throws(() => compile(app(10000)), /Collection templates exceed 100000 DOM elements/);
  assert.throws(() => compile(app(10001)), /Collection exceeds 10000 items/);
});

test("allows state and DOM IDs to use the same meaningful name without making lookups ambiguous", () => {
  const source = 'app demo "Example" version=1 { state result value=""; page home "Home" { text result bind=result role=status; } }';
  const output = compile(source);
  assert.equal(output.sourceMap.result.kind, "text");
  assert.match(output.html, /data-solui="result"[^>]+role="status"/);
  assert.throws(() => compile(source.replace("role=status", "role=button")), /Unsupported text role/);
  assert.throws(() => compile(source.replace('role=status;', 'role=status; text result "Repeated";')), /Duplicate rendered ID/);
});

test("adds and removes explicit properties while preserving comments and neighboring declarations", () => {
  const input = 'app example version=1 { page home "Home" { text intro "Hello" # this comment stays\n; } }';
  const added = replaceProperty(input, "intro", "maxWidth", null, 320);
  assert.match(added.source, /"Hello" maxWidth=320 # this comment stays/);
  const removed = replaceProperty(added.source, "intro", "maxWidth", 320, null);
  assert.equal(compile(removed.source).html, compile(input).html);
  assert.match(removed.source, /# this comment stays/);
  assert.throws(() => replaceProperty(added.source, "intro", "maxWidth", null, 300), /changed since inspection/);
});

test("replaces one subtree without altering surrounding source or losing its ID", () => {
  const source = 'app example version=1 { page home "Home" { stack content { text intro "Hello"; } text other "Keep"; } }';
  const before = 'stack content { text intro "Hello"; }';
  const after = 'card content { text intro "Hello"; text detail "More"; }';
  const replacement = replaceDeclaration(source, "content", before, after);
  assert.deepEqual(replacement.affected, ["content", "intro"]);
  assert.equal(replacement.source, source.replace(before, after));
  assert.throws(() => replaceDeclaration(source, "content", before, 'card renamed {}'), /preserve its ID/);
  assert.throws(() => replaceDeclaration(replacement.source, "content", before, after), /changed since inspection/);
});

test("exposes the requested guide topic without loading other sections into model context", async () => {
  const guide = await languageGuide();
  assert.ok(guide.topics.some(topic => topic.id === "actions"));
  const actions = await languageGuide("actions");
  assert.match(actions.text, /append, edit, remove/);
  assert.doesNotMatch(actions.text, /SOLUI language reference/);
  const formGuide = await languageGuide("form-echo-quickstart");
  const source = /~~~solui\n([\s\S]+?)\n~~~/.exec(formGuide.text)?.[1];
  assert.ok(source, "The form quickstart includes a complete example");
  const compiled = compile(source);
  assert.match(compiled.html, /<main data-solui="home"/);
  assert.match(compiled.html, /role="status"/);
  await assert.rejects(languageGuide("missing"), /Unknown guide topic/);
});

test("nested component instances keep independent arguments and a shared editable definition", () => {
  const source = 'app example version=1 { component headingTemplate { param label; heading title label="$label" level=2; }' +
    ' component panel { param title; card content { use heading component=headingTemplate label="$title"; } }' +
    ' page home "Home" { heading mainTitle "Home"; use first component=panel title=North; use second component=panel title=South; } }';
  const first = "first--content--heading--title";
  const second = "second--content--heading--title";
  const app = compile(source);
  assert.match(app.html, /<h2 data-solui="first--content--heading--title">North<\/h2>/);
  assert.match(app.html, /<h2 data-solui="second--content--heading--title">South<\/h2>/);
  assert.equal(app.sourceMap[first].location.start, app.sourceMap[second].location.start);
  const changed = replaceProperty(source, first, "level", 2, 3);
  assert.deepEqual(changed.affected, [first, second]);
  assert.equal((compile(changed.source).html.match(/<h3 /g) ?? []).length, 2);
});
