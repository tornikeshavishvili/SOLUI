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
node dist/cli.js metrics .solui/paired-example/runs.json --paired
~~~

The paired report keeps the all-attempt totals and lists results matched by seed within the same task, model, tokenizer, protocol and mode. It shows missing partners, failed rounds, repeated defect reports, unresolved manual checks from accepted rounds, and revision token use. New runs record per-round elapsed time. Older artifacts report unavailable timings as null. Matched total tokens and peak input both require complete token records for every pair that passes. A shared automated pass still leaves any recorded manual checks open.

Across the 810 archived trials, 67 of 195 versioned comparisons had matched automated passes with complete token data. SOLUI used both fewer total tokens and a smaller peak input in 47 of those 67 comparisons. Of the 67, 36 have recorded manual follow-ups or incomplete manual-check coverage. Each comparison covers one task, model, tokenizer, protocol, mode and baseline. Iterations of the same task remain distinct experiments. All-attempt totals and completion rates still apply when comparing across stacks.

The Preferences rubric checks semantic roles, empty submission, two keyboard saves, literal rendering, layout at 360 and 1,200 pixels, and automated accessibility. A hand-authored reference for each stack passes the same checks before model runs begin. The model receives the feature brief and stack instructions.

Qwen3.5-9B repeated the legacy Preferences protocol across three seeds. Native HTML/CSS/JS completed one run. SOLUI and React + MUI completed zero. The SOLUI drafts repeated a heading label or placed an extra main element inside the page. The compiler now identifies the quoted token and the unsupported main declaration. [9B runs](results/qwen35-9b-preferences-v7.runs.json) · [Configuration](results/qwen35-9b-preferences-v7.metadata.json)

For Preferences v50, set SOLUI_BENCH_GUIDE to preferences-grammar without setting SOLUI_BENCH_TASK. The SOLUI decoder allows one page, which supplies the main landmark. Every stack can make exact edits to its failed draft. After the first pass, the revision is an exact replacement of the description. V50 keeps the Preferences browser rubric, the five-call budget and the 2,000-token output ceiling per call. [Preferences verification](paired.mjs)

Qwen3.5-9B v50 passed all three SOLUI and all three native runs and their 24 Firefox and WebKit replays. SOLUI used 2,265 tokens versus 4,500 for native HTML/CSS/JS. Peak input was 518 versus 254 tokens. React + MUI completed no runs. Token savings and peak context moved in different directions on this task. [9B runs](results/qwen35-9b-preferences-v50.runs.json) · [Configuration](results/qwen35-9b-preferences-v50.metadata.json) · [Cross-browser replay](results/qwen35-9b-preferences-v50-cross-browser.json)

Gemma 4 E2B v50 passed all three SOLUI runs and their 12 replay views. All six baseline runs failed. Native drafts failed to expose a required, correctly named text box. React + MUI had truncated output, a missing landmark or an undeclared import. The Gemma v50 cohort gives no matched token comparison. [Gemma runs](results/gemma4-e2b-unsloth-preferences-v50.runs.json) · [Configuration](results/gemma4-e2b-unsloth-preferences-v50.metadata.json) · [Cross-browser replay](results/gemma4-e2b-unsloth-preferences-v50-cross-browser.json)

Set SOLUI_BENCH_GUIDE to preferences-compact for v51. Keep the v50 brief, grammar, revision contract and browser checks. Give SOLUI just the page, form action and live-text guidance for the first generation. Give every stack the exact patch instructions when it needs a repair.

V51 reduced the first SOLUI prompt to 187 tokens for Qwen3.5-9B and 191 for Gemma 4 E2B. All six SOLUI drafts failed, frequently reaching the output limit. The failed SOLUI attempts used 39,767 and 49,818 total tokens, respectively. Only one native Qwen run passed. The v51 output preserves all failed attempts. [Qwen runs](results/qwen35-9b-preferences-v51.runs.json) · [Qwen configuration](results/qwen35-9b-preferences-v51.metadata.json) · [Gemma runs](results/gemma4-e2b-unsloth-preferences-v51.runs.json) · [Gemma configuration](results/gemma4-e2b-unsloth-preferences-v51.metadata.json)

Set SOLUI_BENCH_GUIDE to preferences-example for v52. Keep the v51 brief and checks, and give SOLUI one complete example from a different domain. This tests the cost and reliability of a short example against the longer v50 guide and the example-free v51 guide.

Qwen3.5-9B v52 passed all three SOLUI runs for 1,918 tokens versus 2,265 with the v50 guide. The SOLUI peak prompt fell from 518 to 455 tokens. The single matched native trial used 966 SOLUI tokens and 1,407 native tokens, with peak input of 455 and 195. All four accepted artifacts passed their 16 Firefox and WebKit replay views. In the Gemma cohort, duplicate rendered IDs defeated all three SOLUI runs. All six Gemma baseline runs also failed. V50 remains the successful SOLUI protocol for both models. [Qwen runs](results/qwen35-9b-preferences-v52.runs.json) · [Qwen configuration](results/qwen35-9b-preferences-v52.metadata.json) · [Gemma runs](results/gemma4-e2b-unsloth-preferences-v52.runs.json) · [Gemma configuration](results/gemma4-e2b-unsloth-preferences-v52.metadata.json) · [Cross-browser replay](results/preferences-v52-cross-browser.json)

The integration test also bundles a real React component as a SOLUI host module. It verifies that the component updates declared SOLUI state and unmounts when its owning row is removed.

## Default design review

Run `npm run compile` and `node benchmark/review-defaults.mjs` to capture the four release apps with their default theme at phone and desktop widths. The packet under `.solui` covers initial views, invalid input, dialog focus, loading, successful responses and empty results where the app supplies those states. It exercises the real local availability and directory services. The sample manifest records 36 captures with screenshot digests, active landmarks, route fragments, focus, direction and viewport geometry. Both appointment return captures show the Booking form with its retained values. The packet is ready for independent review. [Capture manifest](results/release-default-design-review.json)

Set SOLUI_BENCH_TASK to repair to run the clipping-repair task. The runner introduces the same visual defect in each reference app and verifies that clipping is the only failing check. The model receives the recorded diagnostics and an affected source excerpt. All three stacks use the same exact-substring patch contract, and the runner repeats the full checks after every accepted patch.

Set SOLUI_BENCH_TASK to functional to repair a form action that leaves the status empty. The same browser checks protect layout, keyboard interaction and literal rendering after repair.

The v9 functional trial supplies a concrete guarded patch for each stack. SOLUI derives its proposal using a browser echo assertion and an action source trace. The baseline fixture supplies equivalent targeted patches. This trial measures applying and verifying a diagnostic proposal. The earlier v7 and v8 runs tested repair with less guidance.

Qwen3.5-9B completed all 27 clipping, form and branding trials across the three stacks. Each number below includes all calls for three verified runs under that task's rubric.

