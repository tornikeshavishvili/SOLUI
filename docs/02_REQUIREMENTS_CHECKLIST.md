# SOLUI — 25 High-Level Requirements

**Baseline:** User discussion, 2026-12-26  
**Status:** Product targets, not implemented features.

The following is the simple, consolidated checklist used in the competitive matrix. The detailed requirements and measurement definitions in [01_PRODUCT_REQUIREMENTS.md](01_PRODUCT_REQUIREMENTS.md) are the authoritative specification; the mappings below are an aid for traceability and do not replace its finer requirements.

| No. | Requirement | Detailed groups / IDs |
|---:|---|---|
| 1 | A UI language specifically optimized for AI. | G-01–02, LANG-01–04 |
| 2 | An execution environment for the language itself. | RUN, AI-04 |
| 3 | Maximum practical reduction in token consumption. | G-01, LANG-02, AI-01–02, MET-01–02 |
| 4 | Compact, unambiguous AI-facing syntax that supports pre-render visual reasoning. | LANG-02–05 |
| 5 | Material Design principles by default. | DES-01 |
| 6 | Modern, high-quality design without extra styling. | DES-02–04, DES-08 |
| 7 | Full visual and functional customization. | G-08, G-10, DES-10, CUS, FUN |
| 8 | Creation of fully interactive interfaces. | FUN |
| 9 | Automatic responsiveness. | DES-05, VAL-03 |
| 10 | Accessibility standards support. | DES-07, VAL-05 |
| 11 | Creation and reuse of components. | LANG-06–07, CUS-04 |
| 12 | Partial changes without full regeneration. | LANG-08–09, AI-02–03, RUN-12 |
| 13 | Structured textual representation of the actually realized UI. | AI-04–07, RUN-13 |
| 14 | Automatic detection of visual and functional errors. | VAL-02–07 |
| 15 | Precise, compact descriptions of errors for AI. | AI-06–07, AI-09, VAL-08, VAL-11–12 |
| 16 | Targeted error correction and re-verification. | LANG-08–09, VAL-09–10 |
| 17 | Preserve working functionality and design during changes. | AI-03, VAL-13, RUN-12, MET-10 |
| 18 | Full operation with AI models that have no image-understanding capability. | AI-04–07, VAL |
| 19 | Independence from a particular AI model or provider. | G-12, AI-08, RUN-11 |
| 20 | Execution of generated UIs without mandatory AI involvement. | RUN-10 |
| 21 | High performance, stability and security. | RUN-01–03, RUN-08–09, MET-09 |
| 22 | Scalability and extensibility. | RUN-04–05, LANG-11–12 |
| 23 | Integration with existing technologies. | FUN-08, RUN-07 |
| 24 | Initial support for the web platform. | RUN-06 |
| 25 | Minimize tokens, elapsed time and errors across the entire development cycle. | G-01–07, AI-01–03, MET |

## Governing condition

Token savings must not sacrifice interface quality, functionality, accessibility, reliability or freedom of design.

## Research emphasis

Requirements 13–18 and 25 are the strongest proposed differentiation focus: an AI-native, closed-loop process that gives text-only models a faithful, compact textual understanding of actual rendered UIs; detects objectively measurable problems; enables targeted corrections; and verifies the outcome while controlling regressions.

Individual analogous capabilities already exist. The currently investigated competitors have not been confirmed to satisfy all 25 requirements fully in one system. This is not proof of global uniqueness or performance superiority.
