# SOLUI — Product Goals and Requirements

**Version:** 1.0 (English handoff)  
**Date:** 2026-12-26  
**Project:** BLACK-SON / SOLUI  
**Purpose:** Product requirements specification, deliberately excluding architecture, technology stack and implementation details.

## 1. Vision

SOLUI is an **AI-first UI Language & Runtime**: a language and its execution environment specifically optimized for artificial intelligence to describe user interfaces.

Its purpose is to enable text-based AI to create, verify, analyze, debug and modify fully functional, modern, interactive user interfaces with the fewest practical tokens.

The system should reduce the need for AI to directly reason about visual space, proportions, visual hierarchy and layout details. AI describes the desired structure, functionality and appearance; SOLUI supplies high-quality realization through defaults while allowing detailed control.

## 2. Core product goals

| ID | Goal | Expected outcome |
|---|---|---|
| G-01 | Token Efficiency | Fewer tokens throughout the entire development cycle. |
| G-02 | Context Efficiency | Less need to load the whole project into context for a small change. |
| G-03 | Design Quality | Modern, visually coherent interfaces from minimal descriptions. |
| G-04 | Generation Speed | Reduced total time to create and change an interface. |
| G-05 | Visual Accuracy | Accurate correspondence between the implemented interface and its requirements. |
| G-06 | Verifiability | Automatic detection of visual and functional problems. |
| G-07 | Debuggability | Easier problem analysis and correction by AI. |
| G-08 | Expressiveness | Complete interfaces without sacrificing functional or visual freedom. |
| G-09 | Reliability | Predictable, stable, reproducible results. |
| G-10 | Customizability | Full visual control and support for individual designs. |
| G-11 | Maintainability | Project evolution, reuse and safe editing. |
| G-12 | Model Independence | Independence from any specific AI model and provider. |

## 3. Language requirements (LANG)

- **LANG-01 — Declarative description:** Describe the interface's purpose, structure, content, visual properties and behavior.
- **LANG-02 — Compactness:** Minimize extraneous syntax, repetitive descriptions and the need to state default parameters explicitly.
- **LANG-03 — Unambiguous semantics:** An interface description must have an unambiguous interpretation under defined conditions.
- **LANG-04 — AI-friendly syntax:** Make descriptions easy for AI to generate, understand, modify and repair when syntax errors occur.
- **LANG-05 — Pre-render visual reasoning:** Give text-only models enough geometry, hierarchy, appearance, layout constraints and responsive relationships to reason about an interface before rendering. Match or exceed genuine SVG on equivalent static visual tasks, and measure responsive reasoning separately. Browser verification remains authoritative.
- **LANG-06 — Composability:** Make independent components easy to combine into one interface.
- **LANG-07 — Reuse:** Support reusable components, properties and behaviors.
- **LANG-08 — Partial editing:** Allow small changes without regenerating the complete description.
- **LANG-09 — Identifiability:** Allow elements to be referenced, inspected and edited unambiguously.
- **LANG-10 — Expressiveness:** Support both standard and nonstandard interfaces.
- **LANG-11 — Versioning:** Clearly define language-version changes and maintain compatibility or controlled migration.
- **LANG-12 — Documentation:** Provide task-scoped guidance for AI about rules, semantics, layout defaults, behavior and uncertainty. Human readability of SOLUI source is outside the optimization objective.

## 4. Visual design requirements (DES)

- **DES-01 — Material Design Default:** By default, interfaces must follow Google's Material Design principles.
- **DES-02 — High-quality default design:** Even minimal descriptions should produce modern, harmonious and usable results.
- **DES-03 — Visual hierarchy:** Present content according to importance, reading order and action priority.
- **DES-04 — Consistency:** Ensure coherence of colors, typography, sizes, shapes, spacing and interaction rules.
- **DES-05 — Responsiveness:** Adapt to different screen sizes and orientations.
- **DES-06 — Themes:** Support light, dark and custom themes.
- **DES-07 — Accessibility:** Support contrast, keyboard operation, focus, semantic information for assistive technologies, text resizing and other relevant accessibility requirements.
- **DES-08 — Interaction quality:** Support component states, feedback, transitions and animations where appropriate.
- **DES-09 — Internationalization:** Support multiple languages, writing systems, text lengths and text directions.
- **DES-10 — Visual diversity:** Enable individual designs without restricting them to the default appearance.

