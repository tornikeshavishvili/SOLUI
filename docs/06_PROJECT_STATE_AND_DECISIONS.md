# SOLUI — Project State, Decisions and Open Questions

**Snapshot:** 2026-12-26  
**Owner:** Tornike Shavishvili  
**Project:** BLACK-SON / SOLUI

## 1. Origin and motivation

The owner observed that textual AI often struggles with graphical thinking: spatial relationships, layout, proportions, aesthetic accuracy, visual debugging and verification. Existing programming languages and UI toolsets are mostly designed for human developers. In the owner's view, a purpose-built language can lower the burden on AI, reduce token consumption and improve the quality of the resulting interfaces.

This observation is a motivation and hypothesis, not a universally established claim about all models. Research and modern AI coding tools already address parts of the problem, and visual AI capabilities are improving. SOLUI must demonstrate its advantages rather than assume them.

The owner had previously considered an AI-oriented UI development language in the BLACK-SON idea-development context. This project is now named **SOLUI**. Anthropic's Rattle was discussed as inspiration for designing languages around verifiability of agent-generated code, not as a UI-language competitor.

## 2. Agreed direction and decisions

| ID | Decision | Status |
|---|---|---|
| D-001 | Build both an AI-oriented UI language and its execution environment—not merely a UI-description syntax or a design generator. | Agreed |
| D-002 | The primary objective is a fully functional modern UI with minimal total token usage by AI. | Agreed |
| D-003 | Address the weaknesses of text-only AI in graphical reasoning, design, visual accuracy, debugging and verification. | Agreed |
| D-004 | Material Design principles are the default; they must not prevent customization or a distinct brand/design system. | Agreed |
| D-005 | Support complete interactivity, data, behavior, states, responsive design, accessibility and reusable components. | Consolidated requirement baseline |
| D-006 | A structured textual representation of the actually rendered UI, automatic diagnosis and local corrections followed by re-verification are key differentiation goals. | Agreed direction |
| D-007 | Optimize the full development cycle, including context, inspection and repair—not just the number of tokens in source code. | Agreed direction |
| D-008 | Preserve expressiveness, quality, safety and reliability; do not trade those away for token savings. | Consolidated requirement baseline |
| D-009 | Web is the initial target. Other platforms are neither required nor excluded at this stage. | Agreed |
| D-010 | Define goals and requirements before choosing an architecture. No implementation should begin before architectural agreement. | Agreed workflow |
| D-011 | Investigate competing tools, languages and prior work before claiming novelty. | Agreed |
| D-012 | Position SOLUI as a proposed systemic integration and improvement of the strongest capabilities of existing technologies, not as an unprecedented compact language. | Agreed direction; improvement remains to be proven |
| D-013 | Use Codex as the workspace for subsequent project work, beginning with context review and architecture discussion. | Agreed next step |
| D-014 | Preserve project requirements and research as English Markdown files for Codex. | Requested handoff |
| D-015 | Compile SOLUI source to HTML, CSS and JavaScript for execution in the browser (D-001, RUN-06, RUN-10). | Agreed 2026-12-27 |
| D-016 | Implement and evaluate a first vertical slice under delegated authority. Use TypeScript on Node.js for tooling, native browser APIs for generated apps, and browser automation for verification. | Authorized 2026-12-27 |
| D-017 | Implement all 25 project requirements end to end, integrate them, resolve regressions and maintain a verification matrix with evidence. Use real implementations and report open requirements and blockers. | Authorized 2026-12-27 |
| D-018 | Record architecture and related implementation decisions during manifestation. Review those decisions with the owner after manifestation. | Requested |
| D-019 | Develop and verify locally on Windows. Keep browser output portable and repeat Linux checks when the owner supplies a local Linux environment. Keep the private GitHub repository and use local commands for verification. | Agreed 2026-12-27 |
| D-020 | Optimize AI comprehension and efficiency across the full cycle without a human-readability requirement. Add browser-free visual reasoning with genuine SVG as a measured static baseline, and preserve browser verification, provider independence and all other product requirements. | Authorized by owner |
| D-021 | Derive fixes from general language, runtime and browser layout rules. Test unrelated combinations and retain the full application benchmark outcomes. | Required by owner |
| D-022 | Use the planner to convey layout, hierarchy and likely edit effects to text-only models. Judge estimated layouts by useful relationships and material errors. The developer inspects and verifies the actual UI in the browser. | Required by owner |
| D-023 | Use an OpenAI model in the existing Codex workflow for new AI comparisons. Keep the local quantized results as historical evidence and preserve model independence in the compiler, runtime and tooling. Use existing access within the included allowance. | Required by owner |
| D-024 | Measure ordinary project work in a continuing model session. Report common setup separately from the task, guide, generation, diagnostics, repairs and revisions. Keep exact work-turn usage alongside the estimate that excludes common Codex context. | Required by owner |
| D-025 | Use the existing Node.js CLI to scaffold projects and run named server-side REST operations. Keep the operation contract editable by AI and store credential values outside browser builds and source files. | Authorized by owner |
| D-026 | Release SOLUI source under Apache License 2.0. Keep source-built CLI tarballs installable and document third-party license boundaries. Run release verification locally. | Authorized by owner |

