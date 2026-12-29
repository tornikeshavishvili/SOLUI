# SOLUI catalog starter

AI agents complete the reading order in [AGENTS.md](AGENTS.md) before editing.

Use Node.js 24 or newer and an installed SOLUI CLI. In this directory, run `npm run dev` and open the printed address. Search for `notebook` to see a product, `offline` to try the retry flow, or `unmatched` to open the Product not found dialog. This preview uses the local responses in `fixtures.toon`.

The development terminal also shows local Codex and Claude Code token usage for this project and the latest browser verification result. The reference benchmark is labeled separately.

## Connect a REST API

1. In `proxy.toon`, set the catalog upstream to your API origin. Edit the named `search` operation's endpoint, query mapping and response fields.
2. Copy `.env.example` to `.env` and set the token privately. Use the environment variable name in `bearerEnv`. For an API key, use the `apiKey` object with `header: x-api-key` and `env: CATALOG_TOKEN` in place of `bearerEnv`. For public APIs, omit both credential settings.
3. Run `npm run check:proxy` and then `npm run dev:connected`. The connected script uses the actual REST upstream.

The browser sends arguments to `/api/solui/search`. The server supplies the credential and returns only the configured response fields. Keep secrets out of the operation manifest, app source and browser adapter.

## Verify a change

Install the Playwright browser binaries matching your SOLUI package. Use `npm run verify` for the local success, failure, retry and empty-state checks. Update the fixture and scenarios with API contract changes.

`npm run build` emits the app's HTML, CSS and JavaScript. Deploy it with a same-origin server that implements the proxy route. For authenticated or privileged operations, apply the application's access policy to those routes before exposing the app to users.