Material Design is the default design standard, not a technological restriction. The goal is to use its principles, not to copy the interface of a particular Google product.

## 5. Customization requirements (CUS)

- **CUS-01:** Provide control over all visual parameters, including layout, sizes, spacing, colors, typography, shapes, effects, animations and component appearance.
- **CUS-02:** Allow a project to define its own design system and brand identity.
- **CUS-03:** Allow local overrides of global parameters.
- **CUS-04:** Allow default components to be modified and new components to be defined.
- **CUS-05:** Allow intentional changes to default layout and behavior.
- **CUS-06:** Support custom visual assets, fonts, images and icons.
- **CUS-07:** Distinguish intentional deviation from a default rule from a possible error; disclose relevant quality or accessibility risks.

## 6. Functional requirements (FUN)

SOLUI must describe complete, interactive interfaces, not merely static visual mockups.

- **FUN-01:** Support text, media, layouts, forms, menus, dialogs, tables and other common components.
- **FUN-02:** Describe screens, pages, navigation and transitions.
- **FUN-03:** Handle user events, actions and interactions.
- **FUN-04:** Support forms, input rules and data validation.
- **FUN-05:** Present and update static and dynamic data.
- **FUN-06:** Manage states including loading, empty, success, error, disabled, selected and other required states.
- **FUN-07:** Update the UI appropriately and promptly when its data changes.
- **FUN-08:** Integrate with external applications, services and existing UI components.
- **FUN-09:** Provide predictable feedback for user actions and enable error recovery.
- **FUN-10:** Describe repeated visual structures and data-dependent interfaces.

## 7. AI collaboration requirements (AI)

- **AI-01 — Token Efficiency:** Reduce token use across generation, analysis, modification, verification and debugging.
- **AI-02 — Context Efficiency:** Make it possible to obtain only the description and information relevant to a particular task.
- **AI-03 — Intent Preservation:** Preserve requirements, functionality and design that the user did not ask to change.
- **AI-04 — Bidirectional information exchange:** Allow AI both to supply a description and to obtain information about the actually implemented interface.
- **AI-05 — Text-only AI support:** Enable analysis of essential interface properties, states and problems without mandatory image-understanding capability.
- **AI-06 — Inspectability:** Inspect elements, their relationships, computed properties, positions and current states.
- **AI-07 — Compact feedback:** Give AI task-relevant, structured information without unnecessary data.
- **AI-08 — Model Independence:** Support different text and multimodal AI models without mandatory dependence on a particular supplier.
- **AI-09 — Robustness to errors:** Invalid or incomplete descriptions must not silently produce broken results; problems must be reported clearly.
- **AI-10 — Requirements traceability:** Allow a requirement and the corresponding realization to be linked where the requirement is unambiguously formalized.

## 8. Verification and debugging requirements (VAL)

- **VAL-01 — Description validation:** Detect syntax and semantic errors.
- **VAL-02 — Geometric validation:** Detect unintended overlap, out-of-bounds content, unintended text clipping and spacing problems.
- **VAL-03 — Responsive validation:** Verify an interface at multiple screen sizes and relevant states.
- **VAL-04 — Design validation:** Evaluate visual consistency and adherence to defined design rules.
- **VAL-05 — Accessibility validation:** Evaluate automatically testable contrast, focus, semantics and other relevant properties.
- **VAL-06 — Functional validation:** Test interactions, navigation, forms, data updates and state transitions.
- **VAL-07 — Requirements compliance:** Automatically check objectively testable requirements.
- **VAL-08 — Structured diagnostics:** Report the problem type, affected element, location, relevant state and available cause.
- **VAL-09 — Re-verification:** Recheck the problem after a fix and detect new unintended problems.
- **VAL-10 — Testability:** Enable repeatable visual and functional checks.
- **VAL-11 — Problem classification:** Distinguish actual errors, warnings, intentional deviations and uncertain results.
- **VAL-12 — Transparent limitations:** Distinguish verified, unverified and non-automatically-verifiable properties.
- **VAL-13 — Regression control:** Re-evaluate functional and visual results of previously correct parts after changes.