The architecture review log captures the individual choices, evidence and open questions. [Architecture review log](10_ARCHITECTURE_REVIEW.md)

The detailed 99-ID specification includes both explicit owner decisions and requirements proposed by the assistant and consolidated in the discussion. It is the working baseline; the owner can revise it. Requirements should not be silently removed or treated as already implemented.

## 3. Competitive research outcome

- AI-native UI languages, compact syntaxes, default design, interactivity, structured diagnostics and targeted updates already exist.
- The six direct competitors investigated are Aura, 0x, OpenUI Lang, Google A2UI Express, Vercel json-render and OpenAI Intelligent UI.
- Aura and 0x are especially close as AI-first languages; OpenUI and A2UI are strong competitors for generated interactive UIs. The unweighted feature counts in the matrix do not measure technical superiority or conceptual proximity.
- Additional tools and research already provide runtime inspection, textual accessibility trees, geometry queries, layout checks, localized repair and render-based verification.
- No investigated competitor was confirmed to satisfy all 25 high-level requirements completely. Individual requirements are not established as unique.
- The proposed distinction is the integrated, text-AI-friendly cycle of high-quality realization, actual rendered UI inspection, objective detection, compact feedback, targeted correction and regression-aware re-verification with reduced total tokens.
- No competitive advantage, implementation result, or world-first/patent claim has been demonstrated.

See [03_COMPETITIVE_RESEARCH.md](03_COMPETITIVE_RESEARCH.md) and [04_COMPETITIVE_MATRIX.md](04_COMPETITIVE_MATRIX.md).

## 4. Stage at the original handoff

Completed during the conversation:

- Product concept and initial direction.
- Comprehensive goals and requirements specification (99 unique IDs).
- Simple 25-requirement checklist.
- Preliminary desk research of competitor products and related research.
- Comparative matrix, six competitors × 25 requirements, with assessment rationale.
- Identification of a testable differentiation hypothesis.
- This English project handoff.

Not yet completed:

- Any code or prototype for SOLUI.
- A technology stack, final architecture, grammar, runtime model, layout algorithm or internal representation.
- A frozen MVP, component inventory or scoped delivery schedule.
- Independent source-code review and practical version-pinned competitor tests.
- Quantitative acceptance thresholds or validated performance results.
- Exhaustive prior-art/patent search.

## Update on 2026-12-27

D-015 established the web compiler outputs. D-016 authorized the first implementation. The shipped prototype uses a versioned declarative language, TypeScript compiler and CLI, native browser runtime, and Chromium verification. The [prototype guide](07_MANIFESTATION.md) records what was tested and what still needs design or measurement.

## 5. Open design questions for the next stage

The questions below are discussion prompts, not decisions:

1. What is the smallest useful domain and task set for an initial proof of concept while preserving the full long-term requirements?
2. Which language constructs and abstraction level give AI the best total-cost and accuracy trade-off while preserving flexibility?
3. How will actual rendered state, constraints and user intent be made inspectable and traceable, including when components have custom behavior?
4. Which visual and functional rules are deterministic and objectively checkable? How should intentional exceptions, subjective judgments and ambiguous intent be handled?
5. Which portion of design knowledge should be supplied by default, and how can users and AI override it without compromising predictability?
6. Given the HTML, CSS and JavaScript compilation targets (D-015), which responsibilities belong to the compiler, which require shared browser runtime code, and which belong to development tools for inspection and verification?
7. Which existing libraries, tools or standards can be reused, and what capability truly requires a new language or runtime? Do not reinvent a solved problem without a measured reason.
8. How should state, events, dynamic data, navigation, integration and safe execution be represented?
9. How will local modifications preserve intent and prevent regressions? What constitutes a verified correction?
10. What security, privacy, accessibility and internationalization guarantees are feasible, and which require explicit limitations?
11. What are the comparison baselines, exact versions, tasks, evaluation oracle, model selection, repeated-run protocol and quantitative acceptance criteria?
12. Which future non-web platforms, if any, should become requirements?

