# SOLUI — Competitive Matrix (25 Requirements)

**Version:** 1.0 (English handoff)  
**Research snapshot:** 2026-12-26  
**Basis:** The 25-item checklist, product requirements, competitive research and original SOLUI competitive matrix.

## Assessment legend

- ✓ — A directly relevant capability is publicly documented. This does not prove independently measured quality or mathematical optimality.
- ◐ — Partially supported, depends on integrations/components, or full conformity was not established.
- ? — No sufficient public evidence was identified for the specific requirement.
- ✕ — The documented approach does not meet this requirement as stated.

SOLUI's 25 requirements are **targets**, not already implemented functionality. The matrix evaluates six direct competitors; auxiliary frameworks and scientific research are considered separately in [03_COMPETITIVE_RESEARCH.md](03_COMPETITIVE_RESEARCH.md).

This is a documentation-based snapshot, not a practical benchmark, formal conformance evaluation or full code audit. An undocumented capability may exist. Ratings use the exact original matrix assessments, with English translations of the rationale.

## Matrix

| No. | Requirement | Aura | 0x | OpenUI Lang | Google A2UI Express | Vercel json-render | OpenAI Intelligent UI |
|---:|---|:---:|:---:|:---:|:---:|:---:|:---:|
| 1 | AI-optimized UI language | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| 2 | Own execution environment | ✕ | ✕ | ✓ | ✓ | ✓ | ✓ |
| 3 | Reduced token consumption | ✓ | ✓ | ✓ | ✓ | ◐ | ✓ |
| 4 | Compact, unambiguous syntax | ✓ | ✓ | ✓ | ✓ | ◐ | ✓ |
| 5 | Material Design by default | ◐ | ◐ | ◐ | ◐ | ◐ | ✕ |
| 6 | High-quality design without extra styling | ✓ | ◐ | ✓ | ✓ | ✓ | ✓ |
| 7 | Full visual and functional customization | ◐ | ✓ | ◐ | ◐ | ◐ | ◐ |
| 8 | Complete interactive UI | ✓ | ✓ | ✓ | ✓ | ✓ | ◐ |
| 9 | Automatic responsiveness | ◐ | ◐ | ◐ | ◐ | ◐ | ◐ |
| 10 | Accessibility standards support | ? | ◐ | ◐ | ✓ | ◐ | ? |
| 11 | Component creation and reuse | ✓ | ✓ | ✓ | ✓ | ✓ | ◐ |
| 12 | Partial edits without full regeneration | ◐ | ◐ | ✓ | ✓ | ✓ | ◐ |
| 13 | Structured textual representation of realized UI | ? | ? | ◐ | ◐ | ◐ | ? |
| 14 | Automatic detection of visual and functional errors | ◐ | ◐ | ◐ | ◐ | ◐ | ? |
| 15 | Precise, compact error descriptions for AI | ◐ | ◐ | ◐ | ◐ | ◐ | ? |
| 16 | Targeted repair and re-verification | ◐ | ◐ | ◐ | ◐ | ◐ | ? |
| 17 | Preserving correct design and function during changes | ? | ? | ◐ | ◐ | ◐ | ◐ |
| 18 | Full operation with text-only AI | ◐ | ◐ | ◐ | ◐ | ◐ | ◐ |
| 19 | AI model and provider independence | ✓ | ✓ | ✓ | ✓ | ✓ | ? |
| 20 | AI-independent execution of generated UI | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| 21 | High performance, stability and security | ◐ | ◐ | ◐ | ◐ | ◐ | ◐ |
| 22 | Scalability and extensibility | ◐ | ◐ | ◐ | ◐ | ◐ | ◐ |
| 23 | Integration with existing technologies | ◐ | ✓ | ✓ | ✓ | ✓ | ◐ |
| 24 | Web platform support | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| 25 | Full-cycle optimization of tokens, time and errors | ◐ | ◐ | ◐ | ◐ | ◐ | ◐ |

