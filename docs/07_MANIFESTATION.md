# SOLUI manifestation

The examples exercise the workflow from description to real browser rendering, structured diagnosis, a guarded source edit, and re-verification. They include a two-page booking flow, an Arabic availability interface, a project board and a persistent directory.

## Architecture

The TypeScript parser creates a typed tree with source offsets. The compiler validates the tree and emits HTML, CSS, JavaScript, and a source map. Each rendered element has a stable SOLUI ID. A component instance prefixes its descendants’ IDs and maps them back to their declaration and instance. Browser runtime changes update declared state and bindings. Navigation preserves form values within a running page.

The inspector uses Chromium to read the actual visible elements and measure their boxes and state. The verifier runs geometry checks, axe rules, and supplied interaction scenarios. A repair addresses a rendered ID and an explicit source property. The patch checks the expected old value, compiles the result, and writes a new file. Editing a shared declaration can affect several instances. The patch reports their rendered IDs and browser checks still need to be rerun.

## Language v1

A declaration starts with an element type and an ID. Properties use `name=value`. Values can be quoted strings, bare identifiers, numbers, or booleans. Leaves end with `;` and containers use braces. Lines can include comments beginning with `#` outside quoted strings.

~~~solui
app example version=1 title="Example" {
  state message value="Ready";
  action greet {
    set message value="Hello";
  }
  page home title="Home" {
    heading title label="Example";
    text status bind=message live=true;
    button greetButton label="Say hello" action=greet;
  }
}
~~~

Use `nav` and `link` for page navigation, `stack`, `row`, and `card` for layout, and `form` with labeled `input` fields and a submit button. In actions, `set` accepts a literal or a named form field, `go` changes pages, and `emit` dispatches a named event for trusted host code. `when state=… equals=…` controls visibility. Components define one visual root and are instantiated with `use`. App properties cover locale, text direction, light/dark/system theme, and primary color.

Use `--css` to layer trusted styles over Material-inspired defaults. Use `--host` to include a trusted browser module. The module can listen for `solui:action` and call `window.solui.set()` to update declared scalar state. Generated descriptions can invoke declared actions. The trusted module controls whether any event triggers an external side effect. The preview server binds to loopback. For deployment, publish `index.html`, `app.css`, `app.js`, and `host.js` if used. Keep the source map with development artifacts.

~~~sh
node dist/cli.js build examples/availability.solui .solui/availability --host examples/availability.host.js
node dist/cli.js verify .solui/availability examples/availability.scenarios.json --api examples/availability.api.mjs
~~~

To build Workboard with its custom brand stylesheet, pass the stylesheet as a trusted build input. The browser suite verifies its computed typography and card corners along with the interaction scenarios.

~~~sh
node dist/cli.js build examples/workboard.solui .solui/workboard-brand --css examples/workboard.brand.css
~~~

## Inspect, repair, and verify

`inspect` accepts an output directory, optional element ID, and an optional route after the ID. It reports geometry in CSS pixels as `[x, y, width, height]` and includes source locations. `source` retrieves the declaration for a rendered ID.

~~~sh
node dist/cli.js inspect .solui/appointment bookingForm
node dist/cli.js source examples/appointment.solui intro
~~~

The guide command lists reference topics or returns a single topic as JSON for a model or editor. Use it to retrieve the relevant language rules without sending the entire reference.

~~~sh
node dist/cli.js guide actions
~~~

For a reproducible defect, copy the appointment example and add `maxWidth=100 clip=true` to `text intro`. Build the copy and verify it with the appointment scenarios. The verifier should report `horizontal-clipping` at `intro`. Save this change as `change.json`.

~~~json
{"id":"intro","property":"clip","expected":true,"value":false}
~~~

~~~sh
node dist/cli.js patch seeded.solui change.json fixed.solui
node dist/cli.js build fixed.solui .solui/fixed
node dist/cli.js verify .solui/fixed examples/appointment.scenarios.json
~~~

The scenario format supports clicks, filling fields, key presses, and assertions for visibility, text, value, validity, focus, and overlap between named elements. Geometry diagnostics describe measurable conditions. The verifier reports visual intent, manual accessibility, and unsupplied states as unverified.

