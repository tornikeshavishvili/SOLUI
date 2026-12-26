# SOLUI — Competitive Research and Innovation Assessment

**Version:** 1.0 (English handoff)  
**Research snapshot:** 2026-12-26  
**Basis:** SOLUI requirements and the public research conducted during the project discussion. Later evidence obtained for the 25-item matrix is incorporated below.  
**Scope:** Desk research of documented technologies and publications, not an executed benchmark or a formal determination of patent novelty.

## 1. Executive finding

Compact UI-description languages specifically designed for AI already exist. A new AI-first UI language alone is not novel. The closest investigated competitors include Aura, 0x, OpenUI Lang and Google A2UI Express.

High-quality default design rules, structured diagnostics, visual and functional tests, targeted code editing and render-based re-verification also exist. None of those features independently establishes scientific novelty.

The potential distinction is to combine these capabilities in one language and execution environment optimized directly for text-only AI: a structured textual description of the actual realized visual state, objective and automated diagnostics, targeted repairs, regression control and minimum token cost across the full cycle.

The research did not establish that any investigated system implements that exact combination at the full scope of SOLUI's requirements. This does not establish that no such system exists.

## 2. Direct competitors

The following order represents conceptual proximity to SOLUI as assessed in the discussion, not measured performance or a weighted ranking.

| Technology | Documented capabilities | Relevance to SOLUI |
|---|---|---|
| **Aura (360Labs)** [1–2] | AI-native UI language and compiler, built-in design tokens, structured compiler diagnostics and fix suggestions, reusable components and generation of web and native mobile applications. | Close overall competitor. It generates platform-native output without a shared runtime. Comprehensive post-render visual and functional diagnosis optimized for text-only AI was not established. |
| **0x** [3] | Compact declarative language, application functionality, integrations with design systems including MUI, AI tools, source mapping, IDE diagnostics and multiple code-generation targets. | Direct competitor for language, customization and functional UI creation. It compiles to other frameworks rather than providing its own shared UI runtime. Full visual self-verification was not confirmed. |
| **OpenUI Lang (Thesys)** [4–7, 23–27] | Compact UI-description language and renderer, built-in and custom components, interactive/reactive state, data and actions, incremental editing, error repair, inspection/debug tools and a published benchmark. Its integration catalog includes Material UI. | Major competitor for token efficiency and interactive UI. OpenUI reports structural validity and supports repair; that does not establish visual correctness. Material UI integration is not equivalent to universal Material Design defaults. |
| **Google A2UI Express** [8–9, 28–34] | AI-optimized compact inference format, portable component catalogs, schema validation, progressive and incremental updates, reusable renderers, reactive data binding, local functions and explicit accessibility semantics. | Major competitor in secure, portable generative UI. Evaluate its optimized Express format separately from Direct JSON. Styling is delegated to catalogs and host frameworks, so Material defaults are not universally enforced. |
| **Vercel json-render** [10–11, 35–39] | Catalog-constrained JSON/YAML generation, dynamic data, actions and state, validation, native renderers, developer tools, DOM-to-spec mapping and patch/merge/diff editing. Includes prebuilt component libraries and integrations. | Important baseline for interactive generative UI. Structural/runtime inspection and surgical editing exist; comprehensive objective visual checking and end-to-end verification cost are the proposed differentiators. |
| **OpenAI Intelligent UI** [12] | Publicly described product approach for expressive, interactive generative UI, use of familiar constructs and strong component defaults, token efficiency, execution environment and adaptation across platforms. | Confirms the value of reducing visual decisions required from AI. Public descriptions do not establish an openly available general-purpose language and full verification environment equivalent to SOLUI. |

Important distinction: an UI protocol for composing registered components is not necessarily a general-purpose application UI language. At the same time, a compiler with a shorter source language is not necessarily an AI-oriented runtime with post-render verification. Compare equivalent functionality, not labels.

## 3. Related technologies and prior research

