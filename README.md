# SOLUI

**BLACK-SON — AI-first UI Language & Runtime**  
Project owner: Tornike Shavishvili  
Handoff snapshot: 2026-12-26  
Status: requirements and preliminary competitive research completed; architecture not decided; implementation not started.

## What we are building

SOLUI is a language for describing user interfaces, together with its own execution environment. It is designed primarily for AI rather than adapted from a language originally optimized for human developers.

Our goal is to let AI produce, inspect, verify, debug and safely modify complete modern interactive UIs with minimal total token consumption. A text-only model should be able to reason about objectively measurable properties of the real rendered interface without being required to interpret screenshots. High-quality Material Design principles should apply by default, while custom designs remain possible.

The principal research hypothesis is that combining the strongest features of existing AI-oriented UI languages, design systems, inspection tools and verification workflows—and improving their interaction—can reduce the full development-cycle cost while maintaining or improving final quality. This is a proposed advantage, not a demonstrated result.

## Read in this order

| File | Purpose |
|---|---|
| [AGENTS.md](AGENTS.md) | Instructions for agents working in this folder; current work boundary. |
| [01_PRODUCT_REQUIREMENTS.md](docs/01_PRODUCT_REQUIREMENTS.md) | Full specification: 99 unique goal, requirement and measurement IDs. |
| [02_REQUIREMENTS_CHECKLIST.md](docs/02_REQUIREMENTS_CHECKLIST.md) | The owner's agreed 25 high-level requirements and mapping to the detailed specification. |
| [03_COMPETITIVE_RESEARCH.md](docs/03_COMPETITIVE_RESEARCH.md) | Original research translated and consolidated; competitors, prior work, reported results, limitations, potential differentiation and primary sources. |
| [04_COMPETITIVE_MATRIX.md](docs/04_COMPETITIVE_MATRIX.md) | All 25 requirements evaluated against six direct competitors, including justifications and evidence links. |
| [05_EVALUATION_PLAN.md](docs/05_EVALUATION_PLAN.md) | Proposed research and benchmarking plan; not a completed benchmark. |
| [06_PROJECT_STATE_AND_DECISIONS.md](docs/06_PROJECT_STATE_AND_DECISIONS.md) | Decisions made, project history, assumptions, unresolved questions and next steps. |

## Start with Codex

Open this directory as the Codex workspace. Use the following starter prompt:

> Read AGENTS.md, README.md and all documents in docs/. Understand the project as a whole, preserve the requirements and evidence limitations, and identify ambiguities or potential contradictions. Present a short critical assessment and a proposed plan for the architecture discussion. Do not implement code or select a final architecture, language syntax or technology stack until we agree on them.

This is an English handoff of the accumulated project discussion and three Georgian v1.0 research/specification documents. The additional checklist mapping, evaluation organization and agent workflow are documentation aids, not approved implementation decisions. All original requirement IDs, matrix assessments and important reported benchmarks are retained. No source code, patent conclusion or SOLUI test results are included.