Pass a suite object with views, scenarios and exceptions to choose browser engines, viewport dimensions, browser locale, color schemes and text enlargement. Each scenario can name a requirement. A checkpoint step runs checks while the specified element is visible. CSS and size assertions enforce a computed property or measured dimension that a repair needs to preserve. An echo assertion links rendered text to a form field. If one traceable action writes the wrong field, the diagnostic can supply a guarded edit. An intentional geometry exception names its rendered ID and diagnostic code and gives a reason. It can also restrict the exception to a page and maximum viewport width.

The inspector accepts an offset and limit for large render trees and can run a scenario before capturing its final state with the after option. Use --aria for a bounded browser accessibility snapshot. Mark a declaration private to suppress its content and descendant labels. This also withholds accessibility snapshots of a scope containing private content. Keep source files and verification scenarios private where they contain sensitive values.

The repair command takes a JSON object with a changes array and a verify suite. Each change supplies the same ID, property, expected and value fields as a single patch. The command compiles the candidate and runs the full supplied browser suite in a temporary build. It creates the requested output source file only if the suite passes.

Use preserve steps to compare selected computed styles, dimensions, visibility, text or form values with the original browser render. The verifier measures them at the same interaction step and viewport before and after the repair. A regression blocks saving even when the change fixes the original defect.

~~~sh
node dist/cli.js inspect .solui/appointment bookingForm --limit 8
node dist/cli.js repair seeded.solui repair.json fixed.solui
~~~

For an app split into modules, pass its entry file to repair-project. The command verifies the combined result and writes the edited project sources into a fresh directory, keeping each declaration in its original module.

~~~sh
node dist/cli.js repair-project app.solui repair.json .solui/repaired-sources
~~~

The development preview applies compatible text, CSS and action edits in place. It replaces static display subtrees and reconciles edits inside supported forms by matching stable control IDs. Existing form values, keyboard focus, collection contents and compatible state survive those edits. Changes to routing or unsupported regions display a reload prompt. Regular builds omit the development script.

~~~sh
node dist/cli.js dev examples/appointment.solui .solui/appointment
~~~

Use export after verification to create a directory for static hosting. Browser verification checks the files against their build manifest and serves a fixed copy of those bytes. Export checks the build fingerprints again and copies the browser assets and their notices to a fresh directory. The proof option requires a passing verifier report for the same build manifest. The exported directory contains neither source maps nor the development build manifest.

~~~sh
node dist/cli.js verify .solui/appointment examples/appointment.scenarios.json --report .solui/appointment-report.json
node dist/cli.js export .solui/appointment .solui/appointment-public --proof .solui/appointment-report.json
~~~

Use `--summary` when passing verification results into a model's context. The JSON groups matching scenario outcomes, diagnostics and accessibility findings across views. Each group's `views` array indexes the result's view list from zero. The summary retains source locations, repair suggestions and unverified checks. Add `--report` to save the full evidence and interaction traces for investigation or export.

## Measurements

`npm run test:browser` reproduces the measured repair and interaction checks. The seeded clipping defect was detected and mapped to `intro`. Changing one property cleared the defect. Two appointment scenarios passed at 390×844, 1280×800, and 844×390 in dark mode, for six successful scenario runs after repair. A separate seeded regression confirmed that the verifier catches a confirmation using the wrong field. The RTL host integration passed a third scenario covering an asynchronous error and retry at the same three configurations. These are fixture results in Chromium.

`node dist/cli.js metrics runs.json` summarizes measured model runs grouped by task, stack, model, tokenizer, protocol, and input mode. Each run record requires an `id` unique within its protocol, the grouping fields above, `mode` (`text` or `multimodal`), `verified`, `elapsedMs`, `repairIterations`, `defects`, `regressions`, and a `calls` array. Each call records total `input` tokens, `output` tokens, and optionally `cachedInput` as a subset. Use the provider totals for every call in the cycle, including prompts containing tool output and retries. Apply the same independent rubric across stacks and count failed attempts. Record versions, fixtures, and provider accounting conventions under the protocol identifier.

The browser tests use scripted actions. The separate paired evaluations record real text-only model runs against native HTML/CSS/JS and React + Material UI. [Benchmark protocol and results](../benchmark/README.md)

The release suite builds the booking app, branded Workboard, Arabic availability app and persistent directory. It runs each scenario at three layouts in Chromium, Firefox and WebKit. All 54 scenario runs passed in the recorded release check. The verifier lists the page, selector and reason for accessibility checks that still need human review.

