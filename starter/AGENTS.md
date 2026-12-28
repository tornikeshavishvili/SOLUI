# Working on this SOLUI app

Read `app.solui` and the relevant named operation in `proxy.json`. Use `solui guide rest-proxy-quickstart` for the REST contract and `solui guide <topic>` for other language sections. The browser adapter in `host.js` connects SOLUI services to named proxy operations.

Edit upstreams, requests and response field mappings in `proxy.json`. Use `solui proxy proxy.json <operation>` to inspect one contract, and `npm run check:proxy` to validate the manifest and fixtures. Refer to environment variables by name. Keep credential values in the user's private server environment or local ignored `.env` file.

Update `fixtures.json` and `scenarios.json` when the contract or expected behavior changes. Use `npm run verify` to check the offline browser workflow. For live verification, use the API owner's approved test data and credentials with `npm run dev:connected`.
