# Paired model evaluation

The runner measures a text-only model building a Preferences app and revising its description after browser verification. It tests SOLUI, native HTML/CSS/JavaScript, and React with Material UI on the same brief and browser checks. It includes failed attempts in the token and time totals.

## Reproduce

Use Node 24, Playwright Chromium, a llama-server executable and a compatible GGUF model. Set SOLUI_BENCH_DEVICE to a device listed by llama-server when the default Vulkan1 does not apply.

~~~sh
npm ci
npm ci --prefix benchmark
npx playwright install chromium
npm run compile
node --test benchmark/integration.test.mjs
node benchmark/paired.mjs /path/to/llama-server /path/to/model.gguf model-label 3
~~~

The runner writes provider token usage, defect reports, model artifacts, runtime versions, and model and compiler fingerprints under .solui. A run passes when it creates the screen, then completes the requested revision and passes the browser checks again. The runner rotates the stack order between seeds and retains only the latest artifact and feedback for a retry. Transport errors remain in the run records. Read the totals with the metrics command.

~~~sh
node dist/cli.js metrics .solui/paired-example/runs.json
~~~

The current protocol checks semantic roles, empty submission, two keyboard saves, literal rendering, layout at 360 and 1,200 pixels, and automated accessibility. A hand-authored reference for each stack passes the same checks before model runs begin. The model receives neither the reference source nor its result.

The integration test also bundles a real React component as a SOLUI host module. It verifies that the component updates declared SOLUI state and unmounts when its owning row is removed.

Set SOLUI_BENCH_TASK to repair to run the clipping-repair task. The runner introduces the same visual defect in each reference app and verifies that clipping is the only failing check. The model receives the recorded diagnostics and an affected source excerpt. All three stacks use the same exact-substring patch contract, and the runner repeats the full checks after every accepted patch.

The runtime benchmark measures build preparation, browser load, collection mutation and bundle size on generated tables. It checks row identity and the displayed result after every update.

~~~sh
node benchmark/runtime.mjs 200 1000 5000
~~~

In the recorded local Chromium run, the 5,000-row catalogue had a median browser load of 66.84 ms and a median update of 3 ms. The observed p95 values were 106.60 ms over ten loads and 4.70 ms over 25 updates. The uncompressed browser assets totaled 371,281 bytes. [Runtime samples summary](results/runtime-catalogue.json)

## Pilot results

The earlier protocols used fixed IDs. Some failures came from model output that called equivalent elements by different IDs. The current protocol addresses that bias using roles and labels. Results from different protocols remain separate.

| Model and protocol | SOLUI | Native HTML/CSS/JS | React + MUI |
|---|---:|---:|---:|
| Qwen3.5-4B Q4_K_M, v1 | 0/3 | 2/3 | — |
| Qwen3.5-4B Q4_K_M, v2 | 0/3 | 1/3 | — |
| Gemma4-E2B local GGUF, v2 | 0/3 | 0/3 | — |
| Qwen3.5-4B Q4_K_M, v3 | 1/3 | 0/3 | 0/3 |
| Qwen3.5-4B Q4_K_M, v4, first seed only | 1/1 | 1/1 | 0/1 |

The successful SOLUI v3 run took 1,238 model tokens and 2.846 seconds. Including two failed attempts, SOLUI used 9,872 tokens and 17.750 seconds for one verified completion. The failed native and React/MUI groups used 62,729 and 52,122 tokens respectively. The v3 trial has no successful baseline for a savings calculation.

The v4 run stopped when the inference server rejected a later request. The first matched seed used 1,150 tokens for SOLUI and 10,601 for native HTML/CSS/JS. Treat this as one matched observation. The revised runner bounds retry context and records transport failures.

## Seeded clipping repair

| Model and protocol | SOLUI completed / tokens | Native completed / tokens | React + MUI completed / tokens |
|---|---:|---:|---:|
| Qwen3.5-4B Q4_K_M, v5 | 0/3 / 3,681 | 0/3 / 3,678 | 0/3 / 4,319 |
| Qwen3.5-4B Q4_K_M, v6 | 0/3 / 5,280 | 3/3 / 684 | 3/3 / 732 |
| Gemma4-E2B local GGUF, v6 | 3/3 / 696 | 3/3 / 3,060 | 1/3 / 5,676 |
| Qwen3.5-4B Q4_K_M, v7 | 3/3 / 741 | 3/3 / 729 | 3/3 / 783 |
| Gemma4-E2B local GGUF, v7 | 3/3 / 777 | 3/3 / 789 | 3/3 / 1,938 |

The v6 diagnostic gave measured widths and computed overflow rules. Qwen kept changing the SOLUI width while preserving the property that prevented wrapping. In v7 the runner explains the controlling property in each stack. All 18 repairs passed. Across the six repairs per stack, SOLUI and native HTML/CSS/JS each used 1,518 tokens. React + MUI used 2,721. Native HTML/CSS/JS was faster than SOLUI in both local cohorts. This task establishes verified repair parity on tokens with native tools and an observed token advantage over the React baseline.