| Task | SOLUI tokens | Native HTML/CSS/JS tokens | React + MUI tokens |
| --- | ---: | ---: | ---: |
| Clipping repair v7 | 771 | 738 | 931 |
| Form repair v9 | 684 | 734 | 684 |
| Branding v37 | 780 | 780 | 780 |

Use `node benchmark/replay-preferences.mjs <report.json> <paired-workspace> [...]` to repeat the Preferences checks in Firefox and WebKit. All 76 views passed across 18 repaired artifacts and the one accepted legacy Preferences revision. An initial WebKit probe checked four React views before their main landmark mounted. The replay now waits for the visible landmark before applying the same checks. React + MUI had 24 replay views with unresolved automated accessibility checks. [Clipping trials](results/qwen35-9b-clipping-v7.runs.json) · [Form repair trials](results/qwen35-9b-functional-v9.runs.json) · [Branding trials](results/qwen35-9b-booking-brand-v37.runs.json) · [Cross-browser evidence](results/qwen35-9b-preferences-repair-cross-browser.json)

## Screen-reader voice selection

The Windows workflow retains the NVDA findings and speech trace for Chromium and Firefox, including failed checks when the trace is available. Both hosted sessions passed 22 release announcement checks and recorded that eSpeak failed to initialize because there was no audio device. NVDA then loaded OneCore. Playback and pronunciation require audio evidence. [Windows audio endpoint evidence](results/nvda-hosted-audio-endpoint.json)

The Linux screen-reader workflow retains `voice-routing.json` alongside the speech trace and audio capture. To reproduce the report, pass the extracted session directories containing `findings.json`, `speech.log` and `audio.json`.

~~~sh
node benchmark/orca-voice-routing.mjs /path/to/orca-session
~~~

The [archived report](results/orca-release-voice-routing.json) compares the voice family and Speech Dispatcher language for date labels and live updates. Orca 50.3 with Firefox selected Arabic for the grouped native and SOLUI date labels. It used the default C locale for both native and SOLUI live updates. The audio measurements apply to the full session. Pronunciation requires listening to the recordings.

New Orca artifacts include individual WAV excerpts for the native Arabic date label and live update, and the compiled date label, error and successful update. The clip manifest links the sample offsets to each named check and records the audio signal present in that window. Use the excerpts alongside the original speech log to review pronunciation and language switching.

