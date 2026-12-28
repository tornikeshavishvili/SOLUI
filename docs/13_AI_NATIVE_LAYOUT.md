# AI-native syntax and pre-render layout

The owner authorized optimizing the complete AI development cycle and removed human source readability from the acceptance criteria. The visual objective is at least SVG-level reasoning on matched static problems, with independent responsive evaluation. This amendment affects owner items 1, 4, 5, 14–19 and 24–25, and detailed IDs LANG-02–05, LANG-08–12, AI-01–09, VAL-02–07 and MET-01–12. The [verification matrix](08_VERIFICATION_MATRIX.md) continues to govern release acceptance.

## Implementation decisions

| ID | Decision | Evidence and trade-off |
| --- | --- | --- |
| A-111 | Keep one forward path from source locations and semantic AST to browser artifacts. Accept newline-terminated leaves and a positional primary value for common declarations. | Existing v1 files still build. The compact forms use the same validators and edit offsets. Two GGUF tokenizers counted 13–21% fewer source tokens across the four release apps. The JSON tuple experiment increased model token counts on every app. |
| A-112 | Use the compiler's expanded IDs and resolved declarations for a browser-free layout projection. | SOLUI supplies the layout relationships before rendering. Explicitly sized and positioned boxes have a narrow reliable geometry subset. Text, custom CSS, native controls and extensions create uncertainty that travels with the result. |
| A-113 | Express spatial constraints with inline or named styles, logical offsets, position, integer layering and grid columns. | Browser CSS implements the same constraints and the spatial planner consumes the relevant breakpoint values. The inline form keeps geometry next to element IDs and allows changing a property directly by ID. Responsive form and content layouts continue to use flow. |
| A-114 | Compare proposed edits using the same views and element IDs, then guard the change with real browser scenarios. | Style and breakpoint source addresses support expected-value edits. Release proof requires browser verification. |
| A-115 | Count tokens on real model tokenizers and retain results across all seeded attempts. | The local model runner records authored prompts, raw answers, exact usage and failures. The paired Preferences task compares both SOLUI guides with native HTML/CSS/JS and React plus MUI. |
| A-116 | Default actionless buttons inside a form to native submission. | The compact guide produced valid-looking forms that omitted the submit flag. Context supplies the native behavior and removes an instruction from the source. Explicit action buttons and submit flags keep their semantics. The focused paired trial verified both syntax forms in both models. |
| A-117 | Use the bundled Roboto font advances for Latin text estimates and report font uncertainty. | A calibration trial improved larger geometry errors in some apps while degrading Arabic and enlarged-text cases. Limiting measured word wrapping to Latin and including heading letter spacing preserved the earlier tail accuracy on those cases. Runtime dependencies stay unchanged. |
| A-118 | Permit writing compact SOLUI as direct text and use structured patches after the first build. | The direct form removed the JSON string layer from generation. Both local models completed the full Preferences task with lower total and peak input token counts in the three-seed pilot. |
| A-119 | Share row validation, sorting and filtering between the runtime and the browser-free planner. | A supplied collection snapshot and state changes pass through the same row contract. Browser tests exercise replacement, numeric sorting, filtering and the empty state on all three engines. |
| A-120 | Resolve modeled flex sizes with browser flex constraints, place absolute boxes in their nearest positioned ancestor, and apply padding in cascade order. | Independent browser tests vary direction, basis, min/max, margins, and wrapping. Form spacing and compact navigation follow the default stylesheet. Text shaping and arbitrary CSS remain estimated. [CSS Flexbox](https://www.w3.org/TR/css-flexbox-1/) · [CSS Positioned Layout](https://www.w3.org/TR/css-position-3/) · [CSS Cascade](https://www.w3.org/TR/css-cascade/) |
| A-121 | Canonicalize positional metadata while preserving the relative order of other properties. Offer a deterministic syntax repair for redundant assignments. | Compiler tests compare emitted HTML, CSS and JavaScript. The repair identifies equivalent scalar assignments in different spellings. Conflicts and assignments spanning an intervening source comment require a targeted edit. |
| A-122 | Return guarded, typed token edits for compiler errors with a known set of replacements. | Page, action, state and form-field references have exact source ranges, including across modules. A form action shared by several forms offers fields named by every attached form. The caller selects the replacement. Compilation and browser scenarios verify the intended behavior after the edit. This supports LANG-08, AI-02, AI-07, AI-09 and VAL-08. |
| A-123 | Let a public rendered element define the origin of a browser-free report. | Coordinates use the element's top-left corner across viewport sizes, outside the returned pagination window when needed. Findings still use the viewport and layout containers. A hidden, private or removed origin leaves the geometry unavailable. This supports AI-05, AI-06, VAL-02 and VAL-03. |
| A-124 | Use the same change set for prospective layout comparison and guarded project repair. | Both workflows apply exact source edits across modules from an in-memory project snapshot. The plan reports changed files and geometry. Guarded repair verifies rendered behavior and preservation checks before writing a new project. This supports LANG-08, AI-02, AI-03 and VAL-09. |
| A-125 | Expose the shared main and app-bar width cap as `app maxWidth`. | The compiler emits the constraint and the planner evaluates it from the same value. The app address lets a targeted edit preview the global effect. |
| A-126 | Place Material defaults in their own cascade layer. | Authored styles can override high-specificity default selectors. Named breakpoint rules and direct properties use the same precedence in the browser and planner. [CSS Cascade Layers](https://www.w3.org/TR/css-cascade-5/#layer-ordering) |

SVG's explicit shapes and coordinates provide a static comparator. CSS flex and grid offer viewport-dependent flow and sizing that generally require more input than fixed rectangles. The layout projection shares the compiler's semantics and models common constraints without implementing the full CSS cascade, text shaping or native widget layout. VGBench motivated objective geometry questions, and structured decoding separates response-schema compliance from answer accuracy. The token results support a small positional syntax over the tested JSON tuple form. Numeric aliases and opaque compression would add a dictionary or encoder to the workflow and are still unverified as improvements. [SVG coordinates](https://www.w3.org/TR/SVG2/coords.html) · [CSS Flexbox](https://www.w3.org/TR/css-flexbox-1/) · [CSS Grid](https://www.w3.org/TR/css-grid-2/) · [VGBench](https://arxiv.org/abs/2407.10972) · [XGrammar](https://arxiv.org/abs/2411.15100)

Yoga supports flex layout; Taffy also supports grid and block layout. Either still needs a mapping from SOLUI semantics and a measurement function for content. A compact constraint projection avoids adding a second layout dependency for explicitly positioned rectangles, but the full-app results justify evaluating a layout solver for intrinsically sized content. TOON's tabular encoding motivated keeping the same columns across many spatial rows. The accompanying runner counts actual tokens for both JSON and rows. [Yoga](https://www.yogalayout.dev/docs/about-yoga) · [Taffy](https://docs.rs/taffy/latest/taffy/index.html) · [TOON evaluation](https://ieeexplore.ieee.org/abstract/document/11578959)

## Workflow

~~~sh
node dist/cli.js compact examples/appointment.solui .solui/appointment.compact.solui
node dist/cli.js plan examples/appointment.solui --rows
node dist/cli.js plan examples/workboard.solui plan-options.json
node dist/cli.js plan examples/appointment.solui plan-options.json --against .solui/candidate.solui
node dist/cli.js plan examples/appointment.solui plan-options.json --changes changes.json
node dist/cli.js source examples/workboard.solui style/statusLine
~~~

For a project with modules, convert each file to its corresponding path in a new project directory. Include paths are retained. The planning command compiles modules and expands component instances, selecting the first route by default. The optional JSON accepts `page`, `id`, `offset`, `limit`, and `views` entries with width, height, color scheme and text scale. `state` replaces initial scalar values while retaining runtime types. `text` supplies hypothetical display copy keyed by public ID. Set `customCss` or `host` when the eventual build supplies either attachment so uncertainty is carried through the report.

An element row gives ID, kind, rendered parent, initial viewport CSS-pixel x/y/width/height, layout mode, caveats and selected appearance properties. Use IDs with `source`, `patch` and `repair`. Comparisons should use the same page, scope, and views. A finding describes estimated clipping, overflow or intersection with another box. A planned intersection may be intentional. A modeled result gives geometry within the projection's stated constraints. Check rendered coordinates even for modeled results. Larger collections are sampled. Modal state, custom CSS, native controls and font metrics require browser inspection. The report omits private element rows and labels.

Set `origin` to a public element ID in the view options to express rectangles from its top-left corner. For example, `{"id":"results","origin":"results"}` reports the results subtree in local coordinates at each viewport. Width and height stay in CSS pixels. Compare reports with the same origin ID. When the origin is unavailable in a view, the report omits box rows and keeps the availability status.

Use `--rows` for a line-based report with the same boxes, findings and scope limits. Its caveat indices are one-based into each view's comma-separated caveat list. Use JSON when another tool needs stable fields, and use the row form when feeding repeated boxes to a text model.

Request `relations` with an array of `{"from":"amber","to":"teal"}` pairs to compute offsets, gaps, and intersection without passing a full layout to the model. The signed `gapX` is the target's left edge minus the source's right edge, and `gapY` uses the corresponding bottom and top edges. Relations reflect the initial viewport and are evaluated independently of box pagination. A pair with hidden or private geometry is unavailable. Comparisons include relations before and after the edit.

Use `--after <options.json>` to compare alternate state or text at the same view sizes. Options from that file replace matching fields in the candidate's options. Combine it with `--against` or `--changes` to change the source and the candidate inputs together.

Use `--changes <changes.json>` to apply an exact batch for planning. The planner checks the expected values or declaration text, compiles the candidate in memory and compares the two projections. A removed scoped element appears as a deletion. The same batch can be given to `repair-project` with a browser verification suite.

Add `collections` to either options file to project replacement rows along with scalar state. A snapshot such as `{"collections":{"contacts":[{"key":"new","fields":{"name":"Design 2","team":"Design"}}]}}` uses the same shape as `window.solui.replace`. Supply each collection's full set of visible fields, including sort fields. A paginated comparison uses `"unobserved"` when an element lies outside the compared window. A missing value in a complete comparison is `null`.

## Acceptance gates

1. Preserve compiled behavior for legacy source and compact equivalents. Exercise compilation, packaging, supported browsers, integrations, accessibility, repair, performance and regression protection.
2. Compare the complete task from first prompt through verified revision against existing SOLUI, capable native implementations and React/MUI on matched seeds. Report success rate, tokens per success including failed attempts, peak context, documentation, diagnostics, retries, time and protected behavior. Accept an optimization only when the evidence shows lower costs and comparable quality across the supported tasks.
3. Use at least 30 matched static problems with the selected OpenAI model across composition, visual hierarchy, appearance and prospective edits. Compare its observed answers and the paired confidence interval against genuine SVG on the same tasks. Include a responsive set with viewport, orientation, text and data variations. Track missed answers, failed generation and repairs.
4. Check ordering, alignment, containment, likely overlap and the visual effects of edits in estimated layouts. Treat small differences in dimensions or position in the context of the surrounding layout. Pixel deltas are diagnostic evidence. Use the browser and developer checks to verify actual placement, text, color, clipping and other visible behavior. Measure first-render defects and verification cycles on model-generated apps.
5. Recheck all 25 owner requirements and retain open accessibility, design, deployment and comparative evaluation evidence in the verification matrix.

The current model comparison uses GPT‑6.2 Sol in Codex under the existing ChatGPT plan. Keep the model and settings fixed within each comparison. Run each stack in a continuing session, measure setup separately, and report both estimated project tokens and exact work-turn usage. Count the language guidance, task, repair and revision in the project estimate. The quantized local-model cohorts remain historical evidence. [Benchmark protocol](../benchmark/README.md#continuing-codex-sessions)

The benchmark uses coordinate, size, appearance, spacing and prospective intersection questions with known answers. Across four complete applications, 443 of 924 projected boxes now match the browser within 2 CSS pixels, up from 87. All 720 boxes in the explicitly modeled subset match within tolerance, with 240 per engine. The full-app projections still carry caveats. A trial font-width coefficient derived from one Arabic fixture was discarded. Broader visual reasoning and generation remain open. [Browser measurements](../benchmark/results/spatial-browser-general-layout.json)

The nested suite adds 360 modeled boxes within tolerance and checks the equivalent SVG geometry in 72 views. The local-coordinate rows improved observed accuracy over SVG for both models on this suite. Qwen cleared the paired statistical gate and Gemma's lower bound fell short. Both models used more tokens for the rows than for SVG. Direct SOLUI and the earlier plain layouts leave the broader SVG reasoning gate open. [Nested browser evidence](../benchmark/results/spatial-browser-nested-v5.json) · [Qwen results](../benchmark/results/spatial-qwen-nested-v6.json) · [Gemma results](../benchmark/results/spatial-gemma-nested-v6.json)

The holdout suite matched 660 modeled boxes per engine within 2 CSS pixels. Grouping measurements by element reduced token counts for the four release-app reports. Gemma's accuracy declined on the grouped nested and responsive tasks, so the format stays in the benchmark. [Holdout browser evidence](../benchmark/results/spatial-browser-holdout.json) · [Format protocol and results](../benchmark/README.md)

## Reproduce locally

~~~sh
npm run test:verify
node benchmark/spatial-browser.mjs .solui/spatial-browser.json
node benchmark/spatial-model.mjs <llama-server> <model.gguf> <model-label> .solui/spatial-model.json 3
~~~

Set `SOLUI_BENCH_ENCODING=compare` and run the existing paired benchmark for the full-cycle Preferences comparison. Model inference is optional during development and absent from compiled applications. See the [benchmark protocol](../benchmark/README.md) and [verification matrix](08_VERIFICATION_MATRIX.md).

The Roboto advance table uses the bundled Latin font at its default weight. Regenerate it with `npm install --prefix .solui/metrics-tools --no-save --ignore-scripts fontkit@3.1.1` and `node benchmark/font-advances.mjs .solui/metrics-tools`. The command prints the font digest, units per em and advances.