## Totals

| Technology | ✓ | ◐ | ? | ✕ | Total |
|---|---:|---:|---:|---:|---:|
| Aura | 9 | 12 | 3 | 1 | 25 |
| 0x | 10 | 12 | 2 | 1 | 25 |
| OpenUI Lang | 12 | 13 | 0 | 0 | 25 |
| Google A2UI Express | 13 | 12 | 0 | 0 | 25 |
| Vercel json-render | 10 | 15 | 0 | 0 | 25 |
| OpenAI Intelligent UI | 7 | 11 | 6 | 1 | 25 |

These are unweighted counts of evidence categories, not a performance, novelty or quality ranking. Requirements carry different significance. For example, default Material Design and full visual verification do not have equivalent research importance. None of the six has confirmed complete compliance with all 25 requirements.

## Assessment rationale for every requirement

1. **AI-optimized UI language:** All six document an AI-oriented UI-description format. Google and Vercel use catalog-constrained formats; OpenAI describes an in-product format.
2. **Own execution environment:** Aura and 0x compile to target-platform code without a shared, dedicated UI runtime. The other four document render/execution environments.
3. **Reduced token consumption:** Token optimization is a documented objective. json-render has YAML, surgical edits and prompt caching, but full token minimization was not established.
4. **Compact, unambiguous syntax:** json-render uses structured JSON/YAML with schemas; compactness is partial. A positive assessment does not prove mathematical minimality.
5. **Material Design by default:** Aura maps design tokens to MaterialTheme on Android; 0x and OpenUI offer MUI integrations. A2UI and json-render depend on catalogs/themes; OpenAI describes ChatGPT-branded defaults. Customization or optional Material components do not satisfy a universal Material default.
6. **High-quality design without extra styling:** Aura and the generative UI renderers expose default design rules or pre-styled components. 0x's ready-made design system choices are optional. This is a documented capability, not independently evaluated aesthetics.
7. **Full visual and functional customization:** 0x permits CSS and target-framework-specific code. Other systems document customization but the agent's expressive freedom can be limited by language grammar or registered component contracts.
8. **Complete interactive UI:** Structure, state and actions are documented. OpenAI describes interactive ChatGPT responses; full equivalence to standalone application support was not established.
9. **Automatic responsiveness:** All investigated systems use flexible layout and/or target-platform UI. Automatically correct adaptation for every viewport and customization has not been verified.
10. **Accessibility standards support:** A2UI v1.0 explicitly requires accessibility attributes and inferred semantics. 0x documents ARIA passthrough. OpenUI/json-render can integrate accessible component libraries. Full WCAG conformance has not been established for any system.
11. **Component creation and reuse:** Aura/0x document reusable components. OpenUI, A2UI and json-render support developer-defined component registries. OpenAI describes component composition but a publicly accessible custom component registry was not established.
12. **Partial edits without full regeneration:** OpenUI documents incremental editing; A2UI incremental updates; json-render patch/merge/diff. Aura/0x source can be edited in parts but dedicated UI patch protocols were not established. OpenAI describes partial updates during streaming.
13. **Structured textual representation of realized UI:** OpenUI and json-render tree/JSON/state inspection plus A2UI runtime state partly relate to this requirement. 0x source mapping alone is not a textual description of the rendered UI. A complete AI-friendly representation of computed geometry, style and feedback was not established.
14. **Automatic detection of visual and functional errors:** Compiler, schema, parser/runtime or functional validation is not equivalent to verifying the actual visual render. Public OpenAI material did not establish the complete feature.
15. **Precise, compact error descriptions for AI:** Aura documents agent diagnostics, 0x LSP/source maps, and OpenUI/A2UI/json-render structural or runtime diagnostics. Complete automated feedback identifying actual visual problems, causes and corresponding elements was not established.
16. **Targeted repair and re-verification:** Aura compiler fixes, 0x diagnostics, OpenUI Autofix and incremental edits, and A2UI/json-render validation and updates cover parts of the requirement. Repeated objective visual and functional render verification was not established.
17. **Preserving correct design and function during changes:** OpenUI, A2UI and json-render patches and preserved state, plus OpenAI product-level reconciliation, partly cover the requirement. Automatic detection of actual visual and functional regressions was not established.
18. **Full operation with text-only AI:** Text models can conceptually generate the documented textual formats, but complete visual diagnosis and independent correction without image perception were not established.
19. **AI model and provider independence:** Aura/0x do not require a particular AI model; OpenUI, A2UI and json-render document model-neutral integrations. General multi-provider support in OpenAI's product-specific solution was not established.
20. **AI-independent execution of generated UI:** Generated or pre-authored interfaces can execute locally and update state. Explicitly AI-dependent actions are exceptions. This is not equivalent to complete network independence.
21. **High performance, stability and security:** Systems document mechanisms for these qualities. Overall conformance to all three requirements has not been independently established under common conditions.
22. **Scalability and extensibility:** Functional/component extensibility exists, but independent comparative benchmarks for very large and complex UIs were not performed.
23. **Integration with existing technologies:** Aura generates target-platform code; 0x, OpenUI, A2UI and json-render document integration with third-party frameworks/components. OpenAI is assessed as a product-specific environment with limited documented general integration.
24. **Web platform support:** Web support is documented for all six.
25. **Full-cycle optimization of tokens, time and errors:** Individual optimizations, structural checks or partial updates are documented. There is no equivalently measured complete-cycle benchmark from a user request through visually and functionally verified UI.

