# Compact languages for SOLUI integrations

Research for owner requirements 3, 5, 19, 20, 23, 24, and 25. Checked December 29, 2026. A language for SOLUI integration code needs to support browser modules and their DOM and npm dependencies. Server-only code can be evaluated independently.

## Recommendation

Keep JavaScript for general SOLUI integration code. The first candidate for a Node-only pilot is TL. Ion is worth evaluating on typed logic that has limited contact with browser APIs. Tel is the strongest browser-capable AI-native candidate we ran on the actual starter, and its catalog adapter cost more tokens than concise JavaScript.

The most promising browser experiment is generating the adapter from the service, proxy operation and response mapping already visible to SOLUI. The catalog currently spells out the same operation across the SOLUI declaration, proxy contract and host module. A declarative binding could eliminate that duplication for conventional APIs. Keep existing JavaScript interop available for custom libraries and behavior. This is a proposal for architecture review.

## Local proof

We compared the shipped catalog search adapter with concise handwritten JavaScript and three equivalent translations. Every version sent the same request and abort signal to a local HTTP server. All four cases passed for each version: match, empty result, upstream failure, and malformed response. Browser checks replayed the starter's actual scenario covering error recovery, results, the empty-result dialog, and dismissal with both OK and Escape.

| Candidate | `o200k_base` tokens | `cl100k_base` tokens | Browser result |
| --- | ---: | ---: | --- |
| Shipped JavaScript | 128 | 127 | Chromium, Firefox, WebKit passed |
| Concise JavaScript | 122 | 121 | Chromium, Firefox, WebKit passed |
| CoffeeScript 2.7.1 | 116 | 115 | Chromium, Firefox, WebKit passed |
| Tel 0.2.0 | 142 | 141 | Chromium, Firefox, WebKit passed |
| TL 0.1.0 | 107 | 105 | Default runtime failed to bundle for browsers |

TL was 12–13% shorter than concise JavaScript on this task, including its required name dictionary. Tel included a five-token bridge module for browser globals, which allowed its static checker to pass. The benchmark reports TL's core guide separately at 1,720 and 1,700 tokens respectively. The table measures normalized source and required support code. A model was not invoked, so generation, repairs and tokens per verified task remain unmeasured.

