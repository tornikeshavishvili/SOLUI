# Directory deployment reference

The exported directory runs behind Caddy over HTTPS. Caddy authenticates browser requests and serves only the compiled pages, scripts, stylesheet, font and notices listed in its configuration. It forwards the directory API to a separate Node process on loopback. The service uses its own credential for that hop and stores its SQLite database outside the site export. [Caddy authentication](https://caddyserver.com/docs/caddyfile/directives/basic_auth) · [Caddy reverse proxy](https://caddyserver.com/docs/caddyfile/directives/reverse_proxy)

The Node service requires the configured HTTPS origin on writes and checks browser origin metadata when present. It accepts search and create requests at a single API path. The reference grants both operations to the configured directory account.

## Build and start

Use Node 24 and Caddy. Build the directory with its trusted browser host and export the files to a fresh public directory.

~~~sh
npm run compile
node dist/cli.js build examples/directory.solui .solui/directory --host examples/directory.host.js
node dist/cli.js export .solui/directory .solui/directory-public
~~~

Set these environment variables for the service and gateway. Use a private configuration source for credentials and the password hash.

| Process | Variable | Value |
|---|---|---|
| Node | SOLUI_DIRECTORY_DATABASE | Absolute SQLite file path outside the public directory. The parent directory must exist. |
| Node | SOLUI_DIRECTORY_ORIGIN | Normalized HTTPS origin without a trailing slash. Example: https://127.0.0.1:8443. |
| Node | SOLUI_DIRECTORY_PORT | Loopback port, with a default of 4100. |
| Both | SOLUI_DIRECTORY_SERVICE_TOKEN | Shared random token of 32 to 128 base64url characters. |
| Caddy | SOLUI_SITE_ADDRESS | HTTPS site address, corresponding to the configured origin. |
| Caddy | SOLUI_SITE_BIND | Listener address. Defaults to 127.0.0.1. |
| Caddy | SOLUI_SITE_ROOT | Absolute path to the exported site. Use forward slashes on Windows. |
| Caddy | SOLUI_SITE_USER | Directory username. |
| Caddy | SOLUI_SITE_PASSWORD_HASH | Hash from the interactive caddy hash-password command. |
| Caddy | SOLUI_DIRECTORY_UPSTREAM | Node loopback address and port, for example 127.0.0.1:4100. |

Run the Node service and gateway in separate supervised processes. Caddy selects its certificate issuer from the configured site address. A public hostname needs a certificate and DNS and port configuration appropriate to its host. [Caddy automatic HTTPS](https://caddyserver.com/docs/automatic-https) · [Running Caddy](https://caddyserver.com/docs/running)

~~~sh
node examples/directory-service.mjs
caddy run --config examples/directory.Caddyfile --adapter caddyfile
~~~

## Verify the deployment

Set SOLUI_DIRECTORY_CADDY to the absolute path of a Caddy binary. The benchmark creates an independent loopback deployment, SQLite file and short-lived local certificate state under .solui. The Node HTTPS client verifies the certificate and hostname with the generated root. The isolated browser context allows the fixture certificate and limits its requests to the local gateway. The test includes authenticated access, denial of anonymous requests and wrong-origin writes, exclusion of private files, failure and recovery after a service restart, and persistence after reopening SQLite.

~~~sh
node benchmark/directory-soak.mjs 3 16
node benchmark/directory-soak.mjs 500 512
~~~

The extended workload uses four Chromium sessions. It measures navigation, create and search latency, mounted nodes and service memory. The production release review still needs the intended host, expected demand, account policy, and performance and availability budgets.

After the HTTPS workload, the verifier takes an online SQLite snapshot into the private fixture workspace while the original service answers a search. It checks snapshot integrity, starts the service on the restored copy behind the same gateway, checks every workload record, and creates and finds a new contact in the browser. It then reopens the original database and verifies that the restore-only contact stayed in the copy. The gateway returns 404 for the backup path. [SQLite online backup](https://sqlite.org/backup.html) · [Node SQLite backup](https://nodejs.org/api/sqlite.html#sqlitebackupsource-db-path-options)

## Measured workload

The Windows reference run used Caddy 2.11.9, Node 24.21.0 and Chromium 161.0.8219.4 on an Intel Core Ultra 9 285HX. Four browsers completed 500 cycles each against a directory seeded with 512 fixture contacts. Both the snapshot restore and the reopened original contained all 2,512 workload records. Browser errors and SOLUI runtime errors were both zero. [Snapshot restore run](../benchmark/results/directory-https-snapshot-restore.json) · [Prior workload](../benchmark/results/directory-https-soak.json)

| Check | Samples | Result |
|---|---:|---:|
| Initial navigation and visible search field | 4 | 51.02 ms maximum |
| Create contact | 2,000 | 71.96 ms p95 |
| Search for one match | 2,000 | 72.57 ms p95 |
| Search returning 512 mounted results | 404 | 92.95 ms p95 |
| Browser DOM after the sampled full searches | 80 | 4,645 nodes at each sample |
| SQLite service process RSS | 80 | 61.91 to 74.33 MiB |

The timed workload took 136.636 seconds on loopback. The backup and concurrent search took 21 ms. The service restart and first successful browser search against the copy took 156 ms. These are individual recovery observations. The target deployment review needs measurements on the intended host and network.