## Key finding

Requirements 13–18 and 25 represent the main research emphasis: textual understanding of actual rendered UIs, automatic visual and functional diagnosis, targeted repair, regression control, full text-only AI operation and full-cycle efficiency. Prior solutions cover individual parts, but this review did not confirm the whole combination at SOLUI's target scope.

A2UI was the highest unweighted count of directly documented requirements; this is **not** a ranking of closest competitors or technical superiority. Aura and 0x remain conceptually close because they are languages for AI-authored product UIs.

The absence of full confirmation is not proof of absence. No exclusive novelty or superiority claim should be made before version-pinned implementation review and fair practical tests.

## Primary evidence used by technology

### Aura
- https://github.com/360Labs-ai/aura/blob/main/README.md
- https://www.360labs.ai/product/aura-lang

### 0x
- https://www.0xlang.com/

### OpenUI
- https://www.openui.com/docs
- https://www.openui.com/docs/integrations
- https://www.openui.com/docs/openui-lang/architecture
- https://www.openui.com/docs/openui-lang/defining-components
- https://www.openui.com/docs/openui-lang/incremental-editing
- https://www.openui.com/docs/openui-lang/developer-tools
- https://www.openui.com/docs/openui-lang/reliability
- https://www.openui.com/benchmarks/methodology
- https://www.openui.com/benchmarks?view=formats

### Google A2UI
- https://developers.googleblog.com/en/fast-reliable-a2ui/
- https://a2ui.org/specification/v1.0-a2ui/
- https://a2ui.org/concepts/overview/
- https://a2ui.org/reference/renderers/
- https://a2ui.org/concepts/data-binding/
- https://a2ui.org/catalogs/
- https://github.com/a2ui-project/a2ui/blob/main/docs/public/guides/theming.md
- https://a2ui.org/guides/defining-a-catalog/

### Vercel json-render
- https://github.com/vercel-labs/json-render
- https://json-render.dev/docs
- https://json-render.dev/docs/catalog
- https://json-render.dev/docs/devtools
- https://json-render.dev/docs/api/core
- https://json-render.dev/docs/api/yaml

### OpenAI Intelligent UI
- https://openai.com/index/how-we-built-intelligent-ui/

