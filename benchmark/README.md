# Paired model evaluation

The runner measures a text-only model building a Preferences app and revising its description after browser verification. It tests SOLUI, native HTML/CSS/JavaScript, and React with Material UI on the same brief and browser checks. It includes failed attempts in the token and time totals.

## Reproduce

Use Node 24, Playwright Chromium, a llama-server executable and a compatible GGUF model. Set SOLUI_BENCH_DEVICE to a device listed by llama-server when the default Vulkan1 does not apply.

~~~sh
npm ci
npm ci --prefix benchmark
npx playwright install chromium
npm run compile
node benchmark/paired.mjs /path/to/llama-server /path/to/model.gguf model-label 3
~~~

The runner writes provider token usage, defect reports, model artifacts, runtime versions, and model and compiler fingerprints under .solui. A run passes when it creates the screen, then completes the requested revision and passes the browser checks again. The runner rotates the order of stacks between seeds. Read the totals with the metrics command.

~~~sh
node dist/cli.js metrics .solui/paired-example/runs.json
~~~

The current protocol checks semantic roles, empty submission, two keyboard saves, literal rendering, layout at 360 and 1,200 pixels, and automated accessibility. A hand-authored reference for each stack passes the same checks before model runs begin. The model receives neither the reference source nor its result.

Set SOLUI_BENCH_TASK to repair to run the clipping-repair task. The runner introduces the same visual defect in each reference app and verifies that clipping is the only failing check. The model receives the recorded diagnostics and an affected source excerpt. All three stacks use the same exact-substring patch contract, and the runner repeats the full checks after every accepted patch.

## Pilot results

The earlier protocols used fixed IDs. Some failures came from model output that called equivalent elements by different IDs. The current protocol addresses that bias using roles and labels. Results from different protocols remain separate.

| Model and protocol | SOLUI | Native HTML/CSS/JS | React + MUI |
|---|---:|---:|---:|
| Qwen3.5-4B Q4_K_M, v1 | 0/3 | 2/3 | — |
| Qwen3.5-4B Q4_K_M, v2 | 0/3 | 1/3 | — |
| Gemma4-E2B local GGUF, v2 | 0/3 | 0/3 | — |
| Qwen3.5-4B Q4_K_M, v3 | 1/3 | 0/3 | 0/3 |

The successful SOLUI v3 run took 1,238 model tokens and 2.846 seconds. Including two failed attempts, SOLUI used 9,872 tokens and 17.750 seconds for one verified completion. The failed native and React/MUI groups used 62,729 and 52,122 tokens respectively. The v3 trial has no successful baseline for a savings calculation.
