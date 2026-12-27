# SOLUI — Proposed Evaluation and Benchmark Plan

**Version:** 1.0  
**Status:** Original research plan, written before the benchmark runs. Current protocols and measured results are recorded in the [benchmark report](../benchmark/README.md). Numerical acceptance thresholds remain open.

## 1. Hypothesis and evaluation objective

For equivalent functional and visual quality, determine whether a system optimized as a whole for text-only AI can reduce the token cost, elapsed time and number of unsuccessful iterations required to get from a user request to a verified, working UI.

The experiment is expressly not limited to tokens in the initial source file. A new syntax can be counterproductive if additional instructions, unfamiliar grammar, errors, repair context or verification calls consume more tokens than it saves.

A favorable result must not be inferred from a shorter description or a successful render alone.

## 2. Candidate comparison baselines

Review exact current versions and documented functionality before inclusion.

| Baseline | Purpose |
|---|---|
| HTML/CSS/JS or React + Material UI, with Playwright and browser/agent inspection tools | Strong conventional web implementation and verification baseline. |
| Aura | AI-native language with design tokens and structured compiler diagnostics. |
| 0x | AI-native application description, framework integrations and customization. |
| OpenUI Lang | Compact UI generation, reactive state, incremental edits and reliability tools. |
| Google A2UI Express | Current optimized inference format—not merely direct JSON—and catalog/renderer ecosystem. |
| Vercel json-render | Catalog-based JSON/YAML, actions/state and incremental editing. |
| OpenAI Intelligent UI | Conceptual comparator only where a fair, authorized test is possible; do not assume a publicly accessible standalone implementation or compare private infrastructure. |
| SOLUI | Experimental system to be evaluated once implemented. |

Auxiliary verification references include Playwright MCP, Chrome DevTools for agents, Frontman, ReDeCheck, WebVIA and IterUI. Where practical, compare against the strongest combination of existing development and verification tools, not just individual libraries.

If a competitor cannot express a requested interface without custom host code, record the unsupported scope and required integration separately. Do not invent a weak implementation to make SOLUI appear better. Where feasible, include setup/component authoring and integration cost, and also report an amortized result for reused infrastructure. Compare only equivalent tasks for any head-to-head performance claim.

## 3. Proposed task families

These are categories, not a locked test suite or MVP component inventory.

| Family | Example objective | Core measures |
|---|---|---|
| Simple UI | Create a coherent sign-in or data-entry form with validation and clear error states. | Correctness, default design, tokens. |
| Data UI | Build a dashboard with tables/filters/charts and loading/error/empty states. | Expressiveness, state handling, time, correctness. |
| Complex interactive UI | Produce a consistent multi-screen application with navigation, asynchronous data and state transitions. | Functional quality, scale, end-to-end cost. |
| Customized UI | Follow a specified brand, typography, layout, component design and behavior that intentionally differs from defaults. | Customizability, requirements coverage, regression risk. |
| Responsive UI | Verify and adjust an interface over an agreed set of screen sizes/orientations and content variations. | Overflow, clipping, overlap, reading order, layout stability. |
| Local revision | Modify a single component or behavior while keeping unrelated parts and state intact. | Edit scope, context tokens, token/time cost, regressions. |
| Visual repair | Seed known unintended clipping, overlap, misalignment, spacing or contrast defects. | Detection, false positives, localization and verified repair. |
| Functional repair | Seed broken actions, invalid form handling, missing state transitions or navigation failures. | Detection, correct diagnosis and successful re-test. |
| Accessibility and localization | Include keyboard/focus/semantics, text resizing, long translations and differing text directions. | Objective checks, preserved behavior, accessibility gaps. |

For all tasks, disclose the exact brief, fixtures, mock services or data, target viewports, interaction paths, acceptance assertions, intentionally permitted overlaps/deviations, and evaluation conditions.

## 4. Proposed measurement protocol