| Technology or research | Relevant prior capability |
|---|---|
| **Material UI (MUI)** [13] | Default themes, component styling and design customization. Material Design as a default is not independently novel. |
| **Playwright / Playwright MCP** [14–15] | Structured, textual accessibility snapshots, element references, incremental state feedback, geometry queries and UI tests. Text AI can already obtain useful rendered-page information. |
| **Chrome DevTools for agents** [16] | Live browser automation, diagnostics, network and console inspection, performance analysis. |
| **Frontman** [17] | Live DOM, computed CSS and component/source mapping used for targeted frontend changes and checking the updated app. |
| **ReDeCheck (ISSTA, 2017)** [18] | Automated detection of layout faults and regressions in responsive web pages across viewport widths. |
| **Design2Code (2024)** [19] | Benchmark for multimodal UI-to-code generation, including visual element and layout accuracy; reports persistent layout challenges. |
| **WebVIA (2025, preprint)** [20] | Interactive UI-to-code generation and functional verification based on multi-state visual examples. |
| **IterUI (2026-12-18, preprint)** [21] | Grounds rendered visual discrepancies to DOM elements, produces targeted patches and re-verifies the complete rendered page. It uses visual evidence and a target reference image; close research precedent for SOLUI's improvement loop. |
| **Anthropic Rattle / AnTT** [22] | Rust-like systems language with contracts and formal proofs, with agent-authored code as an important use case. Inspiration for verifiability, not a direct UI-language competitor. |

Additional supporting prior work identified during the web research:

- Automated layout failure detection without an explicit oracle (ISSTA 2017) [40].
- Cornipickle: declarative layout constraints for testing web applications [41].
- Automatic feedback on UI mockups using written heuristics and LLMs [42].
- UIClip: data-driven quality/visual-relevance assessment for UI screenshots [43].
- DesignCoder: hierarchy-aware mockup-to-code generation with a vision-guided self-correction loop [44].

These are useful references for designing fair benchmarks, understanding existing verification strategies and avoiding claims that automated UI checking or correction are entirely new.

## 4. Reported quantitative reference points

OpenUI's published benchmark [6–7] reports the following per-screen system prompt and mean output token counts.

| Format | System prompt tokens | Mean output tokens | Combined | Structural validity | Render success |
|---|---:|---:|---:|---:|---:|
| OpenUI | 5,031 | 1,362 | 6,393 | 96.9% | 99.9% |
| A2UI | 12,610 | 2,823 | 15,433 | 95.6% | 96.6% |
| json-render | 7,651 | 3,258 | 10,909 | 82.8% | 99.6% |
| SOLUI | Not measured | Not measured | Not measured | Not measured | Not measured |

The published methodology describes 46 briefs, 70 equivalent components, six models, four generations per brief per model, and 1,104 generations per format. The author publishes method and output data for inspection/reproduction. **This is a competitor-organized benchmark, not an independent SOLUI experiment.**

Important qualifications:

- The structural criterion validates graph integrity, known components and props, reference resolution and a minimum component-count check. It is not a complete test of visual aesthetics, functional correctness or actual coverage of every natural-language requirement.
- Render success only indicates that something rendered. A visually broken or semantically incomplete UI may still render.
- The combined number is the published system-prompt-plus-output measure, not the total end-to-end development, verification or repair cost.
- The published comparison was not confirmed to use the latest A2UI Express inference format; do not represent the A2UI row as an Express benchmark.
- The benchmark is a point-in-time reported result; recheck the current dataset and pin versions before reproducing.

Other provider reports (not directly comparable to the above table):

- Google reports up to a threefold reduction in generated description tokens with A2UI Express compared with Direct JSON, and up to a threefold latency reduction in its tested scenarios [8].
- Aura's developer reports roughly 70% fewer tokens than equivalent TypeScript + React Native, 41% versus Swift and 65% versus Kotlin [2]. These are developer claims and use different baselines.
- OpenUI advertises up to 67% fewer tokens than equivalent JSON [4]. The up-to claim is not the same as a full-cycle cost reduction.
- 0x advertises around 80% less code and gives an example of 18 lines versus 96 production React lines [3]. Lines of source code do not equal LLM tokens; reproduce token counts directly.