The answers should emerge from architecture discussion and evidence, not be inferred from the names of existing technologies.

### Implementation backlog

- [x] **AI onboarding before development.** Root and generated `AGENTS.md` require a preflight before the first edit. The generated project includes an `ONBOARDING.md` derived from the packaged guide. A fresh Codex pilot read the guide, ran the baseline, updated an app and replayed its browser scenarios. [Onboarding and evidence](16_AI_ONBOARDING.md)
- [x] **Import existing designs and web pages.** Local HTML, SVG, JSON, and TOON imports generate editable SOLUI, package supported styles and assets, and integrate approved scripts through the trusted host. Native interactions carry over through the document's markup. The importer records unsupported inputs and `solui compare-import` measures the generated app against an independent reference snapshot and replays supplied scenarios. [Import guide](17_IMPORT.md)
- [x] **TOON configuration.** The starter uses TOON for its proxy contract, fixtures and scenarios. SOLUI accepts TOON and JSON through the same validators, converts either way, and retains JSON build manifests and npm metadata. [Formats](09_LANGUAGE.md#configuration-formats) · [Measured file tokens](../benchmark/results/toon-configuration-tokens.json)
- [x] **Declarative service-result triggers.** A SOLUI service dispatches a declared action after committing the current result. The generated catalog opens Product not found on every empty search and supports dismissal with OK and Escape. Chromium, Firefox, and WebKit verify success, empty, error, timeout and superseded-request behavior. [Language reference](09_LANGUAGE.md#actions)

- [x] **Research token-efficient languages for SOLUI integration code.** Benchmarked the catalog adapter in JavaScript, CoffeeScript, Tel and TL. Recorded the candidates, their compiler targets and a recommendation for architecture review. [Research and evidence](18_HOST_LANGUAGE_RESEARCH.md)
- [x] **Live terminal metrics.** Show Codex and Claude Code token usage and the latest SOLUI browser verification by default in the development server's terminal. Project rough savings from the bundled benchmark rates and the usage since attachment. A qualifying configured task adds an estimate tied to a passing check. Label both estimates separately from observed usage and benchmark results. [Usage](15_STARTER_AND_REST_PROXY.md#follow-token-usage-and-verification)

### Future ideas

- **Framework project importer.** Explore screen-by-screen migration from React, Vue and Svelte to SOLUI. Start with the existing HTML and design importer, convert common component patterns, and report routing, state, API calls and third-party widgets that need manual migration or an adapter. Verify migrated screens against the original app using browser scenarios and visual comparisons.

## 6. Next proposed workflow in Codex

1. Read and understand every handoff document. Confirm the product definition, identify unresolved requirement conflicts, and ask only material clarifying questions.
2. Recheck the closest competitors and determine the most useful, fair experimental baselines. Decide what to learn from existing tools rather than assuming SOLUI must reimplement them.
3. Explore alternative architectures against the requirements. Compare trade-offs explicitly, including impacts on token cost, expressiveness, actual-render observability, testability and execution quality.
4. Agree the architecture and MVP scope with the owner. Then specify the concrete language and execution semantics.
5. Implement only after agreement, with tests and traceability to requirement IDs.
6. Run reproducible comparisons and document successful results, failures and limitations.

This sequence is a recommendation carried forward from the conversation. The owner may change it; the current gate is architecture agreement before implementation.

## 7. Claims safe to make at this stage

- SOLUI **aims** to combine and improve important capabilities of existing AI-first UI languages, design systems and verification tools within one integrated approach.
- It is designed to let text-only AI generate, inspect, verify and repair modern interactive interfaces with minimal total tokens.
- Desk research found no investigated system whose complete compliance with all 25 requirements was established.
- The integrated approach and its proposed full-cycle efficiency are a research hypothesis, not a measured technical or commercial advantage.

Avoid claims such as "no competitor has visual debugging," "SOLUI is the world's first," "SOLUI uses fewer tokens than all competitors," or "SOLUI satisfies every requirement." Those claims exceed the evidence.

## 8. Document provenance

This is a documentation-only English handoff of the project conversation and three saved Georgian v1.0 files:

- SOLUI_Requirements_v1.0.md
- SOLUI_Competitive_Research_v1.0.md
- SOLUI_Competitive_Matrix_v1.0.md

The English specification preserves the 99 original IDs; the matrix retains all 150 original ratings. The checklist mapping, project decision IDs, evaluation-plan organization and agent instructions are added handoff aids. They should not be read as new, owner-approved architectural choices.
