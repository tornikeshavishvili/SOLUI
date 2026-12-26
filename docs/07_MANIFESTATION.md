# SOLUI manifestation

This prototype exercises the workflow from description to real browser rendering, structured diagnosis, a guarded source edit, and re-verification. The two examples cover a two-page booking flow and an Arabic right-to-left availability interface connected to a simulated asynchronous service.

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
node dist/cli.js verify .solui/availability examples/availability.scenarios.json
~~~

## Inspect, repair, and verify

`inspect` accepts an output directory, optional element ID, and an optional route after the ID. It reports geometry in CSS pixels as `[x, y, width, height]` and includes source locations. `source` retrieves the declaration for a rendered ID.

~~~sh
node dist/cli.js inspect .solui/appointment bookingForm
node dist/cli.js source examples/appointment.solui intro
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

Pass a suite object with views, scenarios and exceptions to choose browser engines, viewport dimensions, color schemes and text enlargement. Each scenario can name a requirement. A checkpoint step runs checks while the specified element is visible. CSS and size assertions enforce a computed property or measured dimension that a repair needs to preserve. An intentional geometry exception names its rendered ID and diagnostic code and gives a reason. It can also restrict the exception to a page and maximum viewport width.

The inspector accepts an offset and limit for large render trees and can run a scenario before capturing its final state with the after option. Mark a declaration private to suppress its content and descendant labels in snapshots. Keep source files and verification scenarios private where they contain sensitive values.

The repair command takes a JSON object with a changes array and a verify suite. Each change supplies the same ID, property, expected and value fields as a single patch. The command compiles the candidate and runs the full supplied browser suite in a temporary build. It creates the requested output source file only if the suite passes.

~~~sh
node dist/cli.js inspect .solui/appointment bookingForm --limit 8
node dist/cli.js repair seeded.solui repair.json fixed.solui
~~~

The development preview watches the source and applies compatible text and CSS edits to the page in place. Form values, keyboard focus, collection contents, and browser state survive those edits. Structural or behavioral changes display a reload prompt. Use the regular build and serve commands for distribution checks, which omit the development script.

~~~sh
node dist/cli.js dev examples/appointment.solui .solui/appointment
~~~

## Measurements

`npm run test:browser` reproduces the measured repair and interaction checks. The seeded clipping defect was detected and mapped to `intro`. Changing one property cleared the defect. Two appointment scenarios passed at 390×844, 1280×800, and 844×390 in dark mode, for six successful scenario runs after repair. A separate seeded regression confirmed that the verifier catches a confirmation using the wrong field. The RTL host integration passed a third scenario covering an asynchronous error and retry at the same three configurations. These are fixture results in Chromium.

`node dist/cli.js metrics runs.json` summarizes measured model runs grouped by task, stack, model, tokenizer, protocol, and input mode. Each run record requires a unique `id`, the grouping fields above, `mode` (`text` or `multimodal`), `verified`, `elapsedMs`, `repairIterations`, `defects`, `regressions`, and a `calls` array. Each call records total `input` tokens, `output` tokens, and optionally `cachedInput` as a subset. Use the provider totals for every call in the cycle, including prompts containing tool output and retries. Apply the same independent rubric across stacks and count failed attempts. Record versions, fixtures, and provider accounting conventions under the protocol identifier.

The browser tests use scripted actions. Token and time advantages against React + Material UI + Playwright or an AI-first baseline remain to be measured with version-pinned, equivalent tasks and repeated model runs.

## HTTP services and component integrations

A top-level service declares the state or collection that receives its result. Its status moves through loading, success, empty, or error. An action uses a request declaration to send explicitly named fields. A trusted host registers the provider with the exact list of accepted fields. The provider receives an abort signal and the runtime ignores results from superseded requests. A slot mounts a trusted component. Its renderer receives the mount element, the declared value, the enclosing row key when present, and an abort signal. The renderer can return a cleanup function.

The directory uses Node's SQLite module and persists contacts in .solui/directory.sqlite by default. It searches and adds contacts over HTTP, reports input and duplicate errors, and displays matching rows with a host-supplied avatar. Use SOLUI_DIRECTORY_DATABASE to point the local preview at another database file. Application deployments supply their own authorization for changing shared data.

~~~sh
npm run compile
node dist/cli.js build examples/directory.solui .solui/directory --host examples/directory.host.js
node dist/cli.js serve .solui/directory --api examples/directory.api.mjs
node dist/cli.js verify .solui/directory examples/directory.scenarios.json --api examples/directory.api.mjs
~~~

## Coverage and limits

| Checklist items | Evidence and remaining scope |
| --- | --- |
| 1–4 | Versioned, declarative syntax compiles to the agreed browser targets. The runtime executes browser events. Language compactness and model usability still need benchmarking. |
| 5–7 | Material-inspired defaults, theme controls, inline layout properties, and a trusted CSS hook. Full component coverage and independent design review are pending. |
| 8–11 | Forms, navigation, state, reusable component instances, responsive layout, and localized direction are exercised. Structured collections, component parameters, broader data handling, and wider browser and accessibility coverage are future work. |
| 12–17 | Rendered IDs, property patches, geometry diagnostics, axe checks, and authored scenarios cover the tested paths. A patch avoids reauthoring the page. Compilation currently rebuilds the output, and a new deployment does not migrate live browser state. Arbitrary intent and exhaustive regressions remain unverified. |
| 18–20 | The tool workflow uses textual output. Its browser-backed test is scripted. Model-agnostic CLI and AI-independent browser execution are implemented. Multi-model workflow success remains unmeasured. |
| 21–24 | Static web outputs and trusted CSS/JS integration are exercised. This slice limits source nesting and rendered expansion. Performance at scale, production security, migration policy, and cross-browser support remain to be validated. |
| 25 | The metrics command accounts for failed runs and repeated context. No comparative model trial or full-cycle advantage has been demonstrated. |