No independent verification or SOLUI performance testing was performed in this discussion.

## 5. Novelty assessment by requirement group

| Capability | Assessment |
|---|---|
| AI-first language and compact syntax | Existing direction; LANG-01–11, AI-01–02. |
| Modern defaults and customization | Existing direction; DES, CUS. |
| Interactive UI, data and state | Existing technologies support this; FUN. |
| Incremental editing and reduced context | Already documented in competitors; LANG-08, AI-02–03. |
| AI-oriented structured diagnostics | Existing capability; VAL-01, VAL-08. |
| Textual representation of rendered state | Partially exists; AI-04–07. |
| Automated layout and responsive tests | Prior research exists; VAL-02–05. |
| Targeted repair and re-verification | Multiple related products and research systems exist; VAL-09, VAL-13. |
| Unified text-AI-oriented cycle integrating description, actual rendering, semantic/geometry information, objective diagnostics and safe repair | Potentially differentiating combination. Novelty and effectiveness must be established. |
| Minimizing the total token cost from initial request to fully verified result | Important measurable research hypothesis; MET. |

The 25-item matrix is in [04_COMPETITIVE_MATRIX.md](04_COMPETITIVE_MATRIX.md). The most relevant research requirements are 13–18 and 25.

## 6. Potential research differentiation

**Hypothesis:** A UI development environment can use structured textual information, automated checks and targeted changes so text-only AI reaches a requirement-compliant, visually and functionally sound UI using fewer tokens and iterations than the strongest existing comparable approaches.

Key conditions:

- Feedback concerns the **actual rendered interface**, not only the UI specification.
- Diagnostics distinguish mandatory rule violations, design preferences, intentional exceptions and uncertainty.
- Provide location, relevant element/source, and expected versus actual state where those facts are available.
- Apply local changes and re-verify the outcome against regressions.
- Do not promise 100% automated evaluation of free-form intent or aesthetics; explicitly report requirements that were not verified.
- Test the text-only approach against multimodal approaches too. Optional screenshot analysis need not be prohibited.

These conditions describe product goals, not a chosen implementation.

## 7. Recommended follow-up

1. Practically investigate pinned versions of Aura, 0x, OpenUI Lang and A2UI Express, including limitations and public functionality.
2. Compare a form, dashboard, multi-screen interactive app, custom-branded design, responsive revision and seeded layout/functional bug repair; use functionally equivalent tasks.
3. Include a strong conventional baseline, such as React + MUI + Playwright/DevTools, in addition to specialized UI languages and formats.
4. Measure total tokens, including system instructions, tool results and repeated context, plus task success, objective visual/functional errors, time, iterations, false diagnoses and regressions.
5. Repeat trials under fixed conditions and isolate the marginal contribution of compact syntax, defaults and feedback.
6. If the same outcome can be achieved by integrating existing components at lower cost, reconsider whether inventing a new language is necessary.

See [05_EVALUATION_PLAN.md](05_EVALUATION_PLAN.md) for a proposed, more systematic evaluation plan.

## 8. Decision and limitations

Continue exploring the project because integration and improvement of existing capabilities may have significant value. The objective is not yet another abbreviated syntax, but a complete AI-first way to understand, validate and correct a real interface with demonstrable full-cycle efficiency.

No programming or independent benchmark runs have been conducted for SOLUI. No exhaustive search of all research or patents has been conducted. Missing public documentation is not evidence of missing functionality. No claim of first-in-the-world novelty or superiority is justified.

## 9. Public sources

Numbering [1–22] preserves the original competitive report's source list; [23–44] includes additional evidence collected in the conversation and matrix research. All are the original URLs recorded during research; this handoff does not claim a new re-check of the sites.

