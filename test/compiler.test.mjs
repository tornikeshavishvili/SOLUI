import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { compile } from "../dist/compiler.js";
import { SourceError } from "../dist/language.js";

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