Automatic verification does not imply fully objective evaluation of aesthetics. Subjective aesthetic judgments, ambiguous natural-language requirements and complex use cases may require human or additional evaluation.

## 9. Nonfunctional execution environment requirements (RUN)

- **RUN-01 — Performance:** Fast realization, updates and response of the UI.
- **RUN-02 — Determinism:** Identical descriptions, data, environments and conditions should yield identical results; intentionally randomized behavior is an exception.
- **RUN-03 — Stability:** Controlled behavior when data is unsuitable or the environment changes.
- **RUN-04 — Scalability:** Maintain usability and performance for large, multi-component interfaces.
- **RUN-05 — Extensibility:** Add components and capabilities without breaking existing projects.
- **RUN-06 — Compatibility:** Support modern web platforms initially.
- **RUN-07 — Interoperability:** Support existing software components, libraries and external systems.
- **RUN-08 — Security:** Process untrusted descriptions and data in a controlled manner; prevent unauthorized actions and data access.
- **RUN-09 — Privacy:** Avoid unjustified access to or sharing of user data.
- **RUN-10 — AI-independent execution:** An already generated UI must not require a permanent connection to an AI model. Deliberately network-dependent features are an exception to offline operation; deliberately AI-dependent features are an exception to AI-independent execution.
- **RUN-11 — Environment independence:** Use of the language must not be tied to one particular editor, generator or AI platform.
- **RUN-12 — Predictable updates:** Small changes should not trigger unnecessary regeneration or loss of state.
- **RUN-13 — Observable diagnostics:** Make UI operation, errors and verification results observable.

## 10. Success measurement (MET)

Efficiency must be demonstrated by measurement, not merely by compact syntax.

| ID | Criterion | Measurement |
|---|---|---|
| MET-01 | Full token cost | Total input and output tokens from generation to successful verification. |
| MET-02 | Context cost | Context volume needed for the task, including changes. |
| MET-03 | Total elapsed time | Time from request to verified UI and time to complete an individual change. |
| MET-04 | Success rate | Number or proportion of tasks satisfying agreed requirements. |
| MET-05 | Visual and functional errors | Count and severity of confirmed problems. |
| MET-06 | Diagnostic quality | Proportion of actual problems detected and frequency of false warnings. |
| MET-07 | Repair efficiency | Iterations, tokens and time required to fix problems successfully. |
| MET-08 | Visual quality | Prespecified criteria, objective checks and independent assessment where necessary. |
| MET-09 | Runtime quality | Loading, update, response and resource-use measurements. |
| MET-10 | Change safety | Preservation of unchanged requirements and rate of regressions. |
| MET-11 | Flexibility | Success in describing standard and nonstandard designs and behaviors. |
| MET-12 | Model compatibility | Quality of the same tasks across different AI models. |

Comparisons must be reproducible and fair: use the same requirements, equal criteria for final quality and functionality, identical or clearly specified models, tokenizers, initial conditions and test procedures. Include simple, complex, responsive, customized and interactive interfaces, as well as changes and debugging of existing interfaces. Include system instructions and tokens used for diagnostics in the comparison.

Numerical targets will be set after baseline experiments. Token savings must not come at the cost of significant deterioration in functionality, visual quality, accessibility or reliability.

## 11. Scope and priority boundaries

- **Initial platform:** Web.
- **Final product scope:** The description language and execution environment, including functionality, verification and AI-oriented debugging.
- **Primary priority:** Save tokens and time while maintaining or improving quality.
- **Other platforms:** Neither required nor ruled out at this stage.
- **MVP requirements, supported component list and numerical acceptance thresholds:** To be defined separately.
- **Out of scope for this specification:** Concrete syntax, compilation versus interpretation, layout algorithms, internal data representations, technology stack and software architecture.

## 12. Fundamental principle

SOLUI's value is measured across the complete development cycle:

**User request → AI-authored description → UI realization → verification → structured feedback → targeted repair → re-verification.**

SOLUI succeeds if this cycle requires fewer tokens and less effort than comparable existing approaches while producing a complete, verifiable interface that satisfies the requirements.

> Status: this specification preserves the agreed vision and requirements proposed and consolidated in the discussion. Implementation and comparative advantages have not yet been experimentally demonstrated.
