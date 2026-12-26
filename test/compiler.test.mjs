import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { compile } from "../dist/compiler.js";
import { SourceError } from "../dist/language.js";
import { summarizeRuns } from "../dist/metrics.js";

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
});
