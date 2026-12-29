# Agent instructions — SOLUI

## Project purpose and reading order

Before your first edit in a fresh task, complete the [AI onboarding](docs/16_AI_ONBOARDING.md). Read the required files in its checklist and identify the source, runtime boundary, and verification command for the work. Repeat the checklist when working from a different SOLUI version or project.

For architecture or benchmark changes, also read the original research baseline:

1. `docs/03_COMPETITIVE_RESEARCH.md`
2. `docs/04_COMPETITIVE_MATRIX.md`
3. `docs/05_EVALUATION_PLAN.md`

SOLUI is an AI-first UI description language **and** its execution environment. The target is maximum efficiency of the full process from a user request to a verified working interface, not merely a shorter source language.

## Current work gate

Requirements and high-level competitor research remain the baseline. D-015 establishes HTML, CSS and JavaScript as the compiler targets. D-016 authorizes the first vertical slice under delegated authority. See the decision log and prototype guide for the scope of that work.

D-020 authorizes revising the architecture and language for full-cycle AI efficiency and pre-render visual reasoning. Carry out that work end to end and record the choices for the owner's architecture review. See `docs/13_AI_NATIVE_LAYOUT.md` for the current evidence and acceptance criteria.

- First establish shared understanding of the requirements and research. Identify missing information, ambiguity, trade-offs, contradictions and unrealistic assumptions.
- Discuss and compare architecture options without assuming a final solution.
- Obtain the owner's agreement before committing to a final architecture, syntax, technology stack or MVP scope. Carry out implementation within the scope the owner authorizes.
- Do not silently narrow the project to a chatbot component protocol, a static design tool, a markup abbreviation, or a one-shot HTML generator.

## Non-negotiable product direction

- Optimize total token and context cost across generation, inspection, verification, debugging and revision—not just output length.
- Produce complete interactive web UIs, with high-quality Material Design principles by default and comprehensive customization. Do not copy a specific Google product's UI.
- Give text-only AI structured information about the **actual rendered interface** and measurable problems. A source tree alone is not enough.
- Enable targeted fixes and re-verification, protecting unchanged requirements and working behavior.
- Preserve expressiveness, functional and visual quality, accessibility, security and reliability.
- Keep AI generation model/provider-independent and let already-built UIs execute without mandatory AI calls, except deliberately AI-dependent features.
- Be transparent about problems that are not automatically or objectively verifiable. Do not equate syntactic validity with visual, functional or semantic correctness.

## Research, quality and evidence

- Be critical. Do not agree merely to please the owner.
- Distinguish agreed requirements, proposals, assumptions, documented facts and measured outcomes.
- The competitive matrix is a dated desk-research assessment, not a verified feature audit. Unknown does not mean absent.
- Support comparative claims with the version-pinned evidence in `benchmark/README.md` and the release criteria in `docs/08_VERIFICATION_MATRIX.md`. Keep each claim within the scope of its tested tasks, models and quality checks.
- For comparisons, identify exact versions, models, tokenizers, conditions and equivalence of tasks. Recheck current public documentation when needed.
- Compare against strong established approaches, not only deliberately weak or verbose baselines. Measure full-cycle tokens/time, successful completion, visual and functional defects, repair iterations, regressions and performance.
- Treat contributors' reported metrics as claims until independently reproduced. Do not mistake lines of code for model tokens.
- When a check fails, first verify your own inputs, commands, environment, and assumptions. Correct any mistakes and rerun the check. Use a minimal reproduction before attributing a failure to an external dependency when the cause is uncertain.
- If an existing system can achieve the same results at lower cost, say so and reassess the need for a new language.

## Collaboration and record keeping

- Use English for project documentation, specifications and source code. Keep communication with the owner clear, concise, professional and candid; respond in the language requested by the owner.
- Keep implementations simple and reuse existing tools. Record significant design choices for the architecture review, where the owner will decide what to optimize.
- Preserve requirement IDs and trace changes to them. Record approved changes, assumptions and unresolved questions in `docs/06_PROJECT_STATE_AND_DECISIONS.md` or a clearly named subsequent decision record.
- Propose modifications to the agreed requirements rather than silently removing them. Separate proposals from accepted decisions.
- When implementation is authorized, add reproducible tests, verify the actual rendered behavior, report failures honestly and document material trade-offs. Do not mark incomplete or untested work as complete.
- Keep proprietary material and credentials private; never publish or share the project without authorization.

The owner may revise these instructions. If a later explicit instruction changes the work gate or a requirement, record the change and follow the new decision.
