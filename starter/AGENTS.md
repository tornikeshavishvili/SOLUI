# Working on this SOLUI app

Before your first edit in a fresh task, read `ONBOARDING.md`, `README.md`, and `package.json`. Read `app.solui`, its included modules, and the relevant fixture and scenario. Use `solui guide` to list topics and read the topics governing your task. For API work, read `host.js`, the relevant operation in `proxy.json`, and `solui guide rest-proxy-quickstart`. On Windows PowerShell, use `solui.cmd` and `npm.cmd` for those CLI commands.

Complete onboarding by identifying the app entry, state or action involved, any browser/server boundary, and the checks that will show the change worked. Keep this preflight short. Use `npm run verify` as the baseline when the existing scenario covers the change.

The browser adapter in `host.js` connects SOLUI services to named proxy operations.

Edit upstreams, requests and response field mappings in `proxy.json`. Use `solui proxy proxy.json <operation>` to inspect one contract, and `npm run check:proxy` to validate the manifest and fixtures. Refer to environment variables by name. Keep credential values in the user's private server environment or local ignored `.env` file.

Update `fixtures.json` and `scenarios.json` when the contract or expected behavior changes. Use `npm run verify` to check the offline browser workflow. For live verification, use the API owner's approved test data and credentials with `npm run dev:connected`.
