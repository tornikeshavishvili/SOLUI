# Architecture review log

The owner requested a walkthrough of architecture and related decisions after manifestation. This log records decisions as the work proceeds so the review can use the implementation and its evidence. The final decisions from that review should be recorded here or linked from this file.

## Agreed direction

The project compiles SOLUI to HTML, CSS and JavaScript for the initial web target. Material Design principles supply defaults with room for custom design. Text-only models must be able to inspect the rendered browser and make targeted, verifiable changes. Compiled sites can run independently of AI. Efficiency is measured across the full cycle at comparable quality. Decisions D-001–D-017 and the 25-item checklist record the scope and authorization. [Project decisions](06_PROJECT_STATE_AND_DECISIONS.md) · [Verification matrix](08_VERIFICATION_MATRIX.md)

## Implementation decisions for review

These choices were made during implementation under the delegated scope. They describe the current architecture and remain open for the owner's review.

| ID | Current decision and reason | Evidence and question for review |
|---|---|---|
| A-01 | Use TypeScript on Node for the compiler, CLI and verification tools. Emit static browser assets with a small native DOM runtime. This gives the generated app the same hosting requirements as a static site. | Source under src, local npm package and three-engine tests. Review the build/runtime boundary and whether separate compiler and verifier packages would help distribution. |
| A-02 | Use an explicitly versioned declarative syntax with stable IDs, typed component arguments and original file locations. Local modules combine into a shared declaration namespace. Keep browser code out of descriptions. | [Language reference](09_LANGUAGE.md). Review authoring ergonomics using model failures, and whether large projects need module-specific namespaces. |
| A-03 | Embed the runtime and compiled configuration in app.js. Keep host integrations in a separately approved module. Repeated records use keyed DOM elements so local updates can preserve identity. | Workboard scenarios and 1,000-row test. Review the current runtime size, repeated-view limits and whether larger collections need virtualization. |
| A-04 | Use Material tonal palettes, semantic native controls, responsive CSS and a packaged font and icon subset. Named styles and trusted CSS support customization. | Material stylesheet and browser tests. Review the default designs at representative sizes, accessible color combinations and branding flexibility. |
| A-05 | Use hash navigation and keep page DOM mounted to preserve form state. Apply text, CSS, action and static-region edits in place. Reconcile supported form changes by stable ID. On compatible edits, preserve existing state keys with the same declared type while initializing new keys. Changes to routing or unsupported regions request a reload. | Navigation and live-preview browser tests. Review persistence across more complex structural edits and deployment revisions. |
| A-06 | Model state as scalars and keyed collections. Validate updates before applying them. Use native data and form controls for client interactions. | Runtime, collection and service tests. Review stronger data schemas, reusable action contracts and how form values should be typed. |
| A-07 | Require trusted host providers and explicit request fields for external actions. Custom components receive a controlled mount lifecycle. | HTTP directory, SQLite persistence and extension tests. Review service contracts, authorization ownership, cancellation and integration with existing libraries. |
| A-08 | Keep application data storage outside the compiled UI runtime. SQLite is the directory application's persistence layer. | The directory can retrieve a contact after reopening its database. Review application-level backend choices independently of the language. |
| A-09 | Use Playwright to read browser geometry and state, and axe to run accessibility rules. Record scenario checkpoints, source positions and explicit geometry exceptions. | The verifier covers Chromium, Firefox and WebKit. Review what belongs in automatic checks, manual accessibility review and independent design review. |
| A-10 | Map rendered IDs to declarations. For supported form assertions and clipping defects, report source traces and guarded repair proposals. Guard single-file and cross-module repairs with expected source values and rerun the selected browser checks before saving. | Clipping, wrong-field and cross-module repair tests. Review dependency tracing through services and which visual baselines should be protected during a repair. |
| A-11 | Keep preview local, limit served files to declared outputs, and use browser content policies. Mark private content for text inspection redaction. | Asset boundary, source encoding and privacy tests. Review trust boundaries, deployment policies and the remaining production security review. |
| A-12 | Use paired, local model runs with the same browser acceptance criteria for SOLUI, native HTML/CSS/JS and React + MUI. Count unsuccessful runs. | [Benchmark protocol and results](../benchmark/README.md). Review representative tasks, model selection, what constitutes comparable quality and the thresholds for accepting a cost improvement. |
| A-13 | Package the CLI and TypeScript API for local installation. Include the language reference with the package. Export the static browser files after checking build fingerprints, with an optional report tied to the same build. Keep source maps in the development build. | Clean local package install and static export tests. Review package split, distribution policy, release versioning and supported environments. |

## Record new decisions

When a decision changes the language, runtime, defaults, trust boundary, verification criteria or distribution, record it here before treating it as settled. Include the decision ID, affected requirement IDs, implementation and rationale, relevant alternatives, evidence from code or tests, and open issues. Add the owner's disposition during the review. Use a separate decision file when the trade-offs need more detail.

Start the walkthrough with the language and the authoring evidence, then review the runtime and trust boundaries, then verification and benchmark evidence. Use the verification matrix to identify remaining release criteria.