The screen-reader workflow builds the same apps and sends keyboard input to Chromium in an isolated Ubuntu desktop with Orca. The baseline observed 9 of 11 expected phrases. After the live regions became persistent, Orca announced the directory error and still missed the successful Arabic lookup. The rerun also missed the Arabic date label while Chromium's translation prompt was open. The workflow now suppresses that prompt and records the browser accessibility snapshot for the Arabic date label and successful lookup. Pronunciation, reading order and other browser and assistive-technology combinations still need review. [Screen-reader workflow](../.github/workflows/accessibility.yml) · [Baseline findings](../benchmark/results/orca-46.1-release-baseline.json) · [Rerun findings](../benchmark/results/orca-46.1-release-feedback.json) · [Chromium translation prompt switch](https://chromium.googlesource.com/crossbench/%2B/b1cf20820e8646a7eea0bfd8c9b0aee160dca203)

After suppressing the prompt, Chromium exposed both Arabic strings correctly. Orca reported an exception while placing the caret during automatic page reading, and eight checks missed their expected utterance. The audit uses an isolated Orca profile with automatic page reading off for the focus and live-region checks. [Browser evidence and utterances](../benchmark/results/orca-46.1-release-translation-isolated.json) · [Orca page-load settings](https://gnome.pages.gitlab.gnome.org/orca/help/features_reading_documents_native_navigation.html)

The focused profile restored the Arabic date label and successful lookup announcements in Chromium. Orca sometimes spoke the loading message for a fast request and missed the result that followed. A pending service now waits 150 ms before displaying its loading message. A second browser run captured more missed announcements in Firefox, including the Date label and the Workboard save message after its dialog closed. [Focused Chromium findings](../benchmark/results/orca-46.1-release-focus-profile.json) · [Chromium matrix](../benchmark/results/orca-46.1-release-chromium-matrix.json) · [Firefox matrix](../benchmark/results/orca-46.1-release-firefox-matrix.json)

The loading-text delay still left missed announcements in both browsers. The runtime then deferred live text outside the Workboard modal until it closed. Firefox announced the save confirmation on the next run. Its log still showed focus leaving the form when a pending request disabled the active button. The release services now use the opt-in focusable disabled button mode. The SQLite deadline test verifies focus retention, recovery and rejection of repeat submissions through the button. [Chromium request timing](../benchmark/results/orca-46.1-release-chromium-service-timing.json) · [Firefox request timing](../benchmark/results/orca-46.1-release-firefox-service-timing.json) · [Chromium modal changes](../benchmark/results/orca-46.1-release-chromium-modal-dismissal.json) · [Firefox modal changes](../benchmark/results/orca-46.1-release-firefox-modal-dismissal.json)

The focus-preserving change passed all 54 release scenarios. Orca still missed four phrases per engine. The audit records the browser accessibility snapshot and relevant Orca event log lines for diagnosis. [Chromium submit focus findings](../benchmark/results/orca-46.1-release-chromium-submit-focus.json) · [Firefox submit focus findings](../benchmark/results/orca-46.1-release-firefox-submit-focus.json)

The trace shows that Orca received and processed live-region events for the expected text during missed status checks. The Chromium log recorded 6 of 11 expected phrases, and Firefox recorded 7 of 11. The missing Arabic date label in Firefox was present in the browser accessibility snapshot. [Chromium event trace](../benchmark/results/orca-46.1-release-chromium-event-trace.json) · [Firefox event trace](../benchmark/results/orca-46.1-release-firefox-event-trace.json)

Native HTML controls test both the implicit polite status role and an explicit polite setting. The Orca 46.1 matrix missed one or both native controls. NVDA 2026.3.3 logged both native announcements and 10 of 11 release checks on Chromium. The missing phrase was the Workboard save confirmation after modal dismissal. The Windows evidence comes from NVDA's speech log. The CI runner reported an unavailable audio device. Audible playback still needs verification. [Chromium and Orca](../benchmark/results/orca-46.1-chromium-release-reader-matrix.json) · [Firefox and Orca](../benchmark/results/orca-46.1-firefox-release-reader-matrix.json) · [Chromium and NVDA](../benchmark/results/nvda-2026.3.3-chromium-release-reader-matrix.json)

The Workboard save text now updates after the browser has rendered the restored live region. NVDA logged both native controls and all 11 release checks after that change. Orca 46.1 still missed several release messages. [NVDA after the modal change](../benchmark/results/nvda-2026.3.3-chromium-release-post-modal.json) · [Chromium and Orca](../benchmark/results/orca-46.1-chromium-release-post-modal.json) · [Firefox and Orca](../benchmark/results/orca-46.1-firefox-release-post-modal.json)

Two later NVDA runs reproduced both native controls and all 11 release announcements. The latest Orca audit recorded 8 of 11 release phrases in Chromium and 7 of 11 in Firefox with Orca 46.1. Orca 50.3 started on Ubuntu 26.04 and logged focus and navigation speech, but neither native status message was captured in its check window. [Latest NVDA run](../benchmark/results/nvda-2026.3.3-chromium-release-current.json) · [NVDA replication](../benchmark/results/nvda-2026.3.3-chromium-release-replication.json) · [Orca 50.3 audit](../benchmark/results/orca-50-firefox-release-current.json)

The guarded repair suite revises the wording in each release app, replays its existing scenarios, and compares protected properties and behavior with the original render. It passed 30 scenario runs and 30 preservation checkpoints across Chromium, Firefox and WebKit. Use npm run test:regression to repeat the check.

~~~sh
npm run test:release
~~~

## HTTP services and component integrations

A top-level service declares the state or collection that receives its result. Its status moves through loading, success, empty, or error. An action uses a request declaration to send explicitly named fields. A trusted host registers the provider with the exact list of accepted fields. The provider receives an abort signal and the runtime ignores results from superseded requests. A slot mounts a trusted component. Its renderer receives the mount element, the declared value, the enclosing row key when present, and an abort signal. The renderer can return a cleanup function.

Use `window.solui.define` in a trusted host module and reference the registered name from a `slot`. Bundle npm dependencies into a browser module before passing it to `--host`. For example, a React adapter can use `createRoot` and return `root.unmount()`. Vue 3 and Svelte 5 adapters use their respective mount and unmount APIs. A custom element adapter inserts the registered element into the slot. The integration suite tests mounting, state updates and teardown with a collection row. Framework-specific library requirements such as providers, portals and styles still need to be configured and verified for the chosen component. [Integration tests](../benchmark/integration.test.mjs)

Host components can read one detached record with window.solui.row(collection, key). The runtime indexes the current collection when first needed and discards that index when the collection changes. This avoids copying a full collection for each row component. Use window.solui.rows(collection) to copy the whole collection.

Provider and component registration return a cleanup function tied to that registration. Calling an earlier cleanup after re-registering the same function leaves the current registration active.

The directory search and Arabic availability services declare a request deadline. A timeout clears busy state and signals cancellation. A real delayed SQLite response verified that the UI can retry and that the older response cannot overwrite the newer result.

The loopback preview checks the request host and browser origin before calling a preview API handler. A direct local client can call the handler without browser headers. The exported site can use services supplied by its hosting environment. [Origin reference](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Origin) · [Fetch Metadata reference](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Sec-Fetch-Site)

The directory uses Node's SQLite module and persists contacts in .solui/directory.sqlite by default. It searches and adds contacts over HTTP, reports input and duplicate errors, and displays matching rows with a host-supplied avatar. Use SOLUI_DIRECTORY_DATABASE to point the local preview at another database file. Application deployments supply their own authorization for changing shared data.

The directory deployment reference serves the static export through an authenticated HTTPS gateway and runs its SQLite API in a separate loopback process. The deployment workload exercises the gateway, restart recovery and persistent storage. [Directory deployment reference](11_DIRECTORY_DEPLOYMENT.md)

~~~sh
npm run compile
node dist/cli.js build examples/directory.solui .solui/directory --host examples/directory.host.js
node dist/cli.js serve .solui/directory --api examples/directory.api.mjs
node dist/cli.js verify .solui/directory examples/directory.scenarios.json --api examples/directory.api.mjs
~~~

## Current coverage

The verification matrix records implementation evidence and open work for each checklist item. The architecture review log records decisions and trade-offs separately. [Verification matrix](08_VERIFICATION_MATRIX.md) · [Architecture review log](10_ARCHITECTURE_REVIEW.md)