A local Whisper Small pilot processed the 15 clips without receiving the expected phrases. It returned no text for the silent control, classified all 15 clips as English in automatic mode, and matched zero complete expected phrases in automatic or Arabic-forced mode. The clips include adjacent speech. The pilot leaves pronunciation open and records the model revision, settings and transcripts. [Recognition pilot](results/orca-whisper-pronunciation-pilot.json) · [Model](https://huggingface.co/Systran/faster-whisper-small/tree/536b0662742c02347bc0e980a01041f333bce120)

## Multi-page booking

Set SOLUI_BENCH_TASK to booking for the appointment task. The runner verifies each authored reference before testing model output. It checks two routes, keyboard navigation and form submission, rejection of invalid inputs, exact email on the receipt, retained form values, layout at both widths and automated accessibility. It records checks that require manual accessibility review separately.

After a successful build, the model receives a one-line wording change. The harness applies the same exact-substring JSON patch contract for every stack and repeats the original browser checks. It retains the accepted artifact and gives the model the two descriptions for this edit. The protocol allows up to five model calls and 3,000 output tokens per call. The v11 trial sets SOLUI_BENCH_GUIDE to focused to test an expanded task-specific SOLUI guide. Native and React instructions and the browser rubric stay the same between v10 and v11.

The Qwen v10 cohort completed none of the nine runs. SOLUI retried duplicate IDs. Native builds encountered truncated JSON, navigation or contrast failures. React + MUI builds encountered navigation and layout failures. Since none passed, this cohort cannot establish savings at equivalent quality. [Per-run evidence](results/qwen35-4b-booking-v10.runs.json) · [Configuration](results/qwen35-4b-booking-v10.metadata.json)

All 18 v11 runs failed across the two model cohorts. The focused guide changed Qwen's SOLUI failure from reused IDs to invalid declarations. Gemma's SOLUI attempts failed on declarations, state binding or form field references. Some React retries received only the esbuild error count. [Qwen v11 runs](results/qwen35-4b-booking-v11.runs.json) · [Qwen v11 configuration](results/qwen35-4b-booking-v11.metadata.json) · [Gemma v11 runs](results/gemma4-e2b-booking-v11.runs.json) · [Gemma v11 configuration](results/gemma4-e2b-booking-v11.metadata.json)

V12 tested one seed per model and stack with a more explicit SOLUI guide, actionable compiler and bundler diagnostics, visible truncation feedback and varied retry seeds. All six runs failed. SOLUI's attempts repeated an invalid declaration. The native and React attempts failed on incomplete output or syntax errors. All authored references passed the automated browser rubric. The collected booking runs provide failure evidence and no quality-matched token comparison. [Qwen v12 runs](results/qwen35-4b-booking-v12.runs.json) · [Qwen v12 configuration](results/qwen35-4b-booking-v12.metadata.json) · [Gemma v12 runs](results/gemma4-e2b-booking-v12.runs.json) · [Gemma v12 configuration](results/gemma4-e2b-booking-v12.metadata.json)

Set SOLUI_BENCH_GUIDE to constrained for v13. The adapter uses a grammar for the SOLUI booking subset and fixed JSON schemas for both browser baselines and revision output. Each stack has the same 5,000-token per-call output budget. Qwen completed generation, one compiler-guided repair and the targeted revision in 2,112 tokens and 6.466 seconds. Gemma reached browser validation and failed the exact receipt text assertion. Neither conventional stack completed a run. The trial gives one verified multi-page completion and no matched efficiency result. The grammar and live inference settings are experimental and specific to the benchmark adapter. [llama.cpp grammar support](https://github.com/ggml-org/llama.cpp/blob/a08d6ab72/tools/server/README.md) · [Qwen v13 runs](results/qwen35-4b-booking-v13.runs.json) · [Qwen v13 configuration](results/qwen35-4b-booking-v13.metadata.json) · [Gemma v13 runs](results/gemma4-e2b-booking-v13.runs.json) · [Gemma v13 configuration](results/gemma4-e2b-booking-v13.metadata.json)

Set SOLUI_BENCH_GUIDE to rendered for v14. After an unsuccessful build or browser check, a model that returned a complete artifact can request up to four exact replacements. Feedback includes observed landmarks, headings, link targets, form validation and receipt text where relevant. The browser check also confirms both inputs belong to the same native validating form as the submit button. The output budget remains the same as v13.

In the v14 pilot, both models generated and revised a verified SOLUI booking app. Qwen used 1,043 tokens in 4.437 seconds and Gemma used 1,075 tokens in 4.150 seconds. Each model ran once against each stack, and neither baseline completed a run. The two successful SOLUI runs went from generation to revision without using the new browser repair prompt. [Qwen v14 runs](results/qwen35-4b-booking-v14.runs.json) · [Qwen v14 configuration](results/qwen35-4b-booking-v14.metadata.json) · [Gemma v14 runs](results/gemma4-e2b-booking-v14.runs.json) · [Gemma v14 configuration](results/gemma4-e2b-booking-v14.metadata.json)

Set SOLUI_BENCH_GUIDE to targeted for v15. Retry schemas constrain edits to existing artifact fields. Browser accessibility findings name affected elements and bundler failures can include the exact source line. The repair prompt puts the observed failure first and rejects unchanged replacements.

The v15 replication ran three seeds per model and stack. Qwen completed two of three SOLUI runs, using 7,374 tokens across all three. Gemma completed all three using 3,225 tokens. The native and React baselines completed none. The scope is one task across two local text-only models. [Qwen v15 runs](results/qwen35-4b-booking-v15.runs.json) · [Qwen v15 configuration](results/qwen35-4b-booking-v15.metadata.json) · [Gemma v15 runs](results/gemma4-e2b-booking-v15.runs.json) · [Gemma v15 configuration](results/gemma4-e2b-booking-v15.metadata.json)

Set SOLUI_BENCH_GUIDE to examples for v16. The native and React baselines each receive an analogous, working one-field museum pass with two routes, matching the example already provided to SOLUI. The two-field booking task, browser checks, output budget and repair contract stay the same.

Qwen v16 completed two of three SOLUI runs and all three React + MUI runs. In the two seeds where both passed, SOLUI used 1,043 tokens per run and React + MUI used 1,665–1,667. Including failures, the cost per verified task was 3,687 tokens for SOLUI and 1,666 for React + MUI. The corresponding times were 6.58 and 8.22 seconds. React + MUI had unresolved automated input contrast checks. Gemma completed three SOLUI runs and no baseline runs. These results cover the automated booking rubric, with independent design and manual accessibility assessment still open. [Qwen v16 runs](results/qwen35-4b-booking-v16.runs.json) · [Qwen v16 configuration](results/qwen35-4b-booking-v16.metadata.json) · [Gemma v16 runs](results/gemma4-e2b-booking-v16.runs.json) · [Gemma v16 configuration](results/gemma4-e2b-booking-v16.metadata.json)

The field-hints guide assigns protocol v17 to the same example-backed comparison using the updated compiler. Invalid form references point to the action value and report the names in the attached form. Qwen repaired the previously failing SOLUI seed. SOLUI and React + MUI each completed all three runs. SOLUI used 5,302 tokens and 14.123 seconds across the cohort. React + MUI used 4,999 tokens and 24.765 seconds. Native HTML/CSS/JS again had no verified run. [Qwen v17 runs](results/qwen35-4b-booking-v17.runs.json) · [Qwen v17 configuration](results/qwen35-4b-booking-v17.metadata.json)

The field-scope guide uses a compiler diagnostic to request one exact form-field choice in v19. Qwen repaired the failing field reference in one 82-token call. Across the three seeds SOLUI used 3,223 tokens and 13.080 seconds. React + MUI used 4,999 tokens and 24.740 seconds. Both passed the then-current automated rubric. [Qwen v19 runs](results/qwen35-4b-booking-v19.runs.json) · [Qwen v19 configuration](results/qwen35-4b-booking-v19.metadata.json)

Visual review found that the date label intersected the native input text in the passing React + MUI artifacts. A follow-up browser audit detected the same overlap at both widths in all three React + MUI artifacts from each audited cohort. It found none in the audited SOLUI artifacts. The v16 and v19 totals therefore compare the original automated scope. Set SOLUI_BENCH_GUIDE to visual for the v21 overlap check. Qwen passed all three SOLUI runs under the stricter rubric and neither baseline passed. Set the guide to external-labels for v22, which gives the React baseline a working example with the label outside the native input. [V16 label audit](results/qwen35-4b-booking-v16-label-audit.json) · [V19 label audit](results/qwen35-4b-booking-v19-label-audit.json) · [Qwen v21 runs](results/qwen35-4b-booking-v21.runs.json) · [Qwen v21 configuration](results/qwen35-4b-booking-v21.metadata.json)

Qwen v22 passed all three SOLUI and all three React + MUI runs under the overlap check. SOLUI used 3,191 tokens and 13.356 seconds. React + MUI used 5,444 tokens and 26.047 seconds. Peak prompt lengths were 752 and 955 tokens, respectively. No passing run needed repair. The browser left two React + MUI input contrast checks unresolved at each width. Native HTML/CSS/JS failed all three runs. This is one model and one task under one automated rubric. [Qwen v22 runs](results/qwen35-4b-booking-v22.runs.json) · [Qwen v22 configuration](results/qwen35-4b-booking-v22.metadata.json)

A separate keyboard audit checked whether focus moved into the newly visible main landmark after four route transitions at both widths. All three SOLUI artifacts and one React + MUI artifact passed all transitions. Focus fell back to the page body for at least one transition in the other two React + MUI artifacts. V22 did not include this focus criterion in its acceptance rubric, so its totals describe that original scope. [V22 focus audit](results/qwen35-4b-booking-v22-focus-audit.json)

Gemma v22 completed one of three SOLUI runs. Two SOLUI builds submitted the email into one state key while the receipt read a different key. Neither baseline completed a run. The React + MUI model output attempted imports outside the pinned package set. [Gemma v22 runs](results/gemma4-e2b-booking-v22.runs.json) · [Gemma v22 configuration](results/gemma4-e2b-booking-v22.metadata.json)

Set SOLUI_BENCH_GUIDE to route-focus for v23. The brief and acceptance checks require focus within the newly visible main after both navigation links, successful form submission, and the receipt's return link. The native HTML example uses explicit head and body tags to show where the navigation, forms and script belong. All three stacks still get an analogous one-field example.

Qwen v23 passed all three SOLUI and React + MUI runs and two native HTML/CSS/JS runs. SOLUI used 3,251 tokens and 13.015 seconds. React + MUI used 5,688 tokens and 27.521 seconds, with the same unresolved input contrast checks at both widths. In the two seeds that both SOLUI and native HTML/CSS/JS passed, SOLUI used 2,167 tokens and native HTML/CSS/JS used 2,800. The native cohort used 9,866 tokens including the failed seed. [Qwen v23 runs](results/qwen35-4b-booking-v23.runs.json) · [Qwen v23 configuration](results/qwen35-4b-booking-v23.metadata.json)

### Mixed-language booking

Set SOLUI_BENCH_GUIDE to mixed-locale with the booking task for v38. The shared brief adds an Arabic privacy notice to the English booking page. Each stack receives a museum example with an equivalent language boundary. The browser checks the notice's visible text, inherited HTML language and direction, English LTR content, and the existing booking and focus behavior at both widths. The revision changes just the Arabic notice and replays the same checks. All hand-authored references passed before the 18 model runs.

Qwen completed two of three SOLUI runs, one of three native runs, and two of three React + MUI runs. All-attempt tokens were 9,462, 17,241, and 15,008 respectively. The one matched SOLUI and React + MUI success used 1,194 vs. 1,989 tokens with peak input of 852 vs. 1,055. Axe flagged the React + MUI input contrast for manual review on both accepted runs. No native success shared a seed with a SOLUI success. Gemma completed zero runs across all three stacks. Only the five Qwen runs satisfied the full automated rubric. [Qwen runs](results/qwen35-4b-mixed-locale-booking-v38.runs.json) · [Qwen configuration](results/qwen35-4b-mixed-locale-booking-v38.metadata.json) · [Gemma runs](results/gemma4-e2b-mixed-locale-booking-v38.runs.json) · [Gemma configuration](results/gemma4-e2b-mixed-locale-booking-v38.metadata.json)

Set SOLUI_BENCH_GUIDE to complete-booking for v39. The SOLUI decoding grammar requires both page declarations. All three stacks can make one fresh generation attempt within the same five-call budget if the first screen is absent or an exact repair is rejected. After the initial app passes, only the Arabic copy can change. V39 also incorporates the new compiler diagnostics for unresolved page IDs and unsupported properties.

Qwen completed all three SOLUI runs for 4,639 tokens. Two runs recovered a bad page or form field reference. Its one shared success with React + MUI used 1,228 SOLUI tokens vs. 2,042 baseline tokens. Native HTML/CSS/JS completed zero runs, and Gemma completed zero runs across all stacks. Gemma's three initial SOLUI artifacts had both pages, but the browser found the Arabic notice missing on Booking. None of the requested fresh generation attempts yielded a verified run. The grammar, diagnostics and retry rule changed together in this trial. [Qwen runs](results/qwen35-4b-mixed-locale-booking-v39.runs.json) · [Qwen configuration](results/qwen35-4b-mixed-locale-booking-v39.metadata.json) · [Gemma runs](results/gemma4-e2b-mixed-locale-booking-v39.runs.json) · [Gemma configuration](results/gemma4-e2b-mixed-locale-booking-v39.metadata.json)

All nine accepted v38 and v39 revisions passed at both widths in Firefox. All 18 replays in Playwright's Windows WebKit build failed the native date control assertion. The engine's standalone date input probe also returned a text control. The replay records these failures for every stack, keeps the original native-control criterion, and records manual accessibility checks separately. Run replay-booking.mjs with a report path followed by the four paired workspaces. [Cross-browser replay evidence](results/mixed-locale-booking-cross-browser.json)

Set SOLUI_BENCH_GUIDE to form-diagnostics for v40. Every stack receives the same precise browser feedback when an explicit label points to a missing control or when the Arabic notice is found on Receipt while it is missing on Booking. The brief also places the Arabic notice explicitly inside Booking. The decoding constraints and acceptance checks follow v39, with an additional native-label check. The trial measures these protocol changes together.

Qwen completed all three SOLUI and all three native runs. SOLUI used 4,622 tokens vs. 9,592 for native, with peak input of 1,135 vs. 1,582. All three native runs repaired their label links using the rendered diagnostic. The single shared Qwen success with React + MUI used 1,153 vs. 2,030 tokens, with manual contrast follow-up for the React + MUI form. Gemma completed all three SOLUI runs, one native run and zero React + MUI runs. The one shared native success used 1,205 SOLUI tokens vs. 7,465. [Qwen runs](results/qwen35-4b-mixed-locale-booking-v40.runs.json) · [Qwen configuration](results/qwen35-4b-mixed-locale-booking-v40.metadata.json) · [Gemma runs](results/gemma4-e2b-mixed-locale-booking-v40.runs.json) · [Gemma configuration](results/gemma4-e2b-mixed-locale-booking-v40.metadata.json)

All 22 Firefox replays passed. The 22 Windows WebKit replays failed the native date assertion as in v38 and v39. The Chromium review script creates a blinded packet with initial, invalid, receipt, and return states for the accepted stacks from a shared seed. It repeats the browser checks before capture and saves provenance in captures.json. The v40 Qwen third seed yields 24 screenshots across three stacks and two widths. Independent design assessment remains open. [Cross-browser replay](results/mixed-locale-booking-v40-cross-browser.json) · [Reviewer capture script](review-booking.mjs)

The review packet also measures whether the focused main's outline paints over Arabic text pixels. It compares the focused render with the outline hidden and with both the outline and text ink hidden. The Qwen seed-three React + MUI output had nine overlapping pixels on Booking and Return at both widths in Chromium. Firefox did not reproduce the overlap. A trial repair moved the outline 3px outward, yielding zero overlaps while preserving visible focus and passing the original browser rubric at both widths in Chromium and Firefox. The historical v40 run retains its original protocol and result. [Focus paint and repair evidence](results/mixed-locale-booking-v40-focus-paint.json)

Set SOLUI_BENCH_GUIDE to focus-paint for v41. Every stack receives the same failure and repair feedback when the main focus outline paints over Arabic text, including after keyboard navigation. The preflight references keep their focus cues and move the native and React outlines outside the text. The remaining acceptance checks and call budget follow v40.

Qwen completed all three SOLUI and all three native runs using 4,622 vs. 12,249 total tokens. Peak input was 1,135 vs. 1,653 tokens. The third-seed React + MUI run also passed, with manual contrast follow-up for both fields. Gemma completed all three SOLUI runs, two native runs, and zero React + MUI runs. Across its two shared native successes, SOLUI used 6,049 vs. 21,898 tokens. The focus diagnostic was cleared in six accepted baseline runs across the two cohorts. The reported savings apply to the common automated rubric. Independent visual assessment remains open. [Qwen runs](results/qwen35-4b-mixed-locale-booking-v41.runs.json) · [Qwen configuration](results/qwen35-4b-mixed-locale-booking-v41.metadata.json) · [Gemma runs](results/gemma4-e2b-mixed-locale-booking-v41.runs.json) · [Gemma configuration](results/gemma4-e2b-mixed-locale-booking-v41.metadata.json)

All 24 v41 Firefox replays passed. All 24 Windows WebKit replays failed the benchmark's native date-control assertion. On that build, an input declared with type=date reported type=text in a blank page. The pixel comparison runs on both engines using a detached canvas. [Cross-browser replay](results/mixed-locale-booking-v41-cross-browser.json)

Use `node benchmark/replay-booking.mjs --date-fallback <report.json> <paired-workspace> [...]` to measure the full flow on a browser without native date entry. The replay requires a real calendar check for `2027-02-29` and rejection of `02/15/2027`. Each invalid entry must leave the user on Booking with a validation message. The same replay then submits a valid date and verifies both values after returning from Receipt. The native-control results remain separate. All 12 SOLUI views passed on Windows WebKit. Ten native views and two React + MUI views failed the impossible-date check. Firefox returned the same 24 passing results as the native-control replay. [Date fallback replay](results/mixed-locale-booking-v41-date-fallback.json)

Set SOLUI_BENCH_GUIDE to date-fallback for v42. Every generation and revision must pass at both widths in Chromium with native date entry and in WebKit with validated text entry. The runner probes each browser before testing the authored references. The conventional references implement the same fallback validation, while SOLUI uses its runtime support. All detected failures count toward the same five-call budget. Reported trial time includes both browser checks. This configuration requires a WebKit build without native date entry, such as the tested Windows build.

Qwen and Gemma each passed all three SOLUI trials, using 4,767 and 9,961 total tokens respectively. None of the 12 native and React + MUI trials passed. Several Qwen native attempts repeated a truncated JSON draft. The six accepted SOLUI artifacts passed all 24 Firefox and Windows WebKit replay views. A matched token comparison for v42 needs successful baseline runs. [Qwen runs](results/qwen35-4b-mixed-locale-booking-v42.runs.json) · [Qwen configuration](results/qwen35-4b-mixed-locale-booking-v42.metadata.json) · [Gemma runs](results/gemma4-e2b-mixed-locale-booking-v42.runs.json) · [Gemma configuration](results/gemma4-e2b-mixed-locale-booking-v42.metadata.json) · [Cross-browser replay](results/mixed-locale-booking-v42-cross-browser.json)

Set SOLUI_BENCH_GUIDE to fresh-draft for v43. When an initial response reaches the output limit and its JSON cannot be parsed, ask for a fresh, compact artifact using the complete brief. The failed response stays in the run archive and its tokens count in full. The existing repair flow keeps any available artifact, and the revision still requires a guarded exact-text edit. Both browser paths and the five-call budget follow v42.

The v43 pilot ran one seed per model and stack. Both SOLUI trials passed, and the accepted artifacts passed all eight Firefox and Windows WebKit replay views. All four baseline trials failed. Qwen's native trial returned a parseable second draft after truncating the first. Its total cost fell from 49,845 tokens in the corresponding v42 failure to 25,207 tokens in v43. The draft failed browser verification because the Booking main was hidden on startup. There were no matched successes. [Qwen pilot](results/qwen35-4b-mixed-locale-booking-v43.runs.json) · [Gemma pilot](results/gemma4-e2b-mixed-locale-booking-v43.runs.json) · [Browser replay](results/mixed-locale-booking-v43-cross-browser.json)

Set SOLUI_BENCH_GUIDE to route-diagnostics for v44. If a route's heading is present in the DOM, report its enclosing main, any nested landmark, and the demonstrated cause of hidden content. Keep a parsed draft available for exact edits when these findings identify a repair target. Browser exceptions include a bounded message. The task, call budget, and two-browser acceptance checks remain the same.

The v44 one-seed pilot passed both SOLUI trials and all eight replay views. Qwen's native draft progressed from a hidden Booking main to a visible initial screen and exposed additional label, receipt, and script errors. The failed run used 12,897 tokens, compared with 25,207 in v43. The Gemma native and both React + MUI trials also failed the full rubric, so v44 has no matched successes. [Qwen pilot](results/qwen35-4b-mixed-locale-booking-v44.runs.json) · [Gemma pilot](results/gemma4-e2b-mixed-locale-booking-v44.runs.json) · [Browser replay](results/mixed-locale-booking-v44-cross-browser.json)

Qwen3.5-9B Q4_K_M passed three of three SOLUI v44 trials with 3,780 total tokens. Native HTML/CSS/JS used 34,280 tokens across three failed runs, and React + MUI used 41,749 across three failed runs. All 12 Firefox and Windows WebKit replay views of the accepted SOLUI revisions passed. The browser failures included focus paint, invalid fallback dates, and receipt behavior. The cohort has no quality-matched token comparison. [9B runs](results/qwen35-9b-mixed-locale-booking-v44.runs.json) · [Configuration](results/qwen35-9b-mixed-locale-booking-v44.metadata.json) · [Browser replay](results/qwen35-9b-mixed-locale-booking-v44-cross-browser.json)

Set SOLUI_BENCH_GUIDE to calendar-guidance for v45. Both browser stacks receive the same standalone calendar-validation example and guidance for keeping the form mounted and the focus outline visible beyond the text. SOLUI receives guidance for the same behavior through its native date declaration. The v44 browser acceptance, five-call budget and exact revision contract remain in effect. The example itself has a browser test for impossible dates, accepted leap dates and clearing validation when the value changes. [Browser regression](integration.test.mjs)

Qwen3.5-9B v45 completed three SOLUI runs for 3,964 tokens and passed all 12 Firefox and WebKit replay views. The three native and three React + MUI runs failed. Two native drafts called the calendar helper on the email field. Chromium and WebKit both showed a custom date validation error on the valid email before submission. [9B runs](results/qwen35-9b-mixed-locale-booking-v45.runs.json) · [Configuration](results/qwen35-9b-mixed-locale-booking-v45.metadata.json) · [Browser replay](results/qwen35-9b-mixed-locale-booking-v45-cross-browser.json)

Set SOLUI_BENCH_GUIDE to submit-diagnostics for v47. The browser examples scope the calendar validation helper to the date field. A failed valid submission reports the invalid control, its native type and its validation message. Valid inputs, route behavior and the original verification budget still apply. [Browser regression](integration.test.mjs)

Qwen3.5-9B v47 passed all three SOLUI runs and 12 browser replay views. All six baseline runs failed. The native drafts reached the form flow, and all three ended with focus paint overlapping Arabic notice text. Their attempted styles targeted the input while the browser measurement identified a 1 px automatic outline on the Booking main. [9B runs](results/qwen35-9b-mixed-locale-booking-v47.runs.json) · [Configuration](results/qwen35-9b-mixed-locale-booking-v47.metadata.json) · [Browser replay](results/qwen35-9b-mixed-locale-booking-v47-cross-browser.json)

Set SOLUI_BENCH_GUIDE to focus-diagnostics for v48. When the existing pixel check detects focus paint over text, each stack sees the affected main selector and the computed outline style, width and offset. Both browser paths, the five-call budget and the exact revision contract still apply. [Focus paint regression](integration.test.mjs)

Qwen3.5-9B v48 passed all three SOLUI runs for 3,964 tokens and all 12 Firefox and WebKit replay views. All six baseline runs failed. The final failures included rejected no-op edits, duplicate JavaScript declarations and invalid JSX. [9B runs](results/qwen35-9b-mixed-locale-booking-v48.runs.json) · [Configuration](results/qwen35-9b-mixed-locale-booking-v48.metadata.json) · [Browser replay](results/qwen35-9b-mixed-locale-booking-v48-cross-browser.json)

Set SOLUI_BENCH_GUIDE to keep-draft for v49. A rejected exact edit leaves the draft available, retains the previous browser or build diagnostic, and reports how to correct the edit. Repeated rejection replaces the prior edit error. Fresh generation remains available when the initial screen is missing or the first output is truncated. The task, browser gates and budget follow v48. [Guarded edit regression](repair-artifact.test.mjs)

Qwen3.5-9B v49 passed three SOLUI trials for 3,964 tokens and all 12 browser replay views. All six baseline trials failed. Seven rejected edits retained their previous diagnostics. Native and React + MUI used 34,960 and 38,329 total tokens, respectively. [9B runs](results/qwen35-9b-mixed-locale-booking-v49.runs.json) · [Configuration](results/qwen35-9b-mixed-locale-booking-v49.metadata.json) · [Browser replay](results/qwen35-9b-mixed-locale-booking-v49-cross-browser.json)

### Targeted responsive branding

Set SOLUI_BENCH_TASK to booking-brand and SOLUI_BENCH_GUIDE to typed for v20. The model receives the source excerpt for the confirmation button's style and makes one exact replacement. The browser verifies the target fill and both corner radii at 360px and 1,200px and repeats the booking workflow. The exploratory v18 cohorts used uneven patch response constraints. V20 applies the same JSON patch contract to each stack and supplies style syntax guidance.

All nine Qwen v20 runs passed. SOLUI used 1,110 tokens and 9.332 seconds. Native HTML/CSS/JS used 1,179 tokens and 8.904 seconds. React + MUI used 1,143 tokens and 10.522 seconds. None of Gemma's three SOLUI runs passed, while all six baseline runs passed. The results describe one scoped branding edit. [Qwen v18 runs](results/qwen35-4b-booking-brand-v18.runs.json) · [Qwen v18 configuration](results/qwen35-4b-booking-brand-v18.metadata.json) · [Gemma v18 runs](results/gemma4-e2b-booking-brand-v18.runs.json) · [Gemma v18 configuration](results/gemma4-e2b-booking-brand-v18.metadata.json) · [Qwen v20 runs](results/qwen35-4b-booking-brand-v20.runs.json) · [Qwen v20 configuration](results/qwen35-4b-booking-brand-v20.metadata.json) · [Gemma v20 runs](results/gemma4-e2b-booking-brand-v20.runs.json) · [Gemma v20 configuration](results/gemma4-e2b-booking-brand-v20.metadata.json)

Set SOLUI_BENCH_GUIDE to scoped-style for v37. All stacks expose the same three values through a guarded edit. The model supplies the fill color and two corner radii. The adapter applies them only to the unique confirmation button style excerpt. The browser checks the text color, fill, both radii, and the booking workflow at both widths. All 18 runs passed. Each stack used 780 tokens across Qwen's three runs and 786 across Gemma's three runs. Native HTML/CSS/JS had the shortest elapsed times in both cohorts. This task shows token parity when all stacks share the same editing interface. [Qwen v37 runs](results/qwen35-4b-booking-brand-v37.runs.json) · [Qwen v37 configuration](results/qwen35-4b-booking-brand-v37.metadata.json) · [Gemma v37 runs](results/gemma4-e2b-booking-brand-v37.runs.json) · [Gemma v37 configuration](results/gemma4-e2b-booking-brand-v37.metadata.json)

## Arabic directory

Set SOLUI_BENCH_TASK to directory. The task uses the release directory's HTTP handler and SQLite seed in a new in-memory database for each verification. Every stack sends requests to the same endpoint and renders the response. SOLUI generates its browser host integration as part of the measured artifact.

The browser checks the initial view, native required validation, loading state with a held HTTP response, matching names and teams, recovery after a real HTTP 422 error, and recovery after an Arabic search with no matches. It repeats the scenario at both widths and after an exact edit replacing the description with longer Arabic copy. Browser assertions verify document language and direction, status visibility, clipping and accessibility. The model receives the written brief, build diagnostics and compact browser observations.

The v24 pilot stopped after the first seed for each stack when the browser request interception raised a route error. All three completed attempts had failed, and their results are retained. V25 moved the hold into the local service, added visual checks for labels, statuses and results, and supplied each stack with an analogous catalogue example. The SOLUI adapter used a directory syntax grammar. Native HTML/CSS/JS passed three runs, SOLUI passed two, and React + MUI passed one. Including failed attempts, costs per verified task were 1,929, 5,862 and 21,835 tokens, respectively. The example in this version had partially translated status text. [Qwen v24 runs](results/qwen35-4b-directory-v24.runs.json) · [Qwen v24 configuration](results/qwen35-4b-directory-v24.metadata.json) · [Qwen v25 runs](results/qwen35-4b-directory-v25.runs.json) · [Qwen v25 configuration](results/qwen35-4b-directory-v25.metadata.json)

Set SOLUI_BENCH_GUIDE to catalogue-example for v26. The example uses fully translated German statuses. The prompt specifies the server error check for one-character queries, and the grammar limits SOLUI property names to the declarations needed for this task.

Qwen v26 passed all three runs on each stack. SOLUI used 4,839 tokens and 16.307 seconds, native HTML/CSS/JS used 5,866 tokens and 22.211 seconds, and React + MUI used 6,037 tokens and 25.714 seconds. Peak context was 1,165, 1,192 and 1,144 tokens, respectively. The React + MUI runs still had unresolved automated contrast checks for the search input. [Qwen v26 runs](results/qwen35-4b-directory-v26.runs.json) · [Qwen v26 configuration](results/qwen35-4b-directory-v26.metadata.json)

Gemma v26 passed all three SOLUI runs, one native HTML/CSS/JS run and zero React + MUI runs. One SOLUI run used the compiler's diagnostic to rename a reserved ID before it passed. Across all three seeds, SOLUI used 6,700 tokens and 14.385 seconds. The native and React + MUI cohorts used 30,106 and 35,068 tokens, including failed runs. The browser recorded stale status messages in a native run and unavailable MUI imports in React runs. [Gemma v26 runs](results/gemma4-e2b-directory-v26.runs.json) · [Gemma v26 configuration](results/gemma4-e2b-directory-v26.metadata.json)

The v26 contrast audit inspected all three accepted Qwen React + MUI outputs and the React reference, at both widths and in three input states. All 24 observations used fixed foreground colors on a transparent stack of input backgrounds. The computed contrast was about 16.07:1 on a white canvas and 1.11:1 on a dark user canvas. The v26 automated passes stand under their original rubric, with the color issue recorded separately. [Contrast audit](results/qwen35-4b-directory-v26-contrast-audit.json) · [W3C contrast guidance](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum) · [W3C technique F24](https://www.w3.org/WAI/WCAG22/Techniques/failures/F24)

Set SOLUI_BENCH_GUIDE to audited-contrast for v27. The shared brief asks for a solid background behind the search text. The reference and catalogue example for React + MUI use CssBaseline. The runner records the measured sRGB text contrast in the initial and results states at both widths. It leaves axe findings in the manual review list.

Qwen v27 passed all three SOLUI and all three native HTML/CSS/JS runs. SOLUI used 4,920 tokens in 15.943 seconds. Native HTML/CSS/JS used 8,098 tokens in 23.776 seconds and repaired an initial contrast failure. The requested copy change used 140 tokens per run on both stacks. The three revision rounds, including browser rechecks, took 4.411 seconds for SOLUI and 4.173 seconds for native HTML/CSS/JS. React + MUI passed none of the three runs. The reports preserve its contrast, request and patch failures. [Qwen v27 runs](results/qwen35-4b-directory-v27.runs.json) · [Qwen v27 configuration](results/qwen35-4b-directory-v27.metadata.json)

Gemma v27 passed none of the nine runs. SOLUI output included invalid declarations and unresolved authoring defects. Native HTML/CSS/JS retained the loading message after a successful search. React + MUI encountered incomplete JSON, runtime or contrast errors. These results show that the v26 completion pattern was sensitive to the authoring brief and verification protocol. [Gemma v27 runs](results/gemma4-e2b-directory-v27.runs.json) · [Gemma v27 configuration](results/gemma4-e2b-directory-v27.metadata.json)

Set SOLUI_BENCH_GUIDE to persistent-status for v28. All three stacks start with one empty, accessible status region and keep that element mounted through loading, error, empty and successful searches. The browser tracks its DOM identity and checks its text at both widths before and after the revision. SOLUI's guide and catalogue example use the service feedback properties. The earlier contrast and recovery checks still apply. The browser check records live-region structure. The separate Orca workflow observes generated announcements. [Screen-reader workflow](../.github/workflows/accessibility.yml)

Both models passed all three native HTML/CSS/JS runs. Both models failed all three SOLUI and all three React + MUI runs. Qwen used 85,392 tokens for SOLUI and 12,608 for native HTML/CSS/JS. Gemma used 24,846 and 10,619 respectively. Qwen exhausted its output budget in several SOLUI rounds. Compiler diagnostics identified malformed service declarations, including a missing result in Gemma's first run. Both models used the same weights as the v27 cohorts. [Qwen v28 runs](results/qwen35-4b-directory-v28.runs.json) · [Qwen v28 configuration](results/qwen35-4b-directory-v28.metadata.json) · [Gemma v28 runs](results/gemma4-e2b-directory-v28.runs.json) · [Gemma v28 configuration](results/gemma4-e2b-directory-v28.metadata.json)

Set SOLUI_BENCH_GUIDE to bounded-service for v29. The brief and browser rubric stay the same. SOLUI's task-specific grammar limits spaces and specifies the required service properties in the order shown in the catalogue example. The compiler and runtime fingerprints also changed since v28. [Directory grammar](directory-feedback.gbnf)

Qwen passed all three SOLUI runs and all three native HTML/CSS/JS runs, with no open automated accessibility findings in accepted rounds. SOLUI used 4,690 tokens and 17.667 seconds. Native HTML/CSS/JS used 12,608 tokens and 27.804 seconds. Peak input was 1,153 and 2,159 tokens, respectively. Gemma passed all three native runs using 10,619 tokens. Its SOLUI runs used 24,695 tokens and stopped on an unknown action reference and repeated ineffective repairs. Neither model produced a passing React + MUI run. [Qwen v29 runs](results/qwen35-4b-directory-v29.runs.json) · [Qwen v29 configuration](results/qwen35-4b-directory-v29.metadata.json) · [Gemma v29 runs](results/gemma4-e2b-directory-v29.runs.json) · [Gemma v29 configuration](results/gemma4-e2b-directory-v29.metadata.json)

The v30 action diagnostics located the unresolved action and named its candidates. In v31, the model could choose a replacement ID and edit only that reference. Gemma corrected both the action and state references in every v31 SOLUI run and reached the browser. The remaining mismatch was placeholder description text. The v32 diagnostic showed the requested text and the observed paragraph. Gemma's general patch still failed to match the requested edit. All three native HTML/CSS/JS runs passed for each model in each cohort. Qwen passed all of its SOLUI runs. [Qwen v30](results/qwen35-4b-directory-v30.runs.json) · [Gemma v30](results/gemma4-e2b-directory-v30.runs.json) · [Qwen v31](results/qwen35-4b-directory-v31.runs.json) · [Gemma v31](results/gemma4-e2b-directory-v31.runs.json) · [Qwen v32](results/qwen35-4b-directory-v32.runs.json) · [Gemma v32](results/gemma4-e2b-directory-v32.runs.json)

Set SOLUI_BENCH_GUIDE to scoped-description for v33. All stacks can return a single replacement when the browser reports one visible description and the existing text has a unique occurrence in the source. Both models passed all three SOLUI runs and all three native HTML/CSS/JS runs. Qwen's SOLUI runs used 4,690 tokens and 17.891 seconds versus 12,608 tokens and 27.383 seconds for native HTML/CSS/JS. Gemma's SOLUI runs used 5,667 tokens and 21.005 seconds versus 10,619 tokens and 26.516 seconds for native HTML/CSS/JS. Peak input tokens were 1,153 versus 2,159 for Qwen and 1,178 versus 2,640 for Gemma. Every accepted run finished with an empty automated accessibility follow-up list. The React + MUI runs had zero completions for both models. [Qwen v33 runs](results/qwen35-4b-directory-v33.runs.json) · [Qwen v33 configuration](results/qwen35-4b-directory-v33.metadata.json) · [Gemma v33 runs](results/gemma4-e2b-directory-v33.runs.json) · [Gemma v33 configuration](results/gemma4-e2b-directory-v33.metadata.json)

All 12 accepted v33 revisions also passed the directory rubric at both viewport widths in Firefox and WebKit. Each engine recorded 24 passes and zero unresolved automated accessibility checks. The replay uses the same SQLite fixture, measures the same inputs and records fingerprints for the exact rendered browser files. [Cross-browser replay evidence](results/directory-v33-cross-browser.json)

The initial-diagnostics guide for v34 gives all three stacks clearer landmark, heading and browser error feedback. The brief asks to omit optional search placeholders. Qwen completed all three SOLUI runs and two native HTML/CSS/JS runs. React + MUI still had zero completions. Gemma completed one SOLUI run and all three native runs. Two Gemma SOLUI artifacts used a reserved ID separator, and all three React + MUI runs failed. [Qwen v34 runs](results/qwen35-4b-directory-v34.runs.json) · [Qwen v34 configuration](results/qwen35-4b-directory-v34.metadata.json) · [Gemma v34 runs](results/gemma4-e2b-directory-v34.runs.json) · [Gemma v34 configuration](results/gemma4-e2b-directory-v34.metadata.json)

The scoped-placeholder guide for v35 distinguishes placeholder contrast from entered-text contrast. If a placeholder is the only source of low contrast and its rendered value identifies one source attribute, the model can approve a guarded removal. The browser repeats the full workflow afterward. Qwen used this fix in all three React + MUI runs and completed all three. SOLUI used 4,764 tokens and 17.575 seconds across the three same-seed completions. React + MUI used 7,021 tokens and 32.256 seconds. Peak input was 1,177 versus 1,284 tokens. The two matched native completions used 4,087 tokens versus 3,176 for SOLUI. Gemma repeated the v34 completion counts and SOLUI failures. All 12 accepted revisions passed the automated rubric in Firefox and WebKit at both widths. Chromium, Firefox and WebKit each left search-field contrast checks unresolved on the React + MUI revisions. [Qwen v35 runs](results/qwen35-4b-directory-v35.runs.json) · [Qwen v35 configuration](results/qwen35-4b-directory-v35.metadata.json) · [Gemma v35 runs](results/gemma4-e2b-directory-v35.runs.json) · [Gemma v35 configuration](results/gemma4-e2b-directory-v35.metadata.json) · [Cross-browser replay evidence](results/directory-v35-cross-browser.json)

The resolved-ids guide for v36 reruns the same prompt and rubric after the compiler learned to join nested IDs without accidentally forming the collection row separator. Gemma completed all three SOLUI and all three native runs. SOLUI used 4,972 tokens in 16.942 seconds compared with 11,065 tokens in 27.943 seconds for native HTML/CSS/JS. Qwen repeated the v35 completion counts and token totals. Gemma completed zero React + MUI runs. [Qwen v36 runs](results/qwen35-4b-directory-v36.runs.json) · [Qwen v36 configuration](results/qwen35-4b-directory-v36.metadata.json) · [Gemma v36 runs](results/gemma4-e2b-directory-v36.runs.json) · [Gemma v36 configuration](results/gemma4-e2b-directory-v36.metadata.json)

All 14 accepted v36 revisions passed the automated rubric in Firefox and WebKit at both widths, for 56 successful replays. Each engine left search-field contrast checks unresolved on the six React + MUI replays. The replay now uses the paired benchmark's preview server and checks for blocked assets and styles. Earlier replay runs suppressed injected Material UI styles under a stricter policy. The corrected reports record the results with those styles applied. [Cross-browser replay evidence](results/directory-v36-cross-browser.json)

Qwen3.5-9B on v36 completed one SOLUI run and all six baseline runs. In the shared successful seed, SOLUI used 3,649 tokens, native HTML/CSS/JS used 2,068, and React + MUI used 2,008. The all-attempt SOLUI total was 22,416 tokens versus 6,192 for native and 6,003 for React + MUI. The SOLUI drafts used a row key or the fields object instead of the name and team values. One also bound the live region to the service phase instead of its feedback. All seven accepted revisions passed Firefox and WebKit at both widths. React + MUI retained contrast checks for manual review. [9B runs](results/qwen35-9b-directory-v36.runs.json) · [Configuration](results/qwen35-9b-directory-v36.metadata.json) · [Cross-browser replay](results/qwen35-9b-directory-v36-cross-browser.json)

Set SOLUI_BENCH_GUIDE to directory-observations for v46. All stacks receive the expected and observed live text when a status is missing, and actual response fields and observed headings when a result is missing. The SOLUI guide explains which state controls result visibility, which state holds the translated message and how a repeat reads row fields. The v36 release rubric, service fixture and call budget still apply. Browser regression cases reproduce the missing status and wrong name using the SQLite service. [Browser regression](integration.test.mjs)

Qwen3.5-9B v46 passed all three seeds on each stack and all 36 Firefox and WebKit replay views. SOLUI used 4,998 tokens, 19% fewer than native HTML/CSS/JS at 6,192 and 17% fewer than React + MUI at 6,003. Peak input was 1,259, 1,277 and 1,284 tokens, respectively. No run needed repair. React + MUI left input contrast open for manual review in the accepted revisions. This is one localized task with one model under the specified browser rubric. [9B runs](results/qwen35-9b-directory-v46.runs.json) · [Configuration](results/qwen35-9b-directory-v46.metadata.json) · [Cross-browser replay](results/qwen35-9b-directory-v46-cross-browser.json)

The Unsloth Gemma 4 E2B Q4_K_M build also passed all three SOLUI and all three native v46 runs. All 24 Firefox and WebKit replay views passed. SOLUI used 5,154 tokens versus 8,101, a 36% reduction. Peak input was 1,286 versus 1,351 tokens. React + MUI completed none of three runs, so that cohort gives no matched comparison for React + MUI. This quantization has a different model hash from the earlier Gemma cohorts. [Gemma runs](results/gemma4-e2b-unsloth-directory-v46.runs.json) · [Configuration](results/gemma4-e2b-unsloth-directory-v46.metadata.json) · [Cross-browser replay](results/gemma4-e2b-unsloth-directory-v46-cross-browser.json) · [Quantized model](https://huggingface.co/unsloth/gemma-4-E2B-it-GGUF/tree/0314792d7f1f7e229411f620751375812bb9faf2)

Run the replay against one or more completed directory benchmark workspaces. It reads the artifact directory from each run. For earlier cohorts it uses creation order and validates the sequence against the recorded stacks.

~~~sh
node benchmark/replay-directory.mjs .solui/directory-replay.json .solui/paired-bCZHGf .solui/paired-YQhIra
~~~

Run `node benchmark/review-directory.mjs <paired-workspace> <seed>` for a blinded review of two or more accepted stacks for the same seed. It captures initial, loading, results, error and empty states at both widths during the SQLite scenario. The output contains a review index, screenshot hashes and the separate variant key. The 9B v36 seed 2 generated 30 verified captures.

## Runtime scale

The directory workload also runs against an authenticated HTTPS gateway and a separate SQLite service. Set SOLUI_DIRECTORY_CADDY to a Caddy binary and use the same directory-soak command and workload sizes. The report includes initial navigation latency, service RSS, and checks for authorization, source and database exposure, and outage recovery. [Deployment reference](../docs/11_DIRECTORY_DEPLOYMENT.md)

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

### Directory workload

Run node benchmark/directory-soak.mjs 100 512 to exercise the compiled directory with four concurrent Chromium sessions against its SQLite API. Each session creates contacts, checks exact and empty searches, recovers from rejected queries and periodically renders all 512 fixture contacts with mounted avatars. The test reopens SQLite and verifies all 912 workload contacts. It records browser errors, interaction times, DOM size and the Node process's resident memory at checkpoints.

Both local 100-cycle runs completed without browser errors. The baseline uses the compiler and directory host at 2749388. With indexed record lookups, full-search median latency was 81.30 ms and p95 was 100.04 ms across 84 samples. Baseline median latency was 163.93 ms and p95 was 180.57 ms. The browser runs were sequential and the figures include automation, HTTP, SQLite, rendering and avatar mounts. [Baseline measurements](results/directory-soak-baseline.json) · [Indexed measurements](results/directory-soak-indexed.json)

The extended run used 500 cycles per session and completed in 137.873 seconds. It verified all 2,512 workload contacts after reopening SQLite and recorded zero browser errors. The p50 full search was 80.30 ms and p95 was 93.38 ms across 404 full searches. The full-result DOM checkpoints each contained 4,653 elements. [Extended measurements](results/directory-soak-extended.json)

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
