# Starter and REST proxy

## Start from an empty directory

Install Node.js 24 or later and the SOLUI CLI. From a checkout, `npm ci` and `npm pack` build the package. Install or update the CLI using the tarball produced by that command, for example `npm install --global ./solui-0.1.7.tgz`. The npm registry package with the bare name `solui` is a different project.

~~~sh
solui init my-app
cd my-app
npm run dev
~~~

Open the printed loopback URL. Search for `notebook` to see a product. Search for `offline` to trigger an error and try a new search. The starter uses explicit local fixtures so it can run before you configure an upstream. `solui init` requires a new project directory.

## Follow token usage and verification

Run `npm run dev` as usual. The server terminal shows live usage for Codex or Claude Code sessions started in the same project directory, including reported cached input. It prints a new line when token usage or verification changes. The server shows the latest session for each client and reads additional transcript records as they arrive. Claude Code totals include cache reads and cache creation. All processing is local.

`npm run verify` publishes the last browser run, its result, number of views and manual findings. A run from before the current recorded turn is marked as previous. Start the development server and your assistant from the project root so both report against the same project.

By default each live usage line projects rough savings against HTML/CSS/JS and React + MUI from the tokens used since attachment. It assumes the bundled Preferences benchmark ratio applies to your work. For each comparison, SOLUI multiplies your token count by the benchmark's baseline-to-SOLUI token ratio, subtracts your token count, and rounds the result. Actual savings depend on the task, model and context. The projection counts tokens, including cached input. Billing depends on the provider and cache pricing.

For a narrower estimate tied to a comparable task and passing check in your project, create `solui.metrics.toon` in the project root before starting `npm run dev`.

~~~toon
task: preferences-generation-and-revision
~~~

Choose the task only when the work matches the benchmark brief. You can set `benchmark` to the path of your own paired runs report, using its task ID. Start the monitor before the task and run verification when the work is ready. At a passing check the log can show measured SOLUI usage since attachment and estimated comparator usage and savings. It requires an identified matching model, an unambiguous measured session, fully verified benchmark pairs, and observed usage no larger than the largest matched SOLUI run. The estimate scales the benchmark's raw token ratio. Cached tokens remain part of that count, so the estimate is not a billing estimate.

When a comparable passing checkpoint qualifies, its estimate takes precedence over the rough projection. If token usage rises after the check, the estimate still shows the token count it was based on. A new qualifying check prints the full table. Before a matching check or outside the benchmark's verified range, the live line shows the rough projection.

For a standalone usage view, use `solui metrics --watch` or `solui metrics --watch --provider claude`. You can add `--session <id-or-session.jsonl>` to select another local session, `--once` for a snapshot, or `--benchmark <runs.json>` for your own measured comparisons. [Benchmark protocol](../benchmark/README.md#continuing-codex-sessions)

## Connect an API

Edit `proxy.toon` to declare the upstream origin, operation, and the request and response fields. Existing JSON contracts are still accepted. This starter operation maps the SOLUI `query` argument to the upstream `q` query parameter. It reads the upstream `products` array and exposes `id` and `name` to the browser.

~~~toon
version: 1
upstreams:
  catalog:
    origin: "https://catalog.example.com"
    bearerEnv: CATALOG_TOKEN
operations:
  search:
    upstream: catalog
    method: GET
    path: /products
    query:
      q: query
    response:
      path: products
      fields:
        id: id
        name: title
~~~

Copy `.env.example` to `.env` and set the credential privately. For an API that accepts a key, replace `bearerEnv` with an `apiKey` object containing `header: x-api-key` and `env: CATALOG_TOKEN`. Omit the credential option for a public upstream. The connected starter loads `.env` into the proxy only, and process environment values take precedence.

~~~sh
npm run check:proxy
npm run dev:connected
~~~

Restart the server after changing the proxy manifest, fixtures or environment. SOLUI source and browser host edits still use the usual preview reload behavior.

The browser invokes an operation by POSTing a JSON object to `/api/solui/<operation>`. The manifest chooses the upstream URL and method. Supported methods are GET, POST, PUT, PATCH and DELETE. A segment such as `/products/{id}` takes a slug or numeric ID from the `id` argument. `query` and `body` map upstream field names to browser argument names. Request values use JSON scalars. The optional `response.path` selects a JSON array or object at a dotted path, and `response.fields` projects scalar fields from it. Omit `response` to return `null` after a successful write. A fixture can match named arguments with `when` and supply a `status` and upstream-shaped `value`.

## AI-controlled workflow

An AI agent can read and edit `proxy.toon`, `host.js`, and `app.solui` to add an operation or change its mapping. It can run `solui proxy proxy.toon search` to read just the named operation, or `solui proxy proxy.toon --proxy-fixtures fixtures.toon` to validate the manifest and fixtures. It needs the credential variable name. The operator supplies the value in the server environment. The project runs through the normal SOLUI compiler and runtime.

Install Playwright browser binaries matching the CLI package before running `npm run verify`. The starter's verification uses its local success, retry and empty-result scenarios. `solui dev`, `serve`, `verify`, `inspect`, `repair` and `repair-project` accept `--proxy proxy.toon`, optional `--proxy-env .env` and optional `--proxy-fixtures fixtures.toon`. A trusted `--api` handler can serve other routes at the same origin. See [configuration formats](09_LANGUAGE.md#configuration-formats) for JSON conversion.

## Server controls

Use a public HTTPS hostname for an external upstream. For a local service or test, an origin on `127.0.0.1` or `[::1]` requires explicit `"loopback": true`. External requests connect to a validated public address, verify TLS, and stop at redirects. The proxy limits request size, response size, concurrency and upstream time. Browser authorization headers and cookies are not forwarded. Successful responses contain only projected fields. Error responses report the failure without returning upstream bodies. [OWASP guidance on outbound requests](https://cheatsheetseries.owasp.org/cheatsheets/Server_Side_Request_Forgery_Prevention_Cheat_Sheet.html)

Keep `.env` and other private configuration outside public assets. The compiled site still exports static HTML, CSS, and JavaScript. For deployment, serve `/api/solui/` at the same origin through a trusted Node server. Apply your application's user authentication and permission checks before invoking the proxy for privileged upstream operations. The Node API exposes `createRestProxy(config, options)` and `loadRestProxy(path, options)` for that integration.
