import assert from "node:assert/strict";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { build as bundle } from "esbuild";
import { chromium } from "playwright";
import { prepareBuild, publish } from "../dist/build.js";
import { serve } from "../dist/serve.js";

test("a bundled React component integrates with SOLUI state and unmounts with its collection row", async t => {
  await mkdir(".solui", { recursive: true });
  const dir = await mkdtemp(join(".solui", "react-host-"));
  const host = join(dir, "react-widget.js");
  const widget = await bundle({
    stdin: {
      resolveDir: fileURLToPath(new URL(".", import.meta.url)),
      loader: "jsx",
      contents: 'import React from "react";import {createRoot} from "react-dom/client";' +
        'window.solui.define("reactWidget", root => {' +
        'const app = createRoot(root);' +
        'app.render(<button type="button" onClick={() => window.solui.set("count",window.solui.get("count")+1)}>Increment</button>);' +
        'return () => { app.unmount(); document.body.dataset.reactUnmounted="true"; }; });',
    },
    bundle: true,
    format: "esm",
    platform: "browser",
    define: { "process.env.NODE_ENV": '"production"' },
    write: false,
  });
  await writeFile(host, widget.outputFiles[0].contents);
  const source = 'app example "Integration" version=1 { state count value=0; collection rows { item alpha; } ' +
    'action clear { remove rows key=alpha; } page home "Integration" { heading title "Integration"; ' +
    'text total bind=count; repeat list collection=rows { slot widget component=reactWidget {} } ' +
    'button clearRows "Remove widget" action=clear; } }';
  const output = join(dir, "site");
  await publish(output, await prepareBuild(source, { host }));
  const boundary = await serve(output);
  t.after(() => boundary.server.close());
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.goto(boundary.url);
    await page.getByRole("button", { name: "Increment" }).click();
    assert.equal(await page.locator('[data-solui="total"]').textContent(), "1");
    await page.getByRole("button", { name: "Remove widget" }).click();
    await page.locator('body[data-react-unmounted="true"]').waitFor();
    assert.equal(await page.getByRole("button", { name: "Increment" }).count(), 0);
    assert.equal(await page.locator('[data-solui="total"]').textContent(), "1");
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});
