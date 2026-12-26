# SOLUI verification matrix

The 25 rows follow the [project checklist](02_REQUIREMENTS_CHECKLIST.md). The owner column maps the 25-item implementation request, which lists compilation separately. The [detailed specification](01_PRODUCT_REQUIREMENTS.md) governs scope. Each row stays open until the tests and measurements cover its acceptance criteria. Commit IDs mark the first available evidence.

| # | Owner | Acceptance criterion | Evidence so far | Remaining verification |
|---|---|---|---|---|
| 1 | 1 | AI can author, inspect and revise a UI from a concise language description. | Parser, ID-based source lookup, compiler tests at c8f60e9 | End-to-end model trials |
| 2 | 2 | A browser environment executes state, events and actions. | Three-engine form, table and keyed row tests at c8f60e9. HTTP request and runtime integration covered in test/browser.test.mjs. | Release checks |
| 3 | 5 | Fewer total tokens at comparable quality. | Failed-run accounting in test/compiler.test.mjs | Measured baselines |
| 4 | 4 | Unambiguous human-editable grammar and diagnostics. | Positional strings, version rejection and duplicate property tests | Grammar reference and invalid-source suite |
| 5 | 6 | Material defaults and accessible color roles. | Tonal light and dark schemes at 30f2da3 | Color, focus, spacing and responsive checks |
| 6 | 7 | Minimal styling yields consistent hierarchy and usable interaction states. | Workboard layout, three-engine dialog checks at 30f2da3 | Design review and regressions |
| 7 | 8 | Custom designs, assets, components and behaviors work end to end. | Named styles and local media tests at 30f2da3. The directory mounts a host component and removes it when its row disappears. | Branded app and failure handling checks |
| 8 | 9 | Complete apps with data, validation, states, recovery and navigation. | Workboard scenarios at c8f60e9. The directory searches a file-backed dataset over HTTP, rejects invalid input and recovers on retry. | Persistent writes and service concurrency evidence |
| 9 | 10 | Responsive layouts under resize, rotation and content variation. | Appointment scenarios at 390×844, 1280×800 and 844×390 | Breakpoints, text enlargement and long translations |
| 10 | 11 | Accessible labels, semantics, contrast, reading and focus order. | Axe, keyboard navigation and Escape dismissal in browser tests | Cross-engine and manual-review evidence |
| 11 | 12 | Reusable, parameterized components and behaviors. | Typed heading instances and reuse across pages at c8f60e9 | Nested instances and shared edits |
| 12 | 13 | Local source edits avoid unnecessary regeneration and preserve live state. | Conditional artifact writes at 30f2da3 | Incremental updates in a live browser |
| 13 | 14 | Task-scoped text reflects real geometry, relationships, properties and states. | Browser inspector, source maps and clipping test | Dynamic states, pagination and privacy |
| 14 | 15 | Automatic visual, functional, design and accessibility defect detection. | Seeded clipping and wrong-field regression tests | Expanded defect and negative-control suite |
| 15 | 16 | Precise, classified diagnostics show location, state and verification gaps. | CLI source locations and unverified fields | Intentional exceptions, uncertain results and compactness |
| 16 | 17 | Local repair and re-verification resolve the cause. | One-property repair and six post-fix scenario runs | Automatic guarded regression workflow |
| 17 | 18 | Working design, behavior and requirements survive changes. | Form values survive navigation and row focus survives updates | Before/after visual and functional comparisons |
| 18 | 19 | Text-only models complete the full workflow. | Text CLI and DOM inspection | Real model runs |
| 19 | 20 | The workflow operates with different models and providers. | Model-neutral CLI | Multiple independent model families |
| 20 | 21 | Compiled apps run independently of AI. | Browser workflows use local assets | Network-isolated distribution tests |
| 21 | 22 | Fast, stable execution, controlled untrusted input and privacy. | Invalid host data, source escaping, asset boundary and output tests | Load, stability, confidentiality and error cases |
| 22 | 22, 23 | Large interfaces, extensions, version control and upgrade compatibility. | Keyed rows, version checks, legacy examples | Scale and extension compatibility tests |
| 23 | 23 | Existing components and services integrate through documented interfaces. | A trusted browser module provides the search service and mounts avatar components. The directory browser test exercises the real HTTP handler and data. | Integration with an external library |
| 24 | 3 | SOLUI emits standard browser HTML, CSS and JavaScript. | Workboard exercised in Chromium, Firefox and WebKit at 30f2da3 | Clean build and deployment verification |
| 25 | 5, 24, 25 | Measure and improve the full cycle while preserving quality. | Token aggregation includes failures | Repeated, quality-gated comparative runs and performance review |
