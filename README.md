# SOLUI

**BLACK-SON — AI-first UI Language & Runtime**  
Project owner: Tornike Shavishvili  
Handoff snapshot: 2026-12-26  
Status: web implementation under verification. SOLUI compiles to HTML, CSS, and JavaScript and can inspect, diagnose, and repair the rendered result.

## What we are building

SOLUI is a language for describing user interfaces, together with its own execution environment. It is designed primarily for AI rather than adapted from a language originally optimized for human developers.

Our goal is to let AI produce, inspect, verify, debug and safely modify complete modern interactive UIs with minimal total token consumption. A text-only model should be able to reason about objectively measurable properties of the real rendered interface without being required to interpret screenshots. High-quality Material Design principles should apply by default, while custom designs remain possible.

The research hypothesis is that integrating language, design defaults, inspection, and verification can lower full-cycle cost while preserving quality. The benchmark records early paired trials and their results. [Benchmark protocol and results](benchmark/README.md)

## Run SOLUI

Use Node.js 24 or newer.

With the SOLUI CLI installed, start a project with:

~~~sh
solui init my-app
cd my-app
npm run dev
~~~

The starter opens a local catalog app with a working search and retry flow. Edit the named operation in `proxy.json`, set the credential in the server environment, and run `npm run dev:connected` to use a real API. [Starter and REST proxy](docs/15_STARTER_AND_REST_PROXY.md)

For development in this repository:

~~~sh
npm ci
npx playwright install chromium firefox webkit
npm run build
node dist/cli.js serve .solui/appointment
~~~

Open the URL printed by the preview server. In another terminal, inspect the rendered form or run the browser checks.

~~~sh
node dist/cli.js inspect .solui/appointment bookingForm
node dist/cli.js plan examples/appointment.solui
node dist/cli.js verify .solui/appointment examples/appointment.scenarios.json
npm test
npm run test:browser
npm run test:release
npm run test:regression
~~~

[Prototype guide](docs/07_MANIFESTATION.md) covers building, inspecting and repairing apps. The [AI-native language and layout review](docs/13_AI_NATIVE_LAYOUT.md) covers compact syntax, browser-free layout comparison and benchmark evidence.

Run `npm run test:verify` for the local release suite and `npm run test:accessibility` for the platform's screen-reader audit. [Local prerequisites and reports](docs/12_RELEASE_REVIEW.md#local-verification)

Run `npm run test:layout` while iterating on planning, declarative styles and layout repairs. It runs the spatial unit tests and focused browser workflows. Use the release suite before a milestone.

## Read in this order

| File | Purpose |
|---|---|
| [AGENTS.md](AGENTS.md) | Instructions for agents working in this folder; current work boundary. |
| [01_PRODUCT_REQUIREMENTS.md](docs/01_PRODUCT_REQUIREMENTS.md) | Full specification: 99 unique goal, requirement and measurement IDs. |
| [02_REQUIREMENTS_CHECKLIST.md](docs/02_REQUIREMENTS_CHECKLIST.md) | The owner's agreed 25 high-level requirements and mapping to the detailed specification. |
| [03_COMPETITIVE_RESEARCH.md](docs/03_COMPETITIVE_RESEARCH.md) | Original research translated and consolidated; competitors, prior work, reported results, limitations, potential differentiation and primary sources. |
| [04_COMPETITIVE_MATRIX.md](docs/04_COMPETITIVE_MATRIX.md) | All 25 requirements evaluated against six direct competitors, including justifications and evidence links. |
| [05_EVALUATION_PLAN.md](docs/05_EVALUATION_PLAN.md) | Proposed research and benchmarking plan; not a completed benchmark. |
| [06_PROJECT_STATE_AND_DECISIONS.md](docs/06_PROJECT_STATE_AND_DECISIONS.md) | Decisions made, project history, assumptions, unresolved questions and next steps. |
| [07_MANIFESTATION.md](docs/07_MANIFESTATION.md) | Prototype architecture, verification results, usage, and remaining requirements. |
| [08_VERIFICATION_MATRIX.md](docs/08_VERIFICATION_MATRIX.md) | Evidence and open acceptance criteria for all 25 requirements. |
| [09_LANGUAGE.md](docs/09_LANGUAGE.md) | Language grammar, declarations, runtime semantics and editing. |
| [10_ARCHITECTURE_REVIEW.md](docs/10_ARCHITECTURE_REVIEW.md) | Decisions and trade-offs for the post-manifestation architecture review. |
| [11_DIRECTORY_DEPLOYMENT.md](docs/11_DIRECTORY_DEPLOYMENT.md) | Authenticated HTTPS deployment, measured load and recovery evidence. |
| [12_RELEASE_REVIEW.md](docs/12_RELEASE_REVIEW.md) | Design and screen-reader review steps and production inputs. |

The first six documents preserve the original English handoff and decision log. The prototype guide records implementation evidence separately.
