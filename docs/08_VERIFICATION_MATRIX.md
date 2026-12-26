# SOLUI verification matrix

The 25 rows follow the [project checklist](02_REQUIREMENTS_CHECKLIST.md). The owner column maps the 25-item implementation request, which lists compilation separately. The [detailed specification](01_PRODUCT_REQUIREMENTS.md) governs scope. Each row stays open until the tests and measurements cover its acceptance criteria. Commit IDs mark the first available evidence.

| # | Owner | Acceptance criterion | Evidence so far | Remaining verification |
|---|---|---|---|---|
| 1 | 1 | AI can author, inspect and revise a UI from a concise language description. | Parser, ID-based source lookup, compiler tests at c8f60e9 | End-to-end model trials |
| 2 | 2 | A browser environment executes state, events and actions. | Three-engine form, table and keyed row tests at c8f60e9. HTTP request and runtime integration covered in test/browser.test.mjs. | Release checks |
| 3 | 5 | Fewer total tokens at comparable quality. | Failed-run accounting in test/compiler.test.mjs | Measured baselines |
| 4 | 4 | Unambiguous human-editable grammar and diagnostics. | Positional strings, version rejection and duplicate property tests. State and DOM IDs can share names without ambiguity. | Grammar reference and broader invalid-source suite |
| 5 | 6 | Material defaults and accessible color roles. | Tonal light and dark schemes at 30f2da3 | Color, focus, spacing and responsive checks |
| 6 | 7 | Minimal styling yields consistent hierarchy and usable interaction states. | Workboard layout, three-engine dialog checks at 30f2da3 | Design review and regressions |
| 7 | 8 | Custom designs, assets, components and behaviors work end to end. | Named styles and local media tests at 30f2da3. The directory mounts a host component and removes it when its row disappears. | Branded app and failure handling checks |
| 8 | 9 | Complete apps with data, validation, states, recovery and navigation. | Workboard scenarios at c8f60e9. The directory searches a file-backed dataset over HTTP, rejects invalid input and recovers on retry. | Persistent writes and service concurrency evidence |
| 9 | 10 | Responsive layouts under resize, rotation and content variation. | Appointment scenarios at 390×844, 1280×800 and 844×390. Firefox and WebKit passed at 200% base font size. | Long translations and more component combinations |
| 10 | 11 | Accessible labels, semantics, contrast, reading and focus order. | Axe, keyboard navigation and Escape dismissal. The appointment form passes with enlarged text in Firefox and WebKit. | Manual review with assistive technology |
| 11 | 12 | Reusable, parameterized components and behaviors. | Typed heading instances and reuse across pages at c8f60e9 | Nested instances and shared edits |
| 12 | 13 | Local source edits avoid unnecessary regeneration and preserve live state. | Conditional artifact writes at 30f2da3. Live text and CSS edits preserve the input element, its value and focus in test/browser.test.mjs. | Compatible structural and behavioral updates |
| 13 | 14 | Task-scoped text reflects real geometry, relationships, properties and states. | Browser inspector, source maps and clipping test. Scoped snapshots support pagination, scenario playback and content redaction. | Independent checks against rendered accessibility and geometry across engines |
| 14 | 15 | Automatic visual, functional, design and accessibility defect detection. | Seeded clipping, wrong-field regression, axe, and an unvisited-page fixture. Scenarios can audit a checkpoint during an interaction. | Expanded defect and negative-control suite |
| 15 | 16 | Precise, classified diagnostics show location, state and verification gaps. | Findings include source, page and an optional requirement ID. Scoped exceptions retain the measured defect with its reason. Axe incomplete rules and unverified areas appear in the report. | Model evidence for compactness |
| 16 | 17 | Local repair and re-verification resolve the cause. | Guarded repair compiles and tests the candidate before saving. The browser test checks a wrong edit, a failing oracle, and successful repair. | Structural and multi-file repairs |
| 17 | 18 | Working design, behavior and requirements survive changes. | Row focus survives updates, form values survive navigation and live edits, and guarded repair repeats the supplied checks. | Broader visual and functional baselines |
| 18 | 19 | Text-only models complete the full workflow. | Text CLI and DOM inspection | Real model runs |
| 19 | 20 | The workflow operates with different models and providers. | Model-neutral CLI | Multiple independent model families |
| 20 | 21 | Compiled apps run independently of AI. | The packaged appointment test completes with off-origin traffic blocked and confirms all requests stay on the preview origin. | Verified for the documented workflows |
| 21 | 22 | Fast, stable execution, controlled untrusted input and privacy. | Invalid host data, source escaping, asset boundary and output tests. One 1,000-row fixture retained node identity on update. | Performance distributions, stability and confidentiality review |
| 22 | 22, 23 | Large interfaces, extensions, version control and upgrade compatibility. | A 1,000-row catalogue is built, updated, and re-sorted in Chromium. Earlier language examples pass. | Broader workloads and upgrade compatibility |
| 23 | 23 | Existing components and services integrate through documented interfaces. | A trusted browser module provides the search service and mounts avatar components. The directory browser test exercises the real HTTP handler and data. | Integration with an external library |
| 24 | 3 | SOLUI emits standard browser HTML, CSS and JavaScript. | Workboard exercised in Chromium, Firefox and WebKit at 30f2da3. The static output serves without the development script. | Verification on a production hosting target |
| 25 | 5, 24, 25 | Measure and improve the full cycle while preserving quality. | Token aggregation includes failures | Repeated, quality-gated comparative runs and performance review |
