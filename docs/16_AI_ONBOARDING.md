# AI onboarding

Complete this checklist before editing SOLUI or a SOLUI app in a fresh task. The goal is to find the authoritative source, understand the behavior the user expects, and choose a way to verify it.

## Working in the SOLUI repository

1. Read [README](../README.md), the [detailed specification](01_PRODUCT_REQUIREMENTS.md), [owner checklist](02_REQUIREMENTS_CHECKLIST.md), [decisions and backlog](06_PROJECT_STATE_AND_DECISIONS.md), and [verification matrix](08_VERIFICATION_MATRIX.md). Identify the affected requirement, approved scope, and open evidence.
2. Read the architecture map below and the relevant sections of the [language reference](09_LANGUAGE.md). Follow the call path for the task from CLI or library entry to the browser result. Read the tests that cover that path.
3. Review the affected behavior in an existing example. Run the smallest baseline that exercises it, and choose the build, scenario, and preservation checks needed for the intended change.
4. Record a short preflight for the task with the entry file, affected declarations or modules, service boundary if applicable, and expected verification result. Start edits after this step.

| Area | Where to start |
| --- | --- |
| Syntax, modules, and source identity | `src/language.ts`, `src/project.ts`, `src/compiler.ts`, and [language reference](09_LANGUAGE.md) |
| Material defaults, styling, and assets | `src/theme.ts`, `styles/material.css`, `src/assets.ts`, and the style and localization section of the language reference |
| Build and distribution | `src/cli.ts`, `src/index.ts`, `src/build.ts`, `src/export.ts`, and [prototype guide](07_MANIFESTATION.md) |
| Runtime, state, events, routing, and collections | `src/runtime.ts`, `src/collections.ts`, `src/temporal-input.ts`, and the shipped apps in `examples/` |
| Components, providers, preview, and REST | `src/extensions.ts`, `src/serve.ts`, `src/live.ts`, `src/proxy.ts`, and [starter and proxy guide](15_STARTER_AND_REST_PROXY.md) |
| Prediction, actual browser inspection, and targeted repair | `src/spatial.ts`, `src/verify.ts`, `src/repair.ts`, `src/guarded-repair.ts`, and [layout and repair workflow](13_AI_NATIVE_LAYOUT.md) |
| Architecture decisions and measurement | [Original register](10_ARCHITECTURE_REVIEW.md), [AI-native register](13_AI_NATIVE_LAYOUT.md), [context study](14_CONTEXT_USAGE.md), and [benchmark protocol](../benchmark/README.md) |
| Production and release acceptance | [Directory deployment](11_DIRECTORY_DEPLOYMENT.md), [release instructions](12_RELEASE_REVIEW.md), and the verification matrix |

The compiler validates declarations and emits HTML, CSS, and JavaScript. The browser runtime owns interaction and local state. Trusted browser modules connect existing JavaScript components and service providers. A server process owns private credentials and external effects. The planner estimates layout, and browser inspection and scenarios provide the actual result. Keep stable rendered IDs and verify the existing behaviors that the requested edit must preserve.

## Working in a generated app

Start with the app's `AGENTS.md`, `ONBOARDING.md`, README and package scripts. The generated onboarding file comes from the installed `solui guide onboarding` topic. Locate the app entry, included modules, styles and assets, integration modules, data or fixtures, and scenario files. Read each file involved in the requested change and identify the browser/server boundary. Start editing after identifying how the change will be verified.

For the catalog starter, `app.solui` is the entry, `host.js` registers the browser provider, and the proxy configuration declares the REST operation. The environment names document the credential contract. Keep credential values in the private server environment. The local development and verification scripts use fixtures. Connected preview uses the configured upstream. [Starter and REST proxy](15_STARTER_AND_REST_PROXY.md)

Use the scoped guide and inspection commands during development. Full release evidence and benchmark archives are available for tasks that need them.

In one fresh Codex pilot, the agent read the starter and CLI onboarding topics, ran the baseline, changed the heading, and added a browser assertion. All three configured browser engines passed before and after the edit. The fresh-package regression checks that the generated guide matches the CLI topic. [Onboarding pilot](../benchmark/results/ai-onboarding-codex.json)
