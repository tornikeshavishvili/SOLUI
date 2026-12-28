# SOLUI context review

A recorded request in the long SOLUI thread carried 281,361 input tokens, including 280,172 cached tokens. The segment after the preceding compaction recorded about 987 KB of tool output and 13 KB of user messages. These log sizes describe what accumulated in that segment. They do not assign every token in the live context to a source.

Across seven isolated authoring and revision comparisons, the measured common Codex input averaged about 13,600 tokens per work turn. This common input appeared in all three app tasks and both sides of the SOLUI and native comparison. That explains much of the difference between estimated project savings and raw Codex savings. [Matched workflow evidence](../benchmark/results/codex-workflow-matched-summary.json)

## Project structure

The four example SOLUI source files together occupy 8,540 UTF‑8 bytes. The eight files in the onboarding reading order total 80,523 bytes. The benchmark archive contains 10.7 MB of tracked evidence. These are file sizes, not token counts. Only material read into a request or returned by a tool contributes to the model context.

The existing source lookup returned 176–185 bytes for individual declarations in three apps. One-view, one-element plan rows used 350–463 bytes in the same sampled tasks. Full default plan JSON used 6,342–33,167 bytes. The verification summary reduced the three measured release reports by about 80% in bytes. Use the detailed artifacts for the failures or comparisons the task calls for. [File and command measurements](../benchmark/results/context-structure-study.json)

## Controlled model comparison

GPT‑6.2 Sol answered the same Workboard question in three isolated fresh turns. Each variant reported the same expected `boardTitle` box at a 390 CSS-pixel viewport. The model returned the exact box in every run.

| Representation | Report bytes | Raw input tokens | Output tokens |
| --- | ---: | ---: | ---: |
| Full plan JSON | 33,167 | 22,428 | 23 |
| Full plan rows | 14,682 | 19,775 | 23 |
| Rows scoped to one element and viewport | 380 | 13,795 | 23 |

The scoped report saved 8,633 raw input tokens, or 38.5%, on this question. All measurements include the common instructions for a fresh Codex turn. This experiment checks a targeted geometry lookup. A task that needs sibling geometry, breakpoints or dynamic state needs a matching scope. [Model measurements](../benchmark/results/context-structure-token-comparison.json)

## Practical changes

- Start targeted edits with the element's `source` lookup and the relevant `guide` topic. Request a plan for the element, relationship and viewport involved.
- Keep full verification evidence in local report files. Start with `verify --summary --report <path>` and read the relevant findings when a check fails.
- Search source and tests by default. Query `benchmark/results/` for specific evidence with structured filters and bounded output.
- Start a fresh thread at a milestone boundary with the current commit, acceptance state and links to supporting evidence. Read the applicable design and language sections for the new task.

The measured example sources are already small. These results favor scoping the information sent to the model as the first change. The language's existing module support can still organize larger apps around their application features. [Module and planning commands](09_LANGUAGE.md)
