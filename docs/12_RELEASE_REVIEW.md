# Release review

Record the commit, reviewer, date and any failed or unverified check. Include the screenshot filename or the exact steps, expected result and observed result. The [verification matrix](08_VERIFICATION_MATRIX.md) tracks acceptance.

## Owner checklist

1. Review the default and blinded comparison screenshots. Return the comparison scores and any issues, including the affected screen and width.
2. Try the keyboard and screen-reader flows below. Record any missing, confusing or unintelligible announcements and review the Arabic audio clips.
3. Provide the target host and HTTPS origin, expected peak usage, contact access rules and acceptable latency and recovery limits. Identify a staging database for write and recovery tests. Credentials can stay in the deployment environment when you run the read-only check. [Deployment check](11_DIRECTORY_DEPLOYMENT.md#verify-the-deployment)
4. Agree the efficiency acceptance criteria against the paired results. The continuing OpenAI pilots estimated 53% fewer project tokens for Preferences, 56% fewer for Booking and 37% fewer for Arabic Directory against native HTML/CSS/JS. Including recurring Codex context, the savings were 4%, 10% and 6%. Each pilot used one paired trial. Use the blinded review to check quality for the artifacts being compared. [Benchmark evidence](../benchmark/README.md#continuing-codex-sessions)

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

1. Run `npm run compile` and `node benchmark/review-defaults.mjs`. Open the printed review index. It has 54 captures from Appointment, Workboard, Arabic Availability and Directory at phone and desktop widths, including a 320 CSS pixel view with doubled text.
2. Check hierarchy, readable labels, visible focus, separation between controls, and whether feedback makes the next step clear. Review the invalid, busy, empty and recovery states in the index. Use the live app for focus or browser validation messages that a screenshot cannot show.
3. For the blinded benchmark review, use the booking, directory and Preferences screenshot indexes and the same criteria for each variant. Record issues and whether they hinder task completion before opening the key or capture manifest. The results apply to the reviewed artifacts. [Preferences review evidence](../benchmark/README.md#reproduce) · [Directory review](../benchmark/README.md#arabic-directory) · [Booking review](../benchmark/README.md#mixed-language-booking)

For each app or blinded variant, mark hierarchy, legibility, focus cues and feedback as **Pass**, **Minor issue**, **Blocking issue** or **Unverified**. A blocking issue obscures a required control, label or status, or prevents the reviewer from completing the task. Record issues with the screenshot filename and visible effect. Use **Unverified** where the capture lacks the necessary state, such as a browser validation popup. Keep the variant letters in the first set of results so they can be matched to the capture manifest after review.

## Screen-reader review

Listen to the five Orca excerpts per session and record whether each expected phrase is complete, intelligible and spoken with appropriate Arabic pronunciation. [Current Orca recordings](https://github.com/tornikeshavishvili/SOLUI/actions/runs/52075986240) · [Earlier clip manifest](../benchmark/results/orca-arabic-playback-clips.json)

For Windows, use NVDA in an audio-capable desktop session. Record the browser, NVDA version, synthesizer and voice. Enable automatic language switching and use a synthesizer with Arabic support. Build the review apps from the repository root.

~~~sh
npm run compile
node dist/cli.js build examples/appointment.solui .solui/review-appointment
node dist/cli.js build examples/workboard.solui .solui/review-workboard
node dist/cli.js build examples/availability.solui .solui/review-availability --host examples/availability.host.js
node dist/cli.js build examples/directory.solui .solui/review-directory --host examples/directory.host.js
~~~

Run each preview in its own terminal and open its printed address.

~~~sh
node dist/cli.js serve .solui/review-appointment 8411
node dist/cli.js serve .solui/review-workboard 8412
node dist/cli.js serve .solui/review-availability 8413 --api examples/availability.api.mjs
~~~

Start Directory from PowerShell using a separate fixture database.

~~~powershell
$env:SOLUI_DIRECTORY_DATABASE = ".solui/review-directory-contacts.sqlite"
node dist/cli.js serve .solui/review-directory 8414 --api examples/directory.api.mjs
~~~

| App | Manual check |
| --- | --- |
| Appointment | Tab to Email address and submit `invalid` with a filled date. Listen for the error and verify focus moves to the invalid field. Enter `case@example.test`, submit, and confirm focus, the announcement and the browser tab title move to Confirmation. Return to booking and check the retained values. |
| Workboard | Open Add project with Enter and listen for the dialog name and first field. Dismiss with Escape and with Cancel on separate visits and check focus returns to Add project. Save a fixture project and listen for the success status. |
| Arabic Availability | Focus the date field and listen for `تاريخ الاستشارة`. Submit `2026-01-15` and listen for `التاريخ خارج نطاق الحجز. اختر يومًا آخر.`. Retry with `2030-01-15` and listen for `يتوفر موعد واحد.`. Record the language and intelligibility of each announcement. |
| Directory | Read the Find a teammate and Add a teammate headings in order. Tab through Name or team, Search, Full name, Team and Add teammate, then reverse the order with Shift+Tab. Search for `a` and then `Unmatched programme`. Listen for the validation and empty-result announcements. |

## Production deployment

Supply the target host and HTTPS origin, the roles allowed to search and create contacts, expected peak concurrency and directory size, and latency, memory and recovery budgets. Use the [deployment reference](11_DIRECTORY_DEPLOYMENT.md) for the measured fixture and recovery checks. Keep credentials and contact data in the deployment environment.