The TL compiler injected its runtime into both the catalog adapter and a minimal function returning `42`. esbuild resolved that runtime, then failed on `node:fs`, `node:path`, `node:child_process`, and `node:http`. Removing the unused import from the emitted minimal function made the control bundle pass. The stock catalog output uses runtime helpers, so this control establishes the cause of the failure only. In the same pilot, 0x emitted React for a simple UI and rejected a standalone `javascript` target. [Raw report](../benchmark/results/ai-host-language-pilot.json) · [TL runtime at tested revision](https://github.com/krdanny/tl-lang/blob/c75d15f14748340423c61ab21825cabd1317c0d8/lib/runtime/tl-runtime.js)

## Wider search

Published numbers describe the authors' workloads and comparators.

| Candidate | What the evidence establishes | Fit for SOLUI |
| --- | --- | --- |
| TL | The author reports 41% fewer `o200k` tokens across seven Node projects, including required dictionaries, and 31% fewer against comment-free JS. [Benchmark](https://github.com/krdanny/tl-lang#benchmarks) | Strongest measured Node-only candidate in this pilot. |
| Tel | The author reports 28.9% fewer tokens against TypeScript across six examples. Its separate browser target inlines a runtime. [Documentation and benchmark](https://tel.seanbehan.ca/) | Browser integration passed our test and required 16% more source tokens than concise JS. |
| Ion | The author reports 15% smaller JS source and 31% fewer output tokens in aggregate across three one-turn Claude Sonnet 4 app tasks against TypeScript. The blog task saved 8%. [Benchmarks](https://github.com/robertkarlsson2-design/ION#live-llm-coding-agent-benchmark) | The direct JS emitter compiled and ran a typed increment function at `5d47ee2`. The source bootstrap still reported 30 failures after normalizing Windows line endings. Catalog equivalence and JS interop remain unverified. |
| Myna | Advertises opt-in bounded ES2024 JavaScript and TypeScript output and 46–52% savings against Python. [PyPI 0.7.0](https://pypi.org/project/myna-lang/0.7.0/) | The package and linked repository were unavailable during a local installation attempt. JS savings and browser interop remain unverified. |
| 0x | The paper reports 58% fewer tokens against emitted React and about 44–47% against emitted Svelte/Vue. First-try compilation rose from 1/5 to 5/5 after adding constrained generation and compiler fixes, and reached 7/8 on fresh tasks. [Paper](https://labs.iovstudio.kr/en/papers/0x-lang) | An alternative app DSL. Useful evidence for structured generation. |
| Brass | Author trials on Python comparisons attribute part of the context savings to navigation tooling. A formal compiler and runtime are listed as future work. [Study](https://brass-lang.github.io/brass/ai-token-efficiency-of-brass.html) · [Status](https://github.com/brass-lang/brass) | Useful ideas for scoped context. No JS compiler confirmed. |
| Jac | Its frontend emits JavaScript and supports npm interop through the Jac client. [Plugin](https://docs.jaseci.org/reference/plugins/jac-client/) | Full-stack toolchain extending beyond SOLUI's adapter boundary. |
| Future | JavaScript backend with language runtime and capability model. [Architecture](https://github.com/humolot/future-lang/blob/main/ARCHITECTURE.md) | No comparable AI efficiency measurement found. |
| Compact LLM IR | Direct JavaScript emitter. Its blind Qwen 7B trial reported 5 versus 18 solutions after one repair and roughly five times the tokens per correct solution versus Python. [Blind evaluation](https://github.com/mithatb/compact-llm-ir#the-result-in-one-table) | Direct evidence that shorter code can cost more per accepted change. Results apply to the reported model and tasks. |
| Karn | The project lists JS targets and labels its 76% figure against Python as an estimate. [Project](https://github.com/karn-lang/karn) | Browser interop and equivalent JS measurements remain unverified. |
| ll-lang | Emits TypeScript and reports compression primarily on type declarations against other targets. [Project](https://github.com/Neftedollar/ll-lang) | Candidate for measuring types, with an additional TS build step for browsers. |
| CoffeeScript | Standalone JavaScript compiler. [Reference](https://coffeescript.org/) | Small source reduction in the catalog pilot. |
| ReScript, Squint, Imba | Existing JavaScript-targeting languages with typed interop, Lisp compilation, and integrated DOM tooling respectively. [ReScript](https://www.rescript-lang.org/docs/manual/external/) · [Squint](https://github.com/squint-cljs/squint) · [Imba](https://imba.io/start) | Useful language comparisons. No matched AI workflow savings found. |
| TAYNI, Nova | TAYNI lists native and Wasm targets. Nova's working backend emits C. [TAYNI](https://github.com/NELAIA-AI/tayni#compilation-targets) · [Nova](https://github.com/nv-lang/nova) | Outside the browser JS adapter comparison. |

## Reproduce and extend

From the SOLUI root on Windows, use Node 24 and run the pilot in an isolated directory. The report path must be new.

```powershell
npm ci
npm ci --prefix benchmark
npx playwright install chromium firefox webkit
npm run compile
npm install --prefix .solui/host-language-research --save-exact coffeescript@2.7.1 @codebam/tel@0.2.0 0x-lang@0.1.29 --ignore-scripts --no-audit --no-fund
git clone https://github.com/krdanny/tl-lang .solui/host-language-research/tl-lang
git -C .solui/host-language-research/tl-lang checkout c75d15f14748340423c61ab21825cabd1317c0d8
node benchmark/ai-host-language-pilot.mjs .solui/host-language-research .solui/host-language-pilot-report.json
```

For a migration decision, compare equivalent OpenAI Codex tasks on the catalog, a library or DOM integration, and a server-side task. Include implementation, a follow-up edit, and a repair against identical verification checks. Report first-pass success, total tokens per verified task, remediation effort and regressions. Measure one-time guides separately from active work. The production language choice remains open until that evidence justifies switching.