1. Define equivalent briefs and a common quality/acceptance rubric before comparing outputs.
2. Pin each competitor version, dependency set, model/provider, tokenizer, model parameters and tool configuration. Record prompts, initial artifacts, UI catalog/component availability and access permissions.
3. Run generation, execution, diagnosis, correction and independent final verification under comparable resource limits. Record failures instead of discarding them.
4. Where possible, run multiple independent repetitions across representative text-only and multimodal models. Report variability, not only the best run.
5. Track the whole cycle. Distinguish first-generation quality, repair behavior and final accepted result.
6. Separate the results for text-only verification from results that use optional screenshots or visual AI. Do not count manually fixed output as an autonomous AI success.
7. Evaluate changes against unchanged requirements and previously working behavior; include regression tests.
8. Keep test cases and raw outputs versioned, with reproducible procedures. Record differences in platform constraints and availability transparently.

## 5. Metrics

The canonical measurement IDs are MET-01 through MET-12 in [01_PRODUCT_REQUIREMENTS.md](01_PRODUCT_REQUIREMENTS.md). In addition to their definitions, the following accounting approach is proposed.

### 5.1 Total token and context cost

For each run, total tokens are the sum of input and output tokens of all relevant model calls, using the tokenizer of each model. Include:

- initial user request and system instructions;
- language/SDK documentation or component contracts actually placed into context;
- repeated or cached context, reported separately when billing or inference optimizations differ;
- tool outputs, text snapshots and structured diagnostic feedback delivered to the model;
- verification, repair and follow-up prompts and responses;
- hidden/reasoning or image-input tokens when the provider reports them (otherwise disclose the limitation).

Report raw prompt and output counts separately, plus full-cycle total. Directly measure rather than inferring tokens from characters or source lines. Where provider-reported tokens, cache discounts or image accounting make results non-equivalent, disclose this and report cost separately. If models differ, comparisons should be per-model as well as aggregate.

Proposed normalized indicators:

- total token cost per successfully verified task (including failed attempts in the accounting);
- time per successfully verified task;
- success rate at an agreed token/time budget.

These are proposed indicators, not selected thresholds.

### 5.2 Correctness, diagnostics and quality

- Record syntax/structure validity separately from the presence of a rendered UI.
- Assess complete functional compliance and observable state changes.
- Check objectively verifiable visual rules (unintended overlap, clipping, overflow, contrast, alignment or defined layout constraints) at specified viewports/states.
- Record confirmed defect counts and severity. For injected defects, record true detections, misses and false positives.
- Check localization of diagnostics, whether repairs target the responsible elements, and whether the fix creates regressions.
- Where subjective visual quality or user experience is assessed, use a clear rubric and independent or blinded reviewers where practical. Do not treat an LLM judgment as proof of aesthetic correctness.
- Record unverified requirements explicitly.

### 5.3 Runtime and maintainability

Measure load/render time, update latency, responsiveness to interaction and resource consumption under comparable conditions. Record the scope of change, repeated source/context, unchanged-intent preservation and regressions. Include responsiveness, accessibility, customization and scale.

## 6. Isolate the value of proposed capabilities

When a prototype exists, consider equivalent ablation comparisons:

- compact format versus a conventional description;
- high-quality defaults versus explicit styling;
- structured post-render information versus source-only context;
- automated diagnostics and targeted repair versus manual/whole-page regeneration or existing agents;
- full closed loop versus individual capability subsets.

These comparisons can test whether the new language itself is justified or whether a structured inspection/verification layer added to an established stack would supply comparable value at lower cost. The exact experimental system is to be defined after requirements and architecture discussions.

## 7. Evidence standard and next decision

Define quantitative acceptance thresholds from baseline measurements, not arbitrary claims. Require equivalent or better final functionality, design quality, accessibility and reliability before interpreting token/time savings as a successful outcome.

Current status:

- No SOLUI implementation or benchmark exists in this project snapshot.
- Previously reported competitor figures are documented in [03_COMPETITIVE_RESEARCH.md](03_COMPETITIVE_RESEARCH.md); they do not establish SOLUI's performance.
- The owner still needs to approve an MVP scope, an architecture, test suite, model set and target thresholds.
