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

The runner writes provider token usage, defect reports, model artifacts, runtime versions, and model and compiler fingerprints under .solui. A run passes when it creates the screen, then completes the requested revision and passes the browser checks again. The runner rotates the stack order between seeds and retains only the latest artifact and feedback for a retry. Transport failures remain in the success-rate denominator. The metrics command reports observed token counts and withholds tokens per verified task for groups with missing usage. Elapsed time covers each run's model calls, builds and browser checks. Model loading and authored-reference preflight run outside this interval. These local timings can vary with other machine activity.

~~~sh
node dist/cli.js metrics .solui/paired-example/runs.json
~~~

The current protocol checks semantic roles, empty submission, two keyboard saves, literal rendering, layout at 360 and 1,200 pixels, and automated accessibility. A hand-authored reference for each stack passes the same checks before model runs begin. The model receives neither the reference source nor its result.

The integration test also bundles a real React component as a SOLUI host module. It verifies that the component updates declared SOLUI state and unmounts when its owning row is removed.

Set SOLUI_BENCH_TASK to repair to run the clipping-repair task. The runner introduces the same visual defect in each reference app and verifies that clipping is the only failing check. The model receives the recorded diagnostics and an affected source excerpt. All three stacks use the same exact-substring patch contract, and the runner repeats the full checks after every accepted patch.

Set SOLUI_BENCH_TASK to functional to repair a form action that leaves the status empty. The same browser checks protect layout, keyboard interaction and literal rendering after repair.

The v9 functional trial supplies a concrete guarded patch for each stack. SOLUI derives its proposal using a browser echo assertion and an action source trace. The baseline fixture supplies equivalent targeted patches. This trial measures applying and verifying a diagnostic proposal. The earlier v7 and v8 runs tested repair with less guidance.

## Multi-page booking

Set SOLUI_BENCH_TASK to booking for the appointment task. The runner verifies each authored reference before testing model output. It checks two routes, keyboard navigation and form submission, rejection of invalid inputs, exact email on the receipt, retained form values, layout at both widths and automated accessibility. It records checks that require manual accessibility review separately.

After a successful build, the model receives a one-line wording change. The harness applies the same exact-substring JSON patch contract for every stack and repeats the original browser checks. It retains the accepted artifact and gives the model the two descriptions for this edit. The protocol allows up to five model calls and 3,000 output tokens per call. The v11 trial sets SOLUI_BENCH_GUIDE to focused to test an expanded task-specific SOLUI guide. Native and React instructions and the browser rubric stay the same between v10 and v11.

The Qwen v10 cohort completed none of the nine runs. SOLUI retried duplicate IDs. Native builds encountered truncated JSON, navigation or contrast failures. React + MUI builds encountered navigation and layout failures. Since none passed, this cohort cannot establish savings at equivalent quality. [Per-run evidence](results/qwen35-4b-booking-v10.runs.json) · [Configuration](results/qwen35-4b-booking-v10.metadata.json)

All 18 v11 runs failed across the two model cohorts. The focused guide changed Qwen's SOLUI failure from reused IDs to invalid declarations. Gemma's SOLUI attempts failed on declarations, state binding or form field references. Some React retries received only the esbuild error count. [Qwen v11 runs](results/qwen35-4b-booking-v11.runs.json) · [Qwen v11 configuration](results/qwen35-4b-booking-v11.metadata.json) · [Gemma v11 runs](results/gemma4-e2b-booking-v11.runs.json) · [Gemma v11 configuration](results/gemma4-e2b-booking-v11.metadata.json)

V12 tested one seed per model and stack with a more explicit SOLUI guide, actionable compiler and bundler diagnostics, visible truncation feedback and varied retry seeds. All six runs failed. SOLUI's attempts repeated an invalid declaration. The native and React attempts failed on incomplete output or syntax errors. All authored references passed the automated browser rubric. The collected booking runs provide failure evidence and no quality-matched token comparison. [Qwen v12 runs](results/qwen35-4b-booking-v12.runs.json) · [Qwen v12 configuration](results/qwen35-4b-booking-v12.metadata.json) · [Gemma v12 runs](results/gemma4-e2b-booking-v12.runs.json) · [Gemma v12 configuration](results/gemma4-e2b-booking-v12.metadata.json)

## Runtime scale

The runtime benchmark measures build preparation, browser load, collection mutation and bundle size on generated tables. It checks row identity and the displayed result after every update.

~~~sh
node benchmark/runtime.mjs 200 1000 5000
~~~

In the recorded local Chromium run, the 5,000-row catalogue had a median browser load of 66.84 ms and a median update of 3 ms. The observed p95 values were 106.60 ms over ten loads and 4.70 ms over 25 updates. The uncompressed browser assets totaled 371,281 bytes. [Runtime samples summary](results/runtime-catalogue.json)

Set SOLUI_BENCH_ENGINE to chromium, firefox or webkit to reproduce the 10,000-row measurements. Each run checks display and DOM identity across 25 updates. Load ends when the last row is attached. Update measures synchronous DOM work. Figures include ten loads per browser and describe one local catalogue workload. The browser assets total 662,557 uncompressed bytes at this size.