1. Aura repository — https://github.com/360Labs-ai/aura
2. 360Labs Aura technical description — https://www.360labs.ai/product/aura-lang
3. 0x language — https://www.0xlang.com/
4. OpenUI Lang — https://www.openui.com/docs/openui-lang
5. OpenUI incremental editing — https://www.openui.com/docs/openui-lang/incremental-editing
6. OpenUI benchmark — https://www.openui.com/benchmarks?view=formats
7. OpenUI benchmark methodology — https://www.openui.com/benchmarks/methodology
8. Google A2UI Express — https://developers.googleblog.com/en/fast-reliable-a2ui/
9. Google A2UI — https://developers.googleblog.com/introducing-a2ui-an-open-project-for-agent-driven-interfaces/
10. Vercel json-render — https://json-render.dev/docs
11. json-render catalog — https://json-render.dev/docs/catalog
12. OpenAI, How we built Intelligent UI in ChatGPT — https://openai.com/index/how-we-built-intelligent-ui/
13. Material UI theming — https://mui.com/material-ui/customization/theming/
14. Playwright MCP — https://playwright.dev/docs/getting-started-mcp
15. Playwright locator — https://playwright.dev/docs/api/class-locator
16. Chrome DevTools for agents — https://github.com/ChromeDevTools/chrome-devtools-mcp
17. Frontman — https://github.com/frontman-ai/frontman/blob/main/what-is-frontman.md
18. Walsh et al., ReDeCheck, ISSTA 2017 — https://eprints.whiterose.ac.uk/id/eprint/116991/
19. Si et al., Design2Code, 2024 — https://arxiv.org/abs/2403.03163
20. Xu et al., WebVIA, 2025 — https://arxiv.org/abs/2511.06251
21. He et al., IterUI, 2026 — https://arxiv.org/abs/2612.30813
22. Anthropic, Rattle — https://github.com/anthropics/rattle/blob/main/rattle/README.md
23. OpenUI documentation — https://www.openui.com/docs
24. OpenUI integrations — https://www.openui.com/docs/integrations
25. OpenUI architecture — https://www.openui.com/docs/openui-lang/architecture
26. OpenUI DevTools — https://www.openui.com/docs/openui-lang/developer-tools
27. OpenUI reliability — https://www.openui.com/docs/openui-lang/reliability
28. A2UI v1.0 specification — https://a2ui.org/specification/v1.0-a2ui/
29. A2UI overview — https://a2ui.org/concepts/overview/
30. A2UI SDKs — https://a2ui.org/reference/renderers/
31. A2UI data binding — https://a2ui.org/concepts/data-binding/
32. A2UI catalogs — https://a2ui.org/catalogs/
33. A2UI theming — https://github.com/a2ui-project/a2ui/blob/main/docs/public/guides/theming.md
34. A2UI defining a catalog — https://a2ui.org/guides/defining-a-catalog/
35. json-render repository — https://github.com/vercel-labs/json-render
36. json-render DevTools — https://json-render.dev/docs/devtools
37. json-render core API/edit modes — https://json-render.dev/docs/api/core
38. json-render YAML — https://json-render.dev/docs/api/yaml
39. json-render data binding — https://json-render.dev/docs/data-binding
40. Automated Layout Failure Detection for Responsive Web Pages without an Explicit Oracle — https://conf.researchr.org/details/issta-2017/issta-2017-research/6/Automated-Layout-Failure-Detection-for-Responsive-Web-Pages-without-an-Explicit-Oracl
41. Declarative layout constraints for testing web applications — https://www.sciencedirect.com/science/article/pii/S2352220816300293 (abstract/search result was available; full article access was not confirmed)
42. Generating Automatic Feedback on UI Mockups with Large Language Models — https://arxiv.org/abs/2403.13139
43. UIClip: A Data-driven Model for Assessing User Interface Design — https://arxiv.org/abs/2404.12500
44. DesignCoder: Hierarchy-aware and self-correcting UI code generation with large language models — https://www.sciencedirect.com/science/article/pii/S095058492600203X

Further matrix-specific documentation: https://www.openui.com/docs/openui-lang/defining-components.
