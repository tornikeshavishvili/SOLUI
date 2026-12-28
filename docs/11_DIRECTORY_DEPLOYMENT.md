# Directory deployment reference

The exported directory runs behind Caddy over HTTPS. Caddy authenticates browser requests and serves only the compiled pages, scripts, stylesheet, font and notices listed in its configuration. It forwards the directory API to a separate Node process on loopback. The service uses its own credential for that hop and stores its SQLite database outside the site export. [Caddy authentication](https://caddyserver.com/docs/caddyfile/directives/basic_auth) · [Caddy reverse proxy](https://caddyserver.com/docs/caddyfile/directives/reverse_proxy)

The Node service requires the configured HTTPS origin on writes and checks browser origin metadata when present. It accepts search and create requests at a single API path. The reference grants both operations to the configured directory account.

A fresh production database starts empty. Existing rows remain in place when the service starts. The local preview loads the sample contacts for demonstrations and browser review.

The browser retains a request key in memory for the current add form submission and reuses it when the user retries an unchanged submission after a timeout or lost response. The API accepts the optional Idempotency-Key header with a quoted version 4 UUID. A matching normalized request returns the original 201 response. Reusing the key with a different name or team returns 409. SQLite records the request key and the new contact in the same transaction. Existing databases gain the receipt table on startup. [SQLite transaction behavior](https://www.sqlite.org/lang_transaction.html) · [HTTP idempotency key draft](https://datatracker.ietf.org/doc/draft-ietf-httpapi-idempotency-key-header/)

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

## Back up and verify recovery

Run the backup command on the service host while the directory is running. Choose a fresh filename in a private directory on a filesystem that supports hard links.

~~~sh
node examples/directory-backup.mjs "/srv/solui/contacts.sqlite" "/srv/solui/backups/contacts-2026-12-27.sqlite"
~~~

The command takes an online SQLite snapshot and checks its integrity, foreign keys and contacts table before publishing it under the requested filename. It reports the page and contact counts. A repeated command with the same destination preserves the original snapshot. To verify recovery, make a private copy of the snapshot and start a staging service with its database path set to the copy. Check that contacts are searchable and a new staging contact can be saved. [SQLite online backup](https://www.sqlite.org/backup.html)

## Verify the deployment

Retain the reviewed export. Once the authorized site is running, set `SOLUI_CHECK_USER` and `SOLUI_CHECK_PASSWORD` in your private environment and run the deployment check against its HTTPS origin.

~~~sh
node examples/directory-check.mjs https://directory.example.test .solui/directory-public
~~~

The check validates the certificate and requires HTTP 401 without credentials on the home page, its `/index.html` alias, the five static assets and the directory API. It compares the six authenticated files byte for byte with the reviewed export and checks that an empty authenticated search reaches the API. It makes GET requests and reports the protected paths, checked files and status codes. Use staging for write, load and recovery tests.

Set SOLUI_DIRECTORY_CADDY to the absolute path of a Caddy binary. The benchmark creates an independent loopback deployment, SQLite file and short-lived local certificate state under .solui. The Node HTTPS client verifies the certificate and hostname with the generated root. The isolated browser context allows the fixture certificate and limits its requests to the local gateway. The test includes authenticated access, denial of anonymous requests and wrong-origin writes, exclusion of private files, failure and recovery after a service restart, and persistence after reopening SQLite.

~~~sh
node benchmark/directory-soak.mjs 3 16
node benchmark/directory-soak.mjs 500 512
~~~

The extended workload uses four Chromium sessions. It measures navigation, create and search latency, mounted nodes and service memory. The production release review still needs the intended host, expected demand, account policy, and performance and availability budgets.

After the HTTPS workload, the verifier runs the backup command while the original service answers a search. It checks that rerunning the command preserves the snapshot, starts the service on the restored copy behind the same gateway, checks every workload record, and creates and finds a new contact in the browser. It then reopens the original database and verifies that the restore-only contact stayed in the copy. The gateway returns 404 for the backup path. [Node SQLite backup](https://nodejs.org/api/sqlite.html#sqlitebackupsource-db-path-options)

Before the timed workload, the verifier lets an authenticated browser write commit and drops its response. It then restarts the service and verifies that the unchanged browser submission receives the original acknowledgement and finds one contact. It also verifies the response to a changed request with the same key and checks the original acknowledgement against the restored snapshot.

The verifier also stages one write from each of four authenticated browser sessions at the same restart. Two writes commit before the stop and lose their responses. The other two requests reach Caddy during the outage and receive 502. All four sessions keep their input values and retry with their original keys. The restored snapshot and reopened original must each contain one row for every recovered contact.

## Measured workload

The Windows reference run used Caddy 2.11.9, Node 24.21.0 and Chromium 161.0.8219.4 on an Intel Core Ultra 9 285HX. Four browsers completed 500 cycles each against a directory seeded with 512 fixture contacts. Both the snapshot restore and the reopened original contained all 2,512 workload records and the separate retry fixture. Browser errors and SOLUI runtime errors were both zero. [Write recovery run](../benchmark/results/directory-https-write-recovery.json) · [Prior snapshot restore run](../benchmark/results/directory-https-snapshot-restore.json)

| Check | Samples | Result |
|---|---:|---:|
| Initial navigation and visible search field | 4 | 51.39 ms maximum |
| Create contact | 2,000 | 72.47 ms p95 |
| Search for one match | 2,000 | 71.01 ms p95 |
| Search returning 512 mounted results | 404 | 94.27 ms p95 |
| Browser DOM after the sampled full searches | 80 | 4,645 nodes at each sample |
| SQLite service process RSS | 80 | 62.23 to 75.54 MiB |

The timed workload took 135.008 seconds on loopback. The backup and concurrent search took 22 ms. The service restart and first successful browser search against the copy took 152 ms. The separate write retry took 120 ms through restart. These are individual recovery observations. The target deployment review needs measurements on the intended host and network.

The v4 run completed the four-session restart and all 2,000 workload cycles with zero browser errors. The four retries succeeded in 48–53 ms after the service returned. The interval from requesting shutdown to service readiness was 101 ms, including the two outage responses. Both SQLite copies held the four recovered contacts and all 2,512 workload contacts. The 2,000 timed creates had a 72.72 ms p95 on loopback. [Concurrent restart run](../benchmark/results/directory-https-concurrent-write-recovery.json)

The Ubuntu 24.04 CI smoke run also used four browsers. All 12 workload cycles passed, with 28 persisted fixture and workload contacts, four recovered restart writes and zero browser errors. [Linux report](../benchmark/results/directory-https-linux-ci.json)

The v5 Windows replay started with an empty production database. Four browsers completed 120 cycles against 512 fixture contacts. The backup command verified 637 rows, including 632 fixture and workload contacts plus five retry records. A second backup attempt preserved the first file, and the restored service passed the browser search and save checks. Browser errors were zero. [Unseeded startup and backup replay](../benchmark/results/directory-https-unseeded-backup.json)

The v6 Windows replay added the operator deployment check. The check verified all six files served by Caddy over trusted HTTPS and failed when the comparison export contained a different `app.js`. All 120 browser cycles and the 637-row snapshot restore passed with zero browser errors. [Deployment check replay](../benchmark/results/directory-https-deployment-check.json)

The v7 Windows replay verified authentication on all eight paths checked by the operator command. A second isolated gateway allowed anonymous access to the API while protecting the home page. The checker rejected that configuration. The correctly configured gateway completed all 120 browser cycles and the 637-row snapshot restore with zero browser errors. [Protected routes replay](../benchmark/results/directory-https-protected-routes.json)

On December 27, 2026, npm reported zero advisories for the locked production, development and benchmark dependencies. The timestamped report records each command and the lockfile digest. Deployment acceptance also depends on the intended host, account policy and operational review. [Dependency audit](../benchmark/results/npm-dependency-audit.json)