| Browser | Median load | p95 load | Median update | p95 update |
|---|---:|---:|---:|---:|
| [Chromium](results/runtime-catalogue-10000-chromium.json) | 125.75 ms | 197.85 ms | 6.60 ms | 12 ms |
| [Firefox](results/runtime-catalogue-10000-firefox.json) | 150.23 ms | 426.07 ms | 8 ms | 12 ms |
| [WebKit](results/runtime-catalogue-10000-webkit.json) | 324.60 ms | 414.49 ms | 7 ms | 8 ms |

## Pilot results

The earlier protocols used fixed IDs. Some failures came from model output that called equivalent elements by different IDs. The current protocol addresses that bias using roles and labels. Results from different protocols remain separate.

| Model and protocol | SOLUI | Native HTML/CSS/JS | React + MUI |
|---|---:|---:|---:|
| Qwen3.5-4B Q4_K_M, v1 | 0/3 | 2/3 | — |
| Qwen3.5-4B Q4_K_M, v2 | 0/3 | 1/3 | — |
| Gemma4-E2B local GGUF, v2 | 0/3 | 0/3 | — |
| Qwen3.5-4B Q4_K_M, v3 | 1/3 | 0/3 | 0/3 |
| Qwen3.5-4B Q4_K_M, v4, first seed only | 1/1 | 1/1 | 0/1 |
| Qwen3.5-4B Q4_K_M, v7 | 3/3 | 1/3 | 0/3 |
| Gemma4-E2B local GGUF, v7 | 1/3 | 0/3 | 0/3 |

The successful SOLUI v3 run took 1,238 model tokens and 2.846 seconds. Including two failed attempts, SOLUI used 9,872 tokens and 17.750 seconds for one verified completion. The failed native and React/MUI groups used 62,729 and 52,122 tokens respectively. The v3 trial has no successful baseline for a savings calculation.

The v4 run stopped when the inference server rejected a later request. The first matched seed used 1,150 tokens for SOLUI and 10,601 for native HTML/CSS/JS. Treat this as one matched observation. The revised runner bounds retry context and records transport failures.

The Qwen v7 generation and revision cohort used 4,093 tokens and 10.865 seconds for three verified SOLUI runs. Native HTML/CSS/JS used 47,337 tokens and 202.487 seconds for one verified run, including its failed attempts. React + MUI used 29,200 tokens and 138.814 seconds without a verified completion. This comparison covers one task and one local model configuration.

Gemma used 8,094 tokens and 10.583 seconds for one verified SOLUI completion after counting failures. Neither baseline completed a run. Evidence for functional repair is tabulated below.

## Seeded clipping repair

| Model and protocol | SOLUI completed / tokens | Native completed / tokens | React + MUI completed / tokens |
|---|---:|---:|---:|
| Qwen3.5-4B Q4_K_M, v5 | 0/3 / 3,681 | 0/3 / 3,678 | 0/3 / 4,319 |
| Qwen3.5-4B Q4_K_M, v6 | 0/3 / 5,280 | 3/3 / 684 | 3/3 / 732 |
| Gemma4-E2B local GGUF, v6 | 3/3 / 696 | 3/3 / 3,060 | 1/3 / 5,676 |
| Qwen3.5-4B Q4_K_M, v7 | 3/3 / 741 | 3/3 / 729 | 3/3 / 783 |
| Gemma4-E2B local GGUF, v7 | 3/3 / 777 | 3/3 / 789 | 3/3 / 1,938 |

The v6 diagnostic gave measured widths and computed overflow rules. Qwen kept changing the SOLUI width while preserving the property that prevented wrapping. In v7 the runner explains the controlling property in each stack. All 18 repairs passed. Across the six repairs per stack, SOLUI and native HTML/CSS/JS each used 1,518 tokens. React + MUI used 2,721. Native HTML/CSS/JS was faster than SOLUI in both local cohorts. This task establishes verified repair parity on tokens with native tools and an observed token advantage over the React baseline.

## Seeded form repair

| Model and protocol | SOLUI completed / tokens | Native completed / tokens | React + MUI completed / tokens |
|---|---:|---:|---:|
| Qwen3.5-4B Q4_K_M, v7 | 0/3 / 3,363 | 0/3 / 5,521 | 0/3 / 3,207 |
| Gemma4-E2B local GGUF, v7 | 0/3 / 3,213 | 0/3 / 4,398 | 0/3 / 3,261 |
| Qwen3.5-4B Q4_K_M, v8 | 0/3 / 3,633 | 3/3 / 1,343 | 0/3 / 3,573 |
| Gemma4-E2B local GGUF, v8 | 0/3 / 3,468 | 3/3 / 1,674 | 0/3 / 3,441 |
| Qwen3.5-4B Q4_K_M, v9 | 3/3 / 684 | 3/3 / 714 | 3/3 / 684 |
| Gemma4-E2B local GGUF, v9 | 3/3 / 681 | 3/3 / 747 | 3/3 / 720 |

The v8 prompt distinguishes between assigning a literal and reading a form field. Neither model used SOLUI's field reference successfully. All 18 v9 runs passed with concrete proposals. SOLUI derived its proposal from the failed echo assertion and action trace, while the baseline fixtures supplied equivalent localized proposals. This verifies the proposal-assisted workflow. SOLUI used slightly fewer tokens and took longer than the native baseline for both models in this trial.
