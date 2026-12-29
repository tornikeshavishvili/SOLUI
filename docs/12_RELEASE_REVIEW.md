# Release review

Record the commit, reviewer, date and any failed or unverified check. Include the screenshot filename or the exact steps, expected result and observed result. The [verification matrix](08_VERIFICATION_MATRIX.md) tracks acceptance.

Use `.solui/owner-acceptance-review.md` when the local packet is available. It collects the latest release and blinded comparison images, the archived Arabic audio clips, and a place to record each acceptance result. [Prepared materials](../benchmark/results/owner-review-materials.json)

## Owner checklist

1. Review the default and blinded comparison screenshots. Return the comparison scores and any issues, including the affected screen and width.
2. Try the keyboard and screen-reader flows below. Record any missing, confusing or unintelligible announcements and review the Arabic audio clips.
3. Provide the target host and HTTPS origin, expected peak usage, contact access rules and acceptable latency and recovery limits. Identify a staging database for write and recovery tests. Credentials can stay in the deployment environment when you run the read-only check. [Deployment check](11_DIRECTORY_DEPLOYMENT.md#verify-the-deployment)
4. Review the quality of the compared outputs alongside the efficiency results. Across seven verified native HTML/CSS/JS comparisons, SOLUI used 44.8% fewer estimated project tokens and 6.8% fewer raw work-turn tokens. The individual repair results vary. Review the blinded artifacts for hierarchy, legibility, focus, validation and feedback before signing off on the efficiency and quality trade-off. [Benchmark evidence](../benchmark/README.md#continuing-codex-sessions)

## Local verification

Run these commands from the repository root on Windows or Linux. Use Node 24 and Caddy 2.11.9 for the reference HTTPS run. Put Caddy on PATH or set `SOLUI_DIRECTORY_CADDY` to its absolute path. On Linux, use `npx playwright install --with-deps chromium firefox webkit` to include browser system dependencies.

~~~sh
npm ci
npm ci --prefix benchmark
npx playwright install chromium firefox webkit
npm run test:verify
~~~

The suite runs compiler and build tests, verifies the installed npm package, runs browser, release, repair and benchmark tests, and rehearses the authenticated HTTPS deployment and SQLite recovery on loopback. Run `npm run test:directory` to repeat only the HTTPS smoke test after compilation. The test requires Caddy.

For Windows, run the screen-reader audit on a desktop you can leave idle. The keyboard helper verifies that the test window has focus before sending a key. Close any running NVDA session first. The audit downloads and verifies NVDA 2026.3.3, starts it with a temporary profile, and runs Chromium and Firefox in sequence. To reuse the downloaded installer, set `SOLUI_NVDA_INSTALLER` to its absolute path. The audit checks its SHA-256 digest.

~~~sh
npm run test:accessibility
~~~

On Linux, install Orca and its local audio and display dependencies. The same npm command uses Xvfb and an isolated D-Bus session. The existing reference matrix covered Chromium and Firefox on Ubuntu 24.04 and Firefox on Ubuntu 26.04.

~~~sh
sudo apt-get install orca speech-dispatcher-espeak-ng pulseaudio pulseaudio-utils xvfb xauth dbus-x11 openbox xdotool
npm run test:accessibility
~~~

To select one engine, run `npm run test:accessibility -- firefox` or use `chromium`. The audit prints each evidence directory under `.solui`. It saves findings and speech logs on both platforms and audio and voice routing on Linux. GitHub Actions is disabled for the private repository. Source commits and test results can be saved locally.

## Default design and comparison

1. Run `npm run compile` and `node benchmark/review-defaults.mjs`. The default engine is Chromium. Pass `firefox` or `webkit` for another engine. Open the printed review index. Each engine produces 54 captures from Appointment, Workboard, Arabic Availability and Directory, including 18 captures at 320 CSS pixels with doubled text. [Cross-browser capture results](../benchmark/results/release-default-cross-browser-review.json)
2. Check hierarchy, readable labels, visible focus, separation between controls, and whether feedback makes the next step clear. Review the invalid, busy, empty and recovery states in the index. Use the live app for focus or browser validation messages that a screenshot cannot show.
3. For the blinded benchmark review, use the booking, directory and Preferences screenshot indexes and the same criteria for each variant. Record issues and whether they hinder task completion before opening the key or capture manifest. The results apply to the reviewed artifacts. [Preferences review evidence](../benchmark/README.md#reproduce) · [Directory review](../benchmark/README.md#arabic-directory) · [Booking review](../benchmark/README.md#mixed-language-booking)

For the continuing OpenAI Preferences cohort, run `node benchmark/review-preferences.mjs <paired-workspace> 1`. The script replays validation and keyboard saves and captures the initial, required, saved and updated states at both widths. It saves the images and a separate identity key under `.solui`.

For each app or blinded variant, mark hierarchy, legibility, focus cues and feedback as **Pass**, **Minor issue**, **Blocking issue** or **Unverified**. A blocking issue obscures a required control, label or status, or prevents the reviewer from completing the task. Record issues with the screenshot filename and visible effect. Use **Unverified** where the capture lacks the necessary state, such as a browser validation popup. Keep the variant letters in the first set of results so they can be matched to the capture manifest after review.

In Windows Firefox light mode, focused native date digits in SOLUI Appointment now measure 13.51:1 at 360 and 1200 CSS pixels. The unstyled date input measured 2.94:1. The default stylesheet uses the dark native selection palette only while a Firefox date field has focus and forced colors are off. Check readability with your display settings and record the browser and scheme. Run `node benchmark/review-native-date.mjs <new-report.json>` to repeat the paint measurement. [Current results](../benchmark/results/native-date-focus-contrast-win.json) · [Original comparison](../benchmark/results/native-date-schemes-win.json) · [Firefox widget styles](https://searchfox.org/firefox-main/source/toolkit/content/widgets/datetimebox.css)

## Screen-reader review

Listen to the five Orca excerpts per session and record whether each expected phrase is complete, intelligible and spoken with appropriate Arabic pronunciation. Use the locally archived clips when available. [Earlier clip manifest](../benchmark/results/orca-arabic-playback-clips.json)

| Clip | Expected Arabic |
| --- | --- |
| Native grouped date label | تاريخ الموعد |
| Native localized status | تتوفر ثلاثة مواعيد. |
| SOLUI date label | تاريخ الاستشارة |
| SOLUI out-of-range status | التاريخ خارج نطاق الحجز. اختر يومًا آخر. |
| SOLUI success status | يتوفر موعد واحد. |

For Windows, use NVDA in an audio-capable desktop session. Record the browser, NVDA version, synthesizer and voice. Enable automatic language switching and use a synthesizer with Arabic support. Start the four review apps from the repository root.

~~~sh
npm run compile
node benchmark/review-local.mjs
~~~

Open the printed local addresses. Each run builds into a fresh review directory with an isolated SQLite fixture. Stop the previews with Ctrl+C when finished.

| App | Manual check |
| --- | --- |
| Appointment | Tab to Email address and submit `invalid` with a filled date. Listen for the error and verify focus moves to the invalid field. Enter `case@example.test`, submit, and confirm focus, the announcement and the browser tab title move to Confirmation. Return to booking and check the retained values. |
| Workboard | Open Add project with Enter and listen for the dialog name and first field. Dismiss with Escape and with Cancel on separate visits and check focus returns to Add project. Save a fixture project and listen for the success status. |
| Arabic Availability | Focus the date field and listen for `تاريخ الاستشارة`. Submit `2026-01-15` and listen for `التاريخ خارج نطاق الحجز. اختر يومًا آخر.`. Retry with `2030-01-15` and listen for `يتوفر موعد واحد.`. Record the language and intelligibility of each announcement. |
| Directory | Read the Find a teammate and Add a teammate headings in order. Tab through Name or team, Search, Full name, Team and Add teammate, then reverse the order with Shift+Tab. Search for `a` and then `Unmatched programme`. Listen for the validation and empty-result announcements. |

## Production deployment

Supply the target host and HTTPS origin, the roles allowed to search and create contacts, expected peak concurrency and directory size, and latency, memory and recovery budgets. Use the [deployment reference](11_DIRECTORY_DEPLOYMENT.md) for the measured fixture and recovery checks. Keep credentials and contact data in the deployment environment.
