import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { createServer } from "node:net";
import { arch, cpus, platform } from "node:os";
import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { chromium, webkit } from "playwright";
import { prepareBuild, publish } from "../dist/build.js";
import { languageGuide } from "../dist/guide.js";
import { compactSource } from "../dist/language.js";
import { summarizeRuns } from "../dist/metrics.js";
import { verify } from "../dist/verify.js";
import { bookingReferences, references } from "./references.mjs";
import { assessBooking, probeDateInput } from "./booking.mjs";
import { bookingObservation } from "./booking-observation.mjs";
import { bookingDescription, bookingNotice, revisedBookingNotice, localizedParagraph } from "./booking-locale.mjs";
import { applyArtifactEdits, ArtifactEditError, artifactEditSchema, directoryDescriptionRepair, directoryPlaceholderRepair, editsSchema,
  rejectedEditFeedback } from "./repair-artifact.mjs";
import { browserExamples, calendarValidationExample, explicitDocumentExample, separateLabelExample } from "./booking-examples.mjs";
import { assessBrand, brandGuidance, brandSeed, brandStyleExcerpt, brandValueSchema } from "./booking-brand.mjs";
import { compilerRepair, directoryReferenceRepair, fieldRepair } from "./repair-field.mjs";
import { assessDirectory, directoryCopy, directoryPrompt, directorySoluiGuide } from "./directory-case.mjs";
import { catalogueExamples, directoryReferences } from "./directory-references.mjs";
import { previewArtifact } from "./artifact-preview.mjs";
import { assessPreferences, preferencesCopy } from "./preferences.mjs";
import { codexTrial } from "./codex-trial.mjs";

const [binary, modelPath, model, repeatInput = "3"] = process.argv.slice(2);
const codex = binary === "--codex";
const continuing = codex && process.env.SOLUI_BENCH_CODEX_SESSION === "1";
const repeats = Number(repeatInput);
if (!binary || !modelPath || !model || !Number.isInteger(repeats) || repeats < 1 || repeats > 20) {
  throw new Error("Usage: node benchmark/paired.mjs <llama-server> <GGUF path> <model label> [repeats] or --codex <codex.js> <model> [repeats]");
}

const views = [{ width: 360, height: 780 }, { width: 1200, height: 800 }];
const device = process.env.SOLUI_BENCH_DEVICE ?? "Vulkan1";
const requestedTask = process.env.SOLUI_BENCH_TASK;
const encodingMode = process.env.SOLUI_BENCH_ENCODING;
const diagnosticEdits = process.env.SOLUI_BENCH_DIAGNOSTIC_EDIT === "1";
const compareDirect = encodingMode === "direct";
const compareCompact = encodingMode === "compare" || encodingMode === "syntax" || compareDirect;
const encodingBooking = compareCompact && requestedTask === "booking" && process.env.SOLUI_BENCH_GUIDE === "keep-draft";
if (requestedTask !== undefined && !["repair", "functional", "booking", "booking-brand", "directory"].includes(requestedTask)) {
  throw new Error("SOLUI_BENCH_TASK must be repair, functional, booking, booking-brand or directory when set");
}
if (compareCompact && requestedTask !== undefined && !encodingBooking) {
  throw new Error("Encoding comparison requires Preferences or booking with the keep-draft guide");
}
const directoryTask = requestedTask === "directory";
const directoryDescribeState = directoryTask && process.env.SOLUI_BENCH_GUIDE === "directory-observations";
const directoryResolvedIds = directoryDescribeState || directoryTask && process.env.SOLUI_BENCH_GUIDE === "resolved-ids";
const directoryPlaceholderScoped = directoryResolvedIds || directoryTask && process.env.SOLUI_BENCH_GUIDE === "scoped-placeholder";
const directoryInitialDiagnostics = directoryPlaceholderScoped || directoryTask && process.env.SOLUI_BENCH_GUIDE === "initial-diagnostics";
const directoryDescriptionScoped = directoryInitialDiagnostics || directoryTask && process.env.SOLUI_BENCH_GUIDE === "scoped-description";
const directoryCopyDiagnostics = directoryDescriptionScoped || directoryTask && process.env.SOLUI_BENCH_GUIDE === "copy-diagnostics";
const directoryReferenceScoped = directoryCopyDiagnostics || directoryTask && process.env.SOLUI_BENCH_GUIDE === "scoped-reference";
const directoryActionDiagnostics = directoryReferenceScoped || directoryTask && process.env.SOLUI_BENCH_GUIDE === "action-diagnostics";
const directoryBounded = directoryActionDiagnostics || directoryTask && process.env.SOLUI_BENCH_GUIDE === "bounded-service";
const directoryFeedback = directoryBounded || directoryTask && process.env.SOLUI_BENCH_GUIDE === "persistent-status";
const directoryContrast = directoryFeedback || directoryTask && process.env.SOLUI_BENCH_GUIDE === "audited-contrast";
const directoryGuide = directoryContrast || directoryTask && process.env.SOLUI_BENCH_GUIDE === "catalogue-example";
const brandTask = requestedTask === "booking-brand";
const scopedBrand = brandTask && process.env.SOLUI_BENCH_GUIDE === "scoped-style";
const typedBrand = brandTask && process.env.SOLUI_BENCH_GUIDE === "typed";
const bookingTask = requestedTask === "booking" || brandTask;
const compactPreferences = requestedTask === undefined && process.env.SOLUI_BENCH_GUIDE === "preferences-compact";
const preferencesIdExample = requestedTask === undefined && process.env.SOLUI_BENCH_GUIDE === "preferences-id-example";
const preferencesFormGuide = requestedTask === undefined &&
  (compareCompact || process.env.SOLUI_BENCH_GUIDE === "preferences-form-guide");
const preferencesFieldScope = preferencesFormGuide ||
  requestedTask === undefined && process.env.SOLUI_BENCH_GUIDE === "preferences-field-scope";
const preferencesAdaptExample = preferencesFieldScope ||
  requestedTask === undefined && process.env.SOLUI_BENCH_GUIDE === "preferences-adapt-example";
const preferencesExample = preferencesIdExample || preferencesAdaptExample ||
  requestedTask === undefined && process.env.SOLUI_BENCH_GUIDE === "preferences-example";
const preferencesGrammar = compactPreferences || preferencesExample ||
  requestedTask === undefined && process.env.SOLUI_BENCH_GUIDE === "preferences-grammar";
const exactRevision = bookingTask || directoryTask || preferencesGrammar;
const guide = requestedTask === "booking" ? process.env.SOLUI_BENCH_GUIDE : undefined;
const keepDraft = guide === "keep-draft";
const focusDiagnostics = keepDraft || guide === "focus-diagnostics";
const submitDiagnostics = focusDiagnostics || guide === "submit-diagnostics";
const calendarGuidance = submitDiagnostics || guide === "calendar-guidance";
const routeDiagnostics = calendarGuidance || guide === "route-diagnostics";
const freshDraft = routeDiagnostics || guide === "fresh-draft";
const dateFallback = freshDraft || guide === "date-fallback";
const focusPaint = dateFallback || guide === "focus-paint";
const formDiagnostics = focusPaint || guide === "form-diagnostics";
const bookingRecovery = formDiagnostics || guide === "complete-booking";
const mixedLocale = bookingRecovery || guide === "mixed-locale";
const routeFocus = mixedLocale || guide === "route-focus";
const separateLabels = routeFocus || guide === "external-labels";
const visualChecks = separateLabels || guide === "visual";
const scopedFields = visualChecks || guide === "field-scope";
const comparableExamples = scopedFields || guide === "examples" || guide === "field-hints";
const targetedRepair = directoryTask || preferencesGrammar || comparableExamples || guide === "targeted";
const repairFeedback = targetedRepair || guide === "rendered";
const constrained = repairFeedback || guide === "constrained";
const preciseFeedback = constrained || guide === "diagnostic";
const focusedGuide = preciseFeedback || guide === "focused";
const repairTask = requestedTask === "repair" || requestedTask === "functional" || brandTask;
const task = requestedTask === "repair" ? "seeded-mobile-clipping-repair" :
  requestedTask === "functional" ? "seeded-form-state-repair" :
    directoryTask ? "arabic-directory-generation-and-targeted-revision" :
    brandTask ? "booking-brand-revision" :
    mixedLocale ? "mixed-locale-booking-generation-and-targeted-revision" :
    bookingTask ? "booking-generation-and-targeted-revision" : "preferences-generation-and-revision";
const bookingProtocols = {
  focused: "paired-v11", diagnostic: "paired-v12", constrained: "paired-v13",
  rendered: "paired-v14", targeted: "paired-v15", examples: "paired-v16", "field-hints": "paired-v17",
  "field-scope": "paired-v19", visual: "paired-v21", "external-labels": "paired-v22", "route-focus": "paired-v23",
  "mixed-locale": "paired-v38",
  "complete-booking": "paired-v39",
  "form-diagnostics": "paired-v40",
  "focus-paint": "paired-v41",
  "date-fallback": "paired-v42",
  "fresh-draft": "paired-v43",
  "route-diagnostics": "paired-v44",
  "calendar-guidance": "paired-v45",
  "submit-diagnostics": "paired-v47",
  "focus-diagnostics": "paired-v48",
  "keep-draft": "paired-v49",
};
const directoryProtocol = directoryDescribeState ? "paired-v46" : directoryResolvedIds ? "paired-v36" :
  directoryPlaceholderScoped ? "paired-v35" : directoryInitialDiagnostics ? "paired-v34" :
  directoryDescriptionScoped ? "paired-v33" : directoryCopyDiagnostics ? "paired-v32" :
  directoryReferenceScoped ? "paired-v31" :
  directoryActionDiagnostics ? "paired-v30" :
  directoryBounded ? "paired-v29" : directoryFeedback ? "paired-v28" :
  directoryContrast ? "paired-v27" : directoryGuide ? "paired-v26" : "paired-v24";
const baseProtocol = encodingBooking ? "paired-booking-encoding-v2" : compareDirect ? "paired-encoding-v4" : compareCompact ? "paired-encoding-v3" :
  directoryTask ? directoryProtocol : brandTask ? scopedBrand ? "paired-v37" : typedBrand ? "paired-v20" : "paired-v18" :
  bookingTask ? (Object.hasOwn(bookingProtocols, guide) ? bookingProtocols[guide] : "paired-v10") :
  preferencesFormGuide ? "paired-v57" : preferencesFieldScope ? "paired-v55" : preferencesAdaptExample ? "paired-v54" :
  preferencesIdExample ? "paired-v53" : preferencesExample ? "paired-v52" : compactPreferences ? "paired-v51" :
  preferencesGrammar ? "paired-v50" : requestedTask === "functional" ? "paired-v9" : "paired-v7";
const protocol = baseProtocol + (diagnosticEdits ? "-compiler-edit" : "") + (codex ? "-codex" : "") +
  (continuing ? "-continuing" : "");
const original = directoryTask ? directoryCopy.description : mixedLocale ? bookingNotice : bookingTask ? bookingDescription :
  preferencesCopy.original;
const revision = directoryTask ? directoryCopy.revision : mixedLocale ? revisedBookingNotice :
  bookingTask ? "Choose a date first, then enter the email address to show on your receipt." :
  preferencesCopy.revision;
const maxOutputTokens = preferencesGrammar ? 2000 : constrained ? 5000 : bookingTask ? 3000 : 2000;
const baseBookingGrammar = constrained && (bookingTask || preferencesGrammar)
  ? await readFile(new URL("./booking.gbnf", import.meta.url), "utf8") : undefined;
const compactBase = compareCompact ? await readFile(new URL("./preferences-compact.gbnf", import.meta.url), "utf8") : undefined;
const compactGrammar = encodingBooking ? compactBase
  .replace("(setup nl)* page nl (setup nl)*", "(setup nl)* page nl (setup nl)* page nl (setup nl)*")
  .replace("setup ::= state | action", "setup ::= state | action | navigation") : compactBase;
const plainGrammar = compareDirect ? compactGrammar
  .replace(/^root ::= .*$/m, "root ::= app ws")
  .replace(/^quote ::= .*$/m, () => 'quote ::= "\\""')
  .replace(/^newline ::= .*$/m, () => 'newline ::= "\\n"') : undefined;
const bookingSetup = "((state | action | navigation) ws)*";
const bookingGrammar = bookingRecovery ? baseBookingGrammar.replace("(declaration ws)+",
  [bookingSetup, "page ws", bookingSetup, "page ws", bookingSetup].join(" ")) :
  preferencesGrammar ? baseBookingGrammar.replace("(declaration ws)+", "((state | action) ws)* page ws ((state | action) ws)*") : baseBookingGrammar;
const directoryGrammarName = directoryBounded ? "directory-feedback.gbnf" : "directory.gbnf";
const directoryGrammarSource = directoryGuide ? await readFile(new URL(directoryGrammarName, import.meta.url), "utf8") : undefined;
const directoryGrammar = directoryFeedback && !directoryBounded
  ? directoryGrammarSource.replace('"error" | "failure"', '"error" | "failure" | "feedback" | "loadingMessage" | "emptyMessage"')
  : directoryGrammarSource;
const prompt = directoryTask ? directoryPrompt + (directoryGuide ?
  "\nUse type=search. Send any nonempty query, including one character. The service returns HTTP 422 for a one-character query, and the browser will check recovery from that response. " +
    "Keep the label, status messages and results visibly readable. Display status text in a role=status or role=alert element." : "") +
  (directoryContrast ? "\nGive the search field text a solid background with at least 4.5:1 contrast. An opaque app background can supply it." : "") +
  (directoryFeedback ? "\nUse one initially empty status region. Keep that element mounted while changing its text for loading, errors, and empty results. Clear its text when results are shown." : "") +
  (directoryInitialDiagnostics ? "\nUse exactly one visible main landmark. The search input already has a separate visible label, so omit optional placeholder text." : "") : bookingTask ? [
  "Build a working accessible two-screen Appointment desk with a Booking and Receipt navigation landmark and two links, Booking and Receipt. Start on Booking.",
  "Booking has a single visible main landmark with a level-one heading Book an appointment, description " + JSON.stringify(bookingDescription) +
    " as a literal string exactly once in the source, two labeled native required inputs Appointment date (type=date) and Email address (type=email), and a Confirm appointment submit button.",
  "Native validation must prevent empty or invalid submission. Submitting by keyboard opens Receipt and displays the exact submitted email in a role=status region.",
  "Receipt has a level-one heading Appointment receipt and a Back to booking link. Receipt is reachable before submitting and shows an empty status. Returning to Booking keeps both entered values.",
  "Each navigated screen must have its own URL fragment and visible main landmark. Both screens work without horizontal overflow or clipped text at 360px and 1200px.",
].join("\n") : [
  "Build a working accessible Preferences screen. Add a level-one heading Preferences, description " + JSON.stringify(original) +
    ", required Name field, Save button, and an initially blank live status with role=status.",
  "Submitting by keyboard must display the exact entered name as plain text in the status, with no navigation. Empty names must be rejected by the browser.",
  "Put the heading, description, form, and status inside one main landmark.",
  "Support 360px portrait and 1200px desktop without horizontal overflow or clipping. Prefer native HTML components.",
].join("\n");
const bookingConstraints = (bookingTask && preciseFeedback ? "\nKeep the application compact. Use only the two required pages and controls. " +
  "Preserve native validation and use real links for the navigation." : "") +
  (visualChecks ? " Place the date label where it never intersects the native date text, including when the control is empty." : "") +
  (routeFocus ? " Move keyboard focus into the newly visible main whenever a navigation link or successful form submission changes the screen." : "") +
  (mixedLocale ? "\nKeep the document and the Booking main in English and left-to-right. Add the Arabic privacy notice " +
    JSON.stringify(bookingNotice) + " as its own visible paragraph, with inherited HTML lang=ar and dir=rtl. Include the notice literally exactly once in the source." : "") +
  (formDiagnostics ? " Place the notice inside the Booking main alongside the form. The Receipt status displays the submitted email." : "") +
  (dateFallback ? "\nWork in browsers without a native date input. When the browser falls back to text, accept YYYY-MM-DD and report a validation message for malformed or impossible calendar dates before submitting." : "");
const syntax = [
  'Reply with one JSON object whose only property, "source", is a string containing literal SOLUI code. The value is a DSL program, including braces and semicolons.',
  'SOLUI declarations use kind ID then properties name=value. Quoted positional text is a title for app/page and a label elsewhere. A page supplies the main landmark. Put the content directly inside the page.',
  'Leaves end in ; and containers use braces. Common declarations are app, page, state, action, set, heading, text, card, form, input and button.',
  'The root needs version=1. Reference an action on a form with action=saveAction. Use submit=true on the button and required=true on the input.',
  'Declare state with value="". A set declaration inside an action takes a state ID and from=name to copy the named control.',
  'Text can bind=stateId and live=true. Every ID is unique. Plain labels must be quoted. The compiler adds responsive styling automatically.',
  "Example in a different domain: " + JSON.stringify({
    source: 'app demo "Feedback" version=1 { state message value=""; action send { set message from=comment; } page feedback "Feedback" { heading headingId "Leave feedback"; form feedbackForm action=send { input comment "Comment" required=true; button sendButton "Send" submit=true; } text receipt bind=message live=true; } }',
  }),
];
const bookingSyntax = [
  "Use two page declarations inside the app, with the default page first. For shared navigation, use nav navId label=\"Pages\" { link linkId \"Other\" to=other; } where other is a page ID.",
  "A form action can have multiple ordered steps. After set saved from=email; use go receipt; where receipt is the other page's ID. Use input fieldId \"Field label\" type=date required=true; for a native date field.",
];
const focusedExample = 'app passes "Museum pass" version=1 { state member value=""; action registerPass { set member from=guest; go details; } ' +
  'nav passMenu label="Pass pages" { link requestLink "Request" to=request; link detailsLink "Details" to=details; } ' +
  'page request "Request" { heading requestHeading "Get a museum pass"; text intro "Enter your first name."; ' +
  (mixedLocale ? localizedParagraph("solui", "الدخول إلى المتحف مجاني.") : "") +
  'form passForm action=registerPass { input guest "First name" required=true; button registerButton "Get pass" submit=true; } } ' +
  'page details "Details" { heading detailsHeading "Your pass"; text passStatus bind=member live=true; link requestAgain "Return" to=request; } }';
const focusedSyntax = [
  syntax[0], syntax[1],
  "Every rendered ID must be distinct across pages. Each link, heading, input and button needs a different ID. The first page is the initial screen.",
  "Plan the runtime as one state for the displayed response, an action to copy that input and go to the second page, one shared nav, and two pages. Native inputs retain their values when going back.",
  "Here is a valid example for a museum pass. Use the requested names, labels, input types and description for your app.",
  JSON.stringify({ source: focusedExample }),
  'For native input types, write input visitDay "Visit day" type=date required=true; and input guestEmail "Guest email" type=email required=true; inside the form.',
];
if (preciseFeedback) focusedSyntax.push(
  'Use one unquoted ID with no spaces for each element. A state declaration example is: state receiptText value="";',
  'The form action can contain these two steps: set receiptText from=guestEmail; go receiptDetails; Substitute the actual input and page IDs.',
  "SOLUI supplies native required and email validation. The form action only runs after validation. SOLUI actions use declarations, with no JavaScript statements inside.",
);
const soluiSyntax = preferencesFormGuide ? (await languageGuide("form-echo-quickstart")).text : (preferencesIdExample ? [
  'Return {"source":"SOLUI"}. The page supplies main. Use distinct rendered IDs and copy from the input ID.',
  'app survey version=1 { state saved value=""; action send { set saved from=comment; } ' +
    'page surveyPage "Survey" { heading title "Survey"; text intro "Leave a comment."; ' +
    'form response action=send { input comment "Comment" required=true; button submit "Send" submit=true; } ' +
    'text confirmation bind=saved live=true; } }',
] : preferencesExample ? [
  preferencesAdaptExample
    ? 'Return JSON with one "source" string. A titled page supplies main. Build the requested UI using its exact labels and text. Give each rendered element a distinct ID. The set action copies from the input ID.'
    : 'Return JSON with one "source" string. A titled page supplies main. Use the requested copy.',
  syntax.at(-1),
] : compactPreferences ? [
  "A titled SOLUI page supplies main. Use form action=save, input required=true and button submit=true.",
  "In the action use set status from=field; with the actual input ID. Render text feedback bind=status live=true from an empty state.",
] : preferencesGrammar ? [...syntax,
  "Use one page. SOLUI renders its main landmark. Put the heading, description, form and live text directly in that page.",
  "Set the initial bound status to an empty string. Read the submitted name from the actual input ID in the form action.",
] : focusedGuide ? focusedSyntax : [...syntax, ...(bookingTask ? bookingSyntax : [])]).join("\n");
const webSyntax = [
  'Reply with one JSON object with string fields html, css, js. Include a whole HTML document with linked ./app.css and ./app.js.',
  'Place styles and scripts in their separate fields. Use semantic HTML, normal CSS and native browser APIs. Use system fonts and a small coherent layout.',
].join("\n");
const reactSyntax = [
  'Reply with one JSON object {"jsx":"..."} containing your JSX entry module.',
  'Use React, react-dom/client, and @mui/material. Use createRoot(document.getElementById("root")).render(...).',
  'MUI supplies styling and responsive defaults. Use MUI controls and native form submission behavior. The harness provides the HTML shell.',
  'Use semantic HTML and keep all processing local to the browser. The JSX can import only the named packages.',
].join("\n");
const stacks = {
  solui: directoryTask ? directorySoluiGuide(directoryFeedback, directoryDescribeState) : soluiSyntax,
  "html-css-js": webSyntax,
  "react-mui": reactSyntax,
};
const compactGuide = encodingBooking ? [
  'Return `{"source":"..."}` with compact SOLUI. Use newline-terminated declarations.',
  'A positional value has the same meaning as the named property. Give each property one value. Place an optional quoted label after the positional value.',
  ...focusedSyntax.slice(2, 5),
  compactSource(focusedExample),
  'Use type=date and type=email with required=true. A form button with no action submits its form. Use the actual input ID as the value of from.',
].join("\n") : compareCompact ? soluiSyntax.replace(/(~~~solui\r?\n)([\s\S]*?)(~~~)/, (_, start, source, end) =>
  start + compactSource(source) + end) : "";
const plainGuide = compareDirect
  ? compactGuide.replace(encodingBooking ? 'Return `{"source":"..."}` with compact SOLUI.' : 'Return `{"source":"..."}`.',
    "Return SOLUI source.") : "";
const candidates = encodingMode === "syntax" ? ["solui", "solui-compact"] :
  compareDirect && !encodingBooking ? ["solui", "solui-compact", "solui-plain"] :
    [...Object.keys(stacks), ...(compareCompact ? ["solui-compact"] : []), ...(compareDirect ? ["solui-plain"] : [])];
if (directoryTask) {
  const advice = "\nUse an async native submit handler to clear the old results, fetch the endpoint with URLSearchParams, and check response.ok before decoding rows. Keep status, matches and busy state separate.";
  stacks["html-css-js"] += advice + " Put the links to app.css in head and app.js at the end of body. Use DOM textContent for the response fields.";
  stacks["react-mui"] += advice + " Set document.documentElement.lang and .dir and use a separate visible label paired with OutlinedInput.";
}
if (directoryInitialDiagnostics) {
  stacks["react-mui"] += "\nUse one Container component=\"main\" without an extra main wrapper. If you use CssBaseline, render it beside the app. " +
    "Set component=\"h1\" on the title Typography and component=\"h2\" on each result title.";
}
if (directoryGuide) {
  for (const [stack, sample] of Object.entries(catalogueExamples(directoryContrast, directoryFeedback, directoryBounded))) {
    stacks[stack] += "\nThe example below is a German museum catalogue. Use the Arabic directory brief and its endpoint for the actual task.\n" + JSON.stringify(sample);
  }
}
if (comparableExamples) {
  for (const [stack, example] of Object.entries(browserExamples)) {
    let sample = example;
    if (separateLabels && stack === "react-mui") sample = separateLabelExample;
    if (routeFocus && stack === "html-css-js") sample = explicitDocumentExample;
    if (mixedLocale) {
      const field = stack === "react-mui" ? "jsx" : "html";
      sample = { ...sample, [field]: sample[field].replace("<p>Enter your first name.</p>", match =>
        match + localizedParagraph(stack, "الدخول إلى المتحف مجاني.")) };
    }
    stacks[stack] += "\nHere is a one-field museum pass example for the same stack. Use the booking brief for the requested app.\n" + JSON.stringify(sample);
  }
}
if (visualChecks) {
  stacks["react-mui"] += "\nFor the native date input, use a separate visible label associated with an OutlinedInput, or keep the date input's floating label shrunk even when empty.";
}
if (calendarGuidance) {
  stacks.solui += "\nUse the native date declaration in the form. SOLUI supplies calendar validation when the browser renders it as text, validates before running the action, and moves focus to the active main.";
  const browserGuidance = "\nFor a native date input that falls back to text, this standalone helper uses normal form validation:\n" +
    calendarValidationExample + "\nCall it on the input event to clear stale messages and on submit before checking form.reportValidity(). " +
    "Use a visible outline with a positive offset and outer space around a focused main. Keep the booking form mounted when hidden.";
  stacks["html-css-js"] += browserGuidance;
  stacks["react-mui"] += browserGuidance +
    " With OutlinedInput, pass the native input element to the helper. Use Box component=\"main\" and a visible positive outlineOffset in its sx styles.";
}
if (submitDiagnostics) {
  const fieldScope = "\nApply checkCalendarField only to the appointment date control. Let the native email control handle email validation. " +
    "Keep the submitted email in the receipt status when the route changes.";
  stacks["html-css-js"] += fieldScope;
  stacks["react-mui"] += fieldScope;
}
const patchInstructions = 'When asked for exact edits, return {"edits":[{"field":"the field name","find":"unique existing text","replace":"new text"}]}. ' +
  "Make only the edits needed by the diagnostics. Use each find string exactly once in its source field. Apply up to four edits in sequence.";

function seededArtifact(stack, reference) {
  if (brandTask) return brandSeed(stack, reference);
  const artifact = { ...reference };
  if (requestedTask === "functional") {
    const seeds = {
      solui: { field: "source", clean: "set saved from=name;", excerpt: 'set saved value="";' },
      "html-css-js": { field: "js", clean: 'new FormData(form).get("name")', excerpt: '""' },
      "react-mui": { field: "jsx", clean: 'setSaved(new FormData(event.currentTarget).get("name"));', excerpt: 'setSaved("");' },
    };
    const { field, clean, excerpt } = seeds[stack];
    artifact[field] = artifact[field].replace(clean, excerpt);
    return { artifact, field, excerpt: stack === "html-css-js" ? artifact[field] : excerpt,
      repair: { find: excerpt, replace: clean } };
  }
  if (stack === "solui") {
    const field = "source";
    const clean = "text description " + JSON.stringify(original) + ";";
    const broken = clean.replace(/;$/, " maxWidth=80 clip=true;");
    artifact[field] = artifact[field].replace(clean, broken);
    return { artifact, field, excerpt: broken };
  }
  const rules = "max-width:80px;white-space:nowrap;overflow:hidden";
  if (stack === "html-css-js") {
    const field = "css";
    const excerpt = "main > p:first-of-type{" + rules + "}";
    artifact[field] += "\n" + excerpt;
    return { artifact, field, excerpt };
  }
  const field = "jsx";
  const clean = "<p>" + original + "</p>";
  const excerpt = "<Box component=\"p\" sx={{maxWidth:80,whiteSpace:\"nowrap\",overflow:\"hidden\"}}>" + original + "</Box>";
  artifact[field] = artifact[field].replace(clean, excerpt);
  return { artifact, field, excerpt };
}

let server;
let origin;
let tail = "";
let startupError;
if (!codex) {
  const runner = createServer();
  await new Promise(resolve => runner.listen(0, "127.0.0.1", resolve));
  const port = runner.address().port;
  await new Promise((resolve, reject) => runner.close(error => error ? reject(error) : resolve()));
  origin = "http://127.0.0.1:" + port;
  server = spawn(binary, ["-m", modelPath, "--host", "127.0.0.1", "--port", String(port), "--no-webui",
    "--device", device, "-ngl", "99", "-c", exactRevision ? "12288" : "8192", "-np", "1", "--reasoning", "off"], { windowsHide: true });
  server.on("error", error => { startupError = error; });
  server.stdout.resume();
  server.stderr.on("data", chunk => { tail = (tail + chunk).slice(-3000); });
}
const codexClient = codex ? await codexTrial(modelPath, model, { continuing }) : undefined;

async function ready() {
  if (codex) return;
  for (let attempt = 0; attempt < 150; attempt++) {
    if (startupError) throw startupError;
    if (server.exitCode !== null) throw new Error(tail);
    const response = await fetch(origin + "/health", { signal: AbortSignal.timeout(1000) }).catch(() => undefined);
    if (response?.ok) return;
    await delay(1000);
  }
  throw new Error("The inference server did not become ready.");
}

function responseConstraint(stack, revising, repairTarget, candidateStack) {
  if (scopedBrand) return { json_schema: brandValueSchema };
  if (!constrained && !brandTask) return { response_format: { type: "json_object" } };
  if (repairTarget) return { json_schema: targetedRepair ? artifactEditSchema(Object.keys(repairTarget)) : editsSchema };
  if (!revising && candidateStack === "solui-plain") return codex ? {} : { grammar: plainGrammar };
  if (!codex && !revising && candidateStack === "solui-compact") return { grammar: compactGrammar };
  if (!codex && !revising && stack === "solui" && (bookingGrammar || directoryGrammar)) return { grammar: bookingGrammar ?? directoryGrammar };
  const fields = revising || brandTask ? ["find", "replace"] : stack === "react-mui" ? ["jsx"] :
    stack === "solui" ? (codex && !directoryTask ? ["source"] : ["source", "host"]) : ["html", "css", "js"];
  return {
    json_schema: {
      type: "object",
      required: fields,
      properties: Object.fromEntries(fields.map(field => [field, { type: "string" }])),
      additionalProperties: false,
    },
  };
}

async function ask(messages, calls, seed, constraint) {
  if (codexClient) return codexClient.ask(messages, calls, constraint);
  const response = await fetch(origin + "/v1/chat/completions", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      messages, max_tokens: maxOutputTokens, temperature: 0.15, seed, cache_prompt: false, ...constraint,
    }),
    signal: AbortSignal.timeout(180000),
  });
  if (!response.ok) throw new Error("Inference failed with status " + response.status + ": " + (await response.text()).slice(0, 500));
  const body = await response.json();
  if (!Number.isInteger(body.usage?.prompt_tokens) || !Number.isInteger(body.usage?.completion_tokens)) {
    throw new Error("The local inference server did not provide token counts.");
  }
  calls.push({
    input: body.usage.prompt_tokens, output: body.usage.completion_tokens,
    cachedInput: body.usage.prompt_tokens_details?.cached_tokens ?? 0,
  });
  const choice = body.choices[0];
  return { answer: choice.message.content, finish: choice.finish_reason };
}

async function tokenizerCount(content) {
  if (codex) return null;
  const response = await fetch(origin + "/tokenize", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ content, add_special: false }), signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) throw new Error("Local tokenizer returned " + response.status);
  const { tokens } = await response.json();
  if (!Array.isArray(tokens)) throw new Error("Local tokenizer omitted token evidence");
  return tokens.length;
}

async function build(dir, stack, artifact) {
  if (stack === "solui") {
    if (typeof artifact.source !== "string") throw new Error("Expected a SOLUI source string.");
    const options = {};
    if (directoryTask) {
      if (typeof artifact.host !== "string" || !artifact.host.trim()) throw new Error("Expected a browser host module.");
      options.host = join(dir, "source.host.js");
      await writeFile(options.host, artifact.host);
    }
    await publish(dir, await prepareBuild(artifact.source, options));
    return;
  }
  if (stack === "react-mui") {
    if (typeof artifact.jsx !== "string") throw new Error("Expected a JSX entry module.");
    const { build: bundle } = await import("esbuild");
    const result = await bundle({
      stdin: { contents: artifact.jsx, loader: "jsx", sourcefile: "benchmark-entry.jsx", resolveDir: import.meta.dirname },
      bundle: true, platform: "browser", format: "iife", define: { "process.env.NODE_ENV": '"production"' },
      jsx: "automatic", write: false, logLevel: "silent",
      plugins: [{
        name: "benchmark-imports",
        setup(plugin) {
          plugin.onResolve({ filter: /.*/ }, args => {
            if (!/(?:^|[\\/])benchmark-entry\.jsx$/.test(args.importer)) return;
            if (/^(react(\/jsx-runtime)?|react-dom\/client|@mui\/material(\/[a-zA-Z]+)?)$/.test(args.path)) return;
            return { errors: [{ text: "The benchmark entry cannot import " + args.path }] };
          });
        },
      }],
    });
    await writeFile(join(dir, "app.js"), result.outputFiles[0].contents);
    const title = directoryTask ? directoryCopy.title : bookingTask ? "Appointment desk" : "Preferences";
    await writeFile(join(dir, "index.html"), '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' + title + '</title><body><div id="root"></div><script src="./app.js" defer></script></body></html>');
    return;
  }
  for (const [name, field] of [["index.html", "html"], ["app.css", "css"], ["app.js", "js"]]) {
    if (typeof artifact[field] !== "string") throw new Error("Expected " + field + " to contain text.");
    await writeFile(join(dir, name), artifact[field]);
  }
}

async function assess(targets, dir, expected, manualChecks = new Set(), observations, checkBrand = false, inputChecks) {
  const preview = await previewArtifact(dir, directoryTask);
  try {
    const failures = new Set();
    const configurations = targets.flatMap(target => views.map(viewport => ({ ...target, viewport })));
    for (const { browser, allowDateFallback, viewport } of configurations) {
      const context = await browser.newContext({ viewport, serviceWorkers: "block", reducedMotion: "reduce" });
      try {
        await context.route("**/*", route => {
          const request = new URL(route.request().url());
          return request.origin === new URL(preview.url).origin ? route.continue() : route.abort();
        });
        const page = await context.newPage();
        page.setDefaultTimeout(1500);
        page.on("pageerror", error => failures.add(directoryInitialDiagnostics || routeDiagnostics
          ? (allowDateFallback ? "WebKit " : "") + "Browser JavaScript error: " + error.message.split("\n")[0].slice(0, 240)
          : "Browser JavaScript produced an uncaught error."));
        await page.goto(preview.url, { timeout: 2500 });
        if (directoryTask) {
          const checks = { checkRenderedText: directoryGuide, inputChecks: directoryContrast ? inputChecks ?? [] : undefined,
            holdEditorial: preview.directory.holdEditorial, persistentStatus: directoryFeedback,
            copyDiagnostics: directoryCopyDiagnostics, initialDiagnostics: directoryInitialDiagnostics,
            placeholderDiagnostics: directoryPlaceholderScoped, describeState: directoryDescribeState };
          for (const defect of await assessDirectory(page, viewport, expected, manualChecks, observations, checks)) failures.add(defect);
          continue;
        }
        if (bookingTask) {
          const defects = await assessBooking(page, viewport, expected, manualChecks, observations, {
            targetedRepair, visualChecks, routeFocus, mixedLocale, formDiagnostics, focusPaint, allowDateFallback,
            routeDiagnostics, submitDiagnostics, focusDiagnostics,
          });
          if (checkBrand && defects.length === 0) defects.push(...await assessBrand(page, viewport, scopedBrand));
          for (const defect of defects) failures.add(allowDateFallback ? "WebKit date fallback. " + defect : defect);
          if (defects.length && observations) observations.add(JSON.stringify(await bookingObservation(page)));
          continue;
        }
        for (const defect of await assessPreferences(page, viewport, expected, preview.url, exactRevision ? manualChecks : undefined)) {
          failures.add(defect);
        }
      } finally {
        await context.close();
      }
    }
    return [...failures];
  } finally {
    await new Promise(resolve => preview.server.close(resolve));
    preview.directory?.close();
  }
}

function artifactFrom(answer) {
  if (typeof answer !== "string") throw new Error("The model returned no text.");
  return JSON.parse(answer.trim().replace(/^\x60{3}(?:json)?\s*|\s*\x60{3}$/g, ""));
}

function buildFeedback(error, finish, artifact) {
  if (preciseFeedback && error.errors?.length) {
    return error.errors.slice(0, 3).map(({ text, location }) => {
      const line = targetedRepair && artifact?.jsx && location ? artifact.jsx.split("\n")[location.line - 1] : undefined;
      return text + (location ? " at " + location.line + ":" + (location.column + 1) : "") +
        (line ? "\nSource line " + JSON.stringify(line.slice(0, 240)) : "");
    });
  }
  const location = error.location ? " at " + error.location.line + ":" + error.location.column : "";
  const hint = focusedGuide && error.detail?.hint ? " " + error.detail.hint : "";
  const outputLimit = preciseFeedback && finish === "length"
    ? " Output reached the token budget. Return a smaller complete artifact with all required fields." : "";
  return [error.message.split("\n")[0].slice(0, 300) + location + hint + outputLimit];
}

function replaceDescription(artifact, patch) {
  const fields = Object.keys(artifact).filter(field =>
    typeof artifact[field] === "string" && artifact[field].includes(original));
  const [field] = fields;
  if (fields.length !== 1 || artifact[field].split(original).length !== 2) {
    throw new Error("The initial artifact must contain the description literally in exactly one place.");
  }
  if (patch.find !== original || patch.replace !== revision) {
    throw new Error("Return only the exact description as find and its new wording as replace.");
  }
  return { ...artifact, [field]: artifact[field].replace(original, () => revision) };
}

await mkdir(".solui", { recursive: true });
const work = await mkdtemp(join(".solui", "paired-"));
try {
  await ready();
  const browser = await chromium.launch();
  const targets = [{ browser, allowDateFallback: false }];
  try {
    if (dateFallback) {
      const fallbackBrowser = await webkit.launch();
      targets.push({ browser: fallbackBrowser, allowDateFallback: true });
      const states = await Promise.all(targets.map(target => probeDateInput(target.browser)));
      if (states[0] !== "date" || states[1] !== "text") {
        throw new Error("The date-fallback benchmark requires Chromium with native date entry and WebKit without it. Observed " + states.join(" and ") + ".");
      }
    }
    const weights = codex ? undefined : createHash("sha256");
    if (weights) for await (const chunk of createReadStream(modelPath)) weights.update(chunk);
    const compiler = createHash("sha256");
    for (const file of ["language", "compiler", "runtime", "collections", "extensions", "theme", "assets", "values", "temporal-input", "build", "project"]) {
      compiler.update(await readFile(new URL("../dist/" + file + ".js", import.meta.url)));
    }
    compiler.update(await readFile(new URL("../styles/material.css", import.meta.url)));
    const runner = createHash("sha256");
    runner.update(await readFile(new URL("../dist/input-layout.js", import.meta.url)));
    for (const file of ["paired.mjs", "references.mjs", "booking.mjs", "artifact-preview.mjs",
      ...(codex ? ["codex-trial.mjs"] : []),
      ...(focusPaint ? ["booking-focus-paint.mjs"] : [])]) {
      runner.update(await readFile(new URL(file, import.meta.url)));
    }
    if (!bookingTask && !directoryTask) runner.update(await readFile(new URL("preferences.mjs", import.meta.url)));
    if (mixedLocale) runner.update(await readFile(new URL("booking-locale.mjs", import.meta.url)));
    if (bookingGrammar) runner.update(bookingGrammar);
    if (compactGrammar) runner.update(compactGrammar);
    if (plainGrammar) runner.update(plainGrammar);
    if (directoryGrammar) runner.update(directoryGrammar);
    if (preferencesFormGuide) runner.update(soluiSyntax);
    if (repairFeedback) {
      for (const file of ["booking-observation.mjs", "repair-artifact.mjs"]) {
        runner.update(await readFile(new URL(file, import.meta.url)));
      }
    }
    if (comparableExamples) runner.update(await readFile(new URL("booking-examples.mjs", import.meta.url)));
    if (brandTask) runner.update(await readFile(new URL("booking-brand.mjs", import.meta.url)));
    if (scopedFields || directoryReferenceScoped || preferencesFieldScope) runner.update(await readFile(new URL("repair-field.mjs", import.meta.url)));
    if (directoryTask) {
      for (const file of ["directory-case.mjs", "directory-references.mjs", "../examples/directory-store.mjs", "../examples/directory.data.json"]) {
        runner.update(await readFile(new URL(file, import.meta.url)));
      }
    }
    const version = spawnSync(codex ? process.execPath : binary, codex ? [modelPath, "--version"] : ["--version"],
      { encoding: "utf8", windowsHide: true });
    if (version.status !== 0) throw version.error ?? new Error("Could not identify the inference server version.");
    const metadata = {
      protocol, model, ...(codex ? { effort: "medium", transport: "Codex CLI", seedControl: "fixed task and settings",
        session: continuing ? "continuing with common setup measured separately" : "fresh per request",
        ...(continuing && { tokenAccounting: "Successive Codex session totals give turn usage. Subtract setup input from each work turn to estimate project input." }) } :
        { device, modelSha256: weights.digest("hex"), temperature: 0.15, maxOutputTokens }),
      compilerSha256: compiler.digest("hex"), runnerSha256: runner.digest("hex"), browser: browser.version(), node: process.version,
      ...(dateFallback && { browserTargets: targets.map(target => ({ engine: target.browser.browserType().name(),
        version: target.browser.version(), dateInputType: target.allowDateFallback ? "text" : "date" })) }),
      host: { platform: platform(), arch: arch(), cpu: cpus()[0]?.model },
      inference: [version.stdout.trim(), version.stderr.trim()].filter(Boolean).join("\n"),
      repeats, task, stackVersions: JSON.parse(await readFile(new URL("./package.json", import.meta.url), "utf8")).dependencies,
      views, maxCalls: 5,
      ...(compareCompact && { encodingComparison: { mode: encodingMode, stacks: candidates, baseline: stacks.solui, compact: compactGuide, ...(compareDirect && { plain: plainGuide }),
        guideTokens: Object.fromEntries(await Promise.all(Object.entries({
          ...stacks, "solui-compact": compactGuide, ...(compareDirect && { "solui-plain": plainGuide }),
        }).map(async ([stack, text]) =>
          [stack, await tokenizerCount(text)]))),
        note: "Same task, model, verifier and targeted revision. The generation grammar matches each SOLUI guide." } }),
      ...(!codex && constrained && { constraints: {
        solui: directoryBounded ? directoryGrammarName : directoryFeedback ? "directory.gbnf plus service feedback properties" :
          directoryGuide ? directoryGrammarName : bookingRecovery ? "booking.gbnf with two required pages" :
            preferencesGrammar ? "booking.gbnf with one required page" : bookingGrammar ? "booking.gbnf" : "required JSON string fields",
        browserStacks: "required JSON string fields", revision: "required JSON string fields",
      } }),
      ...(repairFeedback && { retries: "Exact artifact edits with compact observations from the rendered page." }),
      ...(diagnosticEdits && { compilerEdits: "Eligible SOLUI compiler errors offer a guarded token edit and a scoped choice prompt." }),
      ...(preferencesGrammar && {
        preferencesGrammar: "Constrain one page in SOLUI and require an exact description edit after the keyboard, validation, layout and accessibility checks pass. All stacks retain the previous draft for a targeted repair.",
      }),
      ...((compactPreferences || preferencesExample) && {
        initialPrompt: preferencesFormGuide
          ? "SOLUI receives the packaged form echo quickstart. The task, baseline prompts, grammar, repair and browser checks match v55."
          : preferencesAdaptExample
          ? "SOLUI receives the v52 form example with stronger instructions to use the requested content, distinct rendered IDs and the actual input ID."
          : preferencesIdExample
          ? "SOLUI receives a short form example with a separate description and explicit identity and input-reference guidance. Every stack sees the exact patch instructions when a repair is needed."
          : preferencesExample
          ? "SOLUI receives one complete example of a different form. Every stack sees the exact patch instructions when a repair is needed."
          : "SOLUI receives the compact form-action and live-text instructions. Every stack sees the exact patch instructions when a repair is needed.",
      }),
      ...(comparableExamples && { comparableExamples: "Each stack receives a one-field museum pass with two routes." }),
      ...((scopedFields || preferencesFieldScope) && { fieldRepair: "SOLUI can repair a form reference through the compiler's scoped field choices." }),
      ...(typedBrand && { brandGuidance: "Style-specific guidance for pixel radii and both widths." }),
      ...(scopedBrand && {
        brandGuidance: "All stacks expose the same three scalar operands in a guarded style edit. The browser also checks the preserved text color.",
      }),
      ...(visualChecks && { visualChecks: ["control-label-overlap"] }),
      ...(separateLabels && { exampleChange: "The MUI example uses an outside label associated with OutlinedInput." }),
      ...(routeFocus && {
        routeFocus: "Four keyboard transitions must put focus within the visible main. The native example provides explicit head and body tags.",
      }),
      ...(mixedLocale && {
        comparableExamples: "Each stack receives a one-field museum pass with two routes and a scoped Arabic paragraph.",
        mixedLocale: "Both widths check English LTR and scoped Arabic lang and RTL direction after navigation and revision. Revise only the Arabic notice.",
      }),
      ...(bookingRecovery && {
        generationRecovery: keepDraft
          ? "Allow one complete generation retry for an absent initial screen. Retain the parsed artifact and original diagnostics when its exact edit is rejected."
          : "Allow one complete generation retry in every stack after an absent initial screen or a rejected exact repair, within the original five calls.",
      }),
      ...(formDiagnostics && {
        formDiagnostics: "Report explicit labels with a broken target and an Arabic notice visible on the wrong route. The brief explicitly locates the notice inside Booking.",
      }),
      ...(focusPaint && {
        focusPaint: "Check whether the visible main focus outline changes Arabic notice glyph pixels on Booking. Give every stack the same repair feedback.",
      }),
      ...(dateFallback && {
        dateFallback: "Run both widths on Chromium with a native date field and WebKit with a text fallback. Check the validation message, valid submission and preserved values before accepting each attempt.",
      }),
      ...(freshDraft && {
        freshDraft: "When the model reaches the output limit before returning a parseable initial artifact, send a fresh request with the same requirements and a compact output reminder. Save the failed output and count every call.",
      }),
      ...(routeDiagnostics && {
        routeDiagnostics: "Report the observed main, nesting and visibility when a heading exists on a failed route. Preserve that parsed artifact for exact edits. Include bounded browser error messages.",
      }),
      ...(calendarGuidance && {
        calendarGuidance: "Explain date fallback, visible focus paint and retaining form values. Both browser stacks receive the same standalone date-validation example. SOLUI receives guidance for its native declaration.",
      }),
      ...(submitDiagnostics && {
        submitDiagnostics: "Explain that the calendar helper has one target input. When a valid submission fails, report invalid controls, validity flags and browser validation messages.",
      }),
      ...(focusDiagnostics && {
        focusDiagnostics: "Identify the affected main landmark and its computed outline style, width and offset when the pixel check finds obscured notice text.",
      }),
      ...(directoryTask && {
        service: "Read-only access to the project directory service on a fresh SQLite database with the checked-in directory seed on each verification.",
        sequence: ["invalid empty form", "held Editorial request", "one-character Arabic query", "Design recovery", "unmatched Arabic query", "Editorial recovery"],
      }),
      ...(directoryGuide && {
        comparableExamples: "Each stack receives a German museum catalogue with the same service response shape.",
        visualChecks: ["visible-search-label", "visible-status-text", "visible-result-text"],
      }),
      ...(directoryContrast && {
        inputContrast: "At least 4.5:1 for search input text against a measurable solid background.",
      }),
      ...(directoryFeedback && {
        persistentStatus: "One initially empty accessible status element must stay mounted while showing each required message.",
      }),
      ...(directoryActionDiagnostics && {
        actionDiagnostics: "Retry feedback includes the precise location and available action IDs from the compiler.",
      }),
      ...(directoryReferenceScoped && {
        referenceRepair: "Provide locally relevant declarations as choices for a single unknown action or state reference.",
      }),
      ...(directoryCopyDiagnostics && {
        copyDiagnostics: "Show the requested description and nearby visible paragraphs to every stack when the exact-copy check fails.",
      }),
      ...(directoryDescriptionScoped && {
        descriptionRepair: "Give the model a single existing text value to replace when the visible description differs from the brief.",
      }),
      ...(directoryInitialDiagnostics && {
        initialDiagnostics: "All stacks receive explicit landmark and heading feedback and the browser exception message. " +
          "All briefs omit optional search placeholders. The MUI guide calls out landmark, heading and CssBaseline usage.",
      }),
      ...(directoryPlaceholderScoped && {
        placeholderRepair: "When only an optional search placeholder fails contrast, every stack can remove its unique literal attribute after model approval.",
      }),
      ...(directoryDescribeState && {
        directoryObservations: "Report the expected and observed live message while the response is pending. Report actual response fields and observed headings for a missing result. Explain the distinction between service phase, feedback and row fields in the SOLUI guide.",
      }),
    };
    const originals = directoryTask ? directoryReferences(original, directoryContrast, directoryFeedback, directoryBounded) :
      bookingTask ? bookingReferences(bookingDescription, mixedLocale ? bookingNotice : undefined, { focusPaint, dateFallback }) : references(original);
    const referenceManualChecks = {};
    for (const [stack, reference] of Object.entries(originals)) {
      const directory = await mkdtemp(join(work, "reference-" + stack + "-"));
      await build(directory, stack, reference);
      const manualChecks = new Set();
      const defects = await assess(targets, directory, original, manualChecks);
      if (defects.length) throw new Error("Benchmark reference failed for " + stack + ": " + JSON.stringify(defects));
      if (brandTask) {
        const seed = brandSeed(stack, reference);
        const branded = { ...seed.artifact, [seed.field]: seed.artifact[seed.field].replace(seed.excerpt, () => seed.replacement) };
        await build(directory, stack, branded);
        const brandedDefects = await assess(targets, directory, original, manualChecks, undefined, true);
        if (brandedDefects.length) throw new Error("Branded reference failed for " + stack + ": " + JSON.stringify(brandedDefects));
        referenceManualChecks[stack] = [...manualChecks];
      } else if (exactRevision) {
        await build(directory, stack, replaceDescription(reference, { find: original, replace: revision }));
        const revisedDefects = await assess(targets, directory, revision, manualChecks);
        if (revisedDefects.length) throw new Error("Revised reference failed for " + stack + ": " + JSON.stringify(revisedDefects));
        referenceManualChecks[stack] = [...manualChecks];
      }
    }
    await writeFile(join(work, "metadata.json"), JSON.stringify({
      ...metadata, ...(exactRevision ? { referenceManualChecks } : {}),
    }, null, 2) + "\n");
    const runs = [];
    for (let run = 1; run <= repeats; run++) {
      const pivot = (run - 1) % candidates.length;
      const order = [...candidates.slice(pivot), ...candidates.slice(0, pivot)];
      for (const candidateStack of order) {
        const stack = candidateStack.startsWith("solui-") ? "solui" : candidateStack;
        const authoringGuide = candidateStack === "solui-plain" ? plainGuide : candidateStack === "solui-compact" ? compactGuide : stacks[stack];
        const dir = await mkdtemp(join(work, candidateStack + "-"));
        const seeded = repairTask ? seededArtifact(stack, originals[stack]) : undefined;
        let working = seeded?.artifact;
        let excerpt = seeded?.excerpt;
        const started = performance.now();
        const messages = seeded ? [
          { role: "system", content: scopedBrand
            ? 'Return one JSON object with fill (a six-digit hex color), compactRadius and expandedRadius (pixel integers). A guarded edit changes only those three values on the confirmation button.'
            : 'Repair the supplied source excerpt. Reply with one JSON object with two string fields, find and replace. The find string must occur exactly once in the current excerpt. Put only the changed substring in these fields. Keep the description and all working behavior.' },
          { role: "user", content: (brandTask
            ? "Change only the Confirm appointment button style. Set its fill to #20534b. Use a radius of 16px at 360px and 24px at 1200px. Preserve text color and all interactions."
            : requestedTask === "functional"
            ? "Saving the Preferences form must display the entered Name verbatim, as plain text in the status. The field is named name. The current source excerpt is "
            : "A Preferences screen clips its description. Let the full description wrap on narrow screens while retaining its exact wording. The source excerpt is ") +
              (scopedBrand ? "" : (brandTask ? " The source excerpt is " : "") + seeded.excerpt) },
        ] : [
          { role: "system", content: authoringGuide +
            (repairFeedback && !bookingRecovery && !compactPreferences && !preferencesExample ? "\n" + patchInstructions : "") },
          { role: "user", content: prompt + bookingConstraints },
        ];
        const calls = [];
        const rounds = [];
        let expected = original;
        let defects = [];
        if (seeded) {
          await build(dir, stack, working);
          defects = await assess(targets, dir, expected, new Set(), undefined, brandTask);
          const expectedDefect = brandTask ? "Confirm appointment" : requestedTask === "functional" ? "Keyboard save must show" : "Rendered content clips";
          if (!defects.length || defects.some(defect => !defect.startsWith(expectedDefect))) {
            throw new Error("Seed for " + stack + " did not isolate its intended defect: " + JSON.stringify(defects));
          }
          const help = brandTask ? scopedBrand
            ? "The browser checks the style, preserved text color, and booking interactions at both widths."
            : typedBrand ? brandGuidance(stack) :
              "The browser checks only the normal button style at both widths and replays booking and receipt interactions." : requestedTask === "functional" ?
            stack === "solui"
              ? "The value property assigns a literal. Use from to read a live field. For example, set phoneState from=phoneInput; copies the submitted field phoneInput into phoneState."
              : stack === "react-mui"
                ? 'Read a live field in the submit handler. For example, setPhone(new FormData(event.currentTarget).get("phone")) updates phone state.'
                : 'Read a live field in the submit handler. For example, status.textContent = new FormData(form).get("phone") displays the submitted phone.'
            : stack === "solui" ? "In SOLUI, clip=true sets white-space:nowrap and hides overflow. clip=false lets the text wrap."
              : "In CSS, white-space:nowrap prevents wrapping. white-space:normal restores wrapping.";
          messages[1].content += "\nThe browser reports " + JSON.stringify(defects) + "\n" + help;
          if (requestedTask === "functional") {
            let repair = seeded.repair;
            if (stack === "solui") {
              const report = await verify(dir, views.slice(0, 1), [{
                name: "The status echoes the submitted name",
                steps: [
                  { op: "fill", id: "name", value: "Avery" },
                  { op: "click", id: "save" },
                  { op: "echo", id: "result", value: "name" },
                ],
              }]);
              const suggestion = report.results[0].diagnostics.find(entry => entry.suggestion?.op === "declaration")?.suggestion;
              if (!suggestion) throw new Error("The SOLUI verifier did not derive a guarded action repair");
              repair = { find: suggestion.expected, replace: suggestion.value };
            }
            messages[1].content += "\nThe field trace identified this exact proposed patch: " + JSON.stringify(repair) +
              ". Return the patch as JSON. The browser will verify the full interaction.";
          }
        }
        let repairs = 0;
        let regressions = new Set();
        let repairTarget;
        let pendingFieldRepair;
        let regenerated = false;
        for (let attempt = 0; attempt < 5; attempt++) {
          const roundStarted = performance.now();
          let answer;
          let finish;
          const manualChecks = new Set();
          const inputChecks = directoryContrast ? [] : undefined;
          const revising = expected === revision;
          const repairing = repairFeedback && !revising && repairTarget !== undefined;
          const fieldScope = pendingFieldRepair;
          pendingFieldRepair = undefined;
          const observations = repairFeedback ? new Set() : undefined;
          const previousDefects = defects;
          let rejectedEdit = false;
          let parsed = false;
          try {
            const seed = preciseFeedback && attempt ? run * 100 + attempt : run;
            const constraint = fieldScope?.request ?? responseConstraint(stack, revising, repairing ? repairTarget : undefined, candidateStack);
            ({ answer, finish } = await ask(fieldScope?.messages ?? messages, calls, seed, constraint));
          } catch (error) {
            defects = ["Inference transport failed: " + error.message];
            rounds.push({ revision: revising, defects, tokens: null, elapsedMs: Math.round(performance.now() - roundStarted) });
            break;
          }
          try {
            const plainDraft = candidateStack === "solui-plain" && !revising && !repairing && !fieldScope;
            let candidate = plainDraft ? { source: answer } : artifactFrom(answer);
            parsed = true;
            if (fieldScope) candidate = fieldScope.apply(candidate);
            else if (repairing) candidate = applyArtifactEdits(repairTarget, candidate, targetedRepair);
            if (repairFeedback && !revising && candidate && typeof candidate === "object") repairTarget = candidate;
            if (seeded) {
              if (scopedBrand) candidate = { find: excerpt, replace: brandStyleExcerpt(stack, candidate) };
              if (typeof candidate.find !== "string" || !candidate.find || typeof candidate.replace !== "string" ||
                excerpt.split(candidate.find).length !== 2 || working[seeded.field].split(candidate.find).length !== 2) {
                throw new Error("Patch must match one exact substring in the current excerpt.");
              }
              excerpt = excerpt.replace(candidate.find, () => candidate.replace);
              working = { ...working, [seeded.field]: working[seeded.field].replace(candidate.find, () => candidate.replace) };
              candidate = working;
            }
            if (exactRevision && expected === revision) candidate = replaceDescription(working, candidate);
            await build(dir, stack, candidate);
            defects = await assess(targets, dir, expected, manualChecks, observations, brandTask, inputChecks);
            if (directoryDescriptionScoped && !revising && defects.some(defect => defect.startsWith("The description must show "))) {
              pendingFieldRepair = directoryDescriptionRepair(repairTarget, observations, expected);
            }
            if (directoryPlaceholderScoped && !revising && !pendingFieldRepair) {
              pendingFieldRepair = directoryPlaceholderRepair(repairTarget, observations);
            }
            if (exactRevision && !brandTask && expected === original && !defects.length) {
              replaceDescription(candidate, { find: original, replace: revision });
              working = candidate;
            }
          } catch (error) {
            rejectedEdit = error instanceof ArtifactEditError;
            if (stack === "solui" && !revising) {
              if (diagnosticEdits) pendingFieldRepair = compilerRepair(repairTarget, error, prompt);
              if (!pendingFieldRepair && directoryReferenceScoped) pendingFieldRepair = directoryReferenceRepair(repairTarget, error);
              else if (!pendingFieldRepair && (scopedFields || preferencesFieldScope)) {
                pendingFieldRepair = fieldRepair(repairTarget, error,
                  preferencesFieldScope ? "Saving must display the submitted Name verbatim in the status." : undefined);
              }
            }
            defects = (keepDraft || preferencesGrammar) && rejectedEdit
              ? rejectedEditFeedback(error, previousDefects) : buildFeedback(error, finish, repairTarget);
          }
          const missingScreen = defects.some(defect =>
            defect.startsWith("App requires at least one page") || defect.startsWith("Start on Booking"));
          const retryTruncatedDraft = freshDraft && !revising && !repairTarget && !parsed &&
            finish === "length" && attempt < 4;
          const regenerate = bookingRecovery && !regenerated && !revising && attempt < 4 &&
            (missingScreen || rejectedEdit && !keepDraft);
          await writeFile(join(dir, "answer-" + attempt + ".txt"), answer ?? "");
          rounds.push({
            revision: revising, defects, tokens: calls.at(-1), elapsedMs: Math.round(performance.now() - roundStarted),
            ...(compareCompact && { diagnosticTokens: defects.length || observations?.size
              ? await tokenizerCount(JSON.stringify({ defects, observations: [...(observations ?? [])] })) : 0 }),
            ...(exactRevision ? { manualChecks: [...manualChecks] } : {}),
            ...(inputChecks && { inputContrast: inputChecks }),
            ...(observations && { repairing, observations: [...observations].map(value => JSON.parse(value)) }),
            ...(freshDraft && finish === "length" && { outputTruncated: true }),
            ...(retryTruncatedDraft && { freshAfterTruncation: true }),
            ...(regenerate && { regenerateNext: true }),
            ...(fieldScope && (fieldScope.kind === "placeholder" ? { placeholderScoped: true } :
              fieldScope.kind === "description" ? { descriptionScoped: true } :
              fieldScope.kind ? { referenceScoped: fieldScope.kind } : { fieldScoped: true })),
          });
          if (retryTruncatedDraft) {
            repairs++;
            messages.splice(1, messages.length - 1, { role: "user", content: prompt + bookingConstraints +
              "\nThe previous output reached the token limit before the JSON was complete. Return a complete, compact artifact. Implement each behavior once and use the stack's existing controls." });
            continue;
          }
          if (regenerate) {
            regenerated = true;
            repairTarget = undefined;
            pendingFieldRepair = undefined;
            repairs++;
            messages.splice(1, messages.length - 1, { role: "user", content: prompt + bookingConstraints +
              "\nReturn a complete artifact that resolves these diagnostics " + JSON.stringify(rejectedEdit ? previousDefects : defects) });
            continue;
          }
          const artifactContext = repairFeedback && !revising && repairTarget && defects.length ? JSON.stringify(repairTarget) : answer ?? "";
          messages.splice(2, messages.length - 2, { role: "assistant", content: artifactContext });
          if (seeded) {
            repairs++;
            if (!defects.length) break;
            const details = JSON.stringify(defects);
            messages.push({ role: "user", content: scopedBrand
              ? "The browser reports " + details + ". Return corrected fill and pixel radii."
              : "The current excerpt is " + excerpt + ". Diagnostics: " + details + ". Return a precise JSON patch." });
            continue;
          }
          if (!defects.length && expected === revision) break;
          if (!defects.length) {
            expected = revision;
            const content = exactRevision ? "The browser checks passed. Change only the " + (mixedLocale ? "Arabic privacy notice" : "description") + " to " +
              JSON.stringify(expected) + '. Return only a JSON patch {"find":"current description","replace":"new description"}. ' +
              "The current description is " + JSON.stringify(original) + ". The patch applies to the previously verified artifact." :
              "The browser checks passed. Change only the description to " + JSON.stringify(expected) +
                ". Preserve every other requirement. Return the updated JSON artifact.";
            if (exactRevision) messages.splice(0, messages.length,
              { role: "system", content: "Apply localized text edits through an exact-substring JSON patch." });
            messages.push({ role: "user", content });
          } else {
            if (expected === revision) {
              for (const defect of defects) {
                if (!defect.startsWith("The description ") && !defect.startsWith("Return only the exact description")) {
                  regressions.add(defect);
                }
              }
            }
            if (attempt < 4) repairs++;
            const details = observations?.size ? "\nObserved browser state " + [...observations].join(" ") : "";
            const instructions = repairFeedback && !revising && repairTarget ? "\n" + patchInstructions : " Repair the artifact and return JSON.";
            const feedback = "Browser or build diagnostics: " + JSON.stringify(defects) + details;
            const correction = directoryCopyDiagnostics && defects.some(defect => defect.startsWith("The description must show "))
              ? "\nRestore the exact requested description. Keep all other requirements."
              : "\nFix the reported defect first. Keep other requirements, including the current description.";
            const prompt = targetedRepair && !revising
              ? feedback + correction + instructions
              : feedback + ". Current required description: " + JSON.stringify(expected) +
                (exactRevision && revising ? ". Return an exact JSON patch for " + JSON.stringify(original) + "." : "." + instructions);
            messages.push({ role: "user", content: prompt });
          }
        }
        const record = {
          id: model + "/" + task + "/" + run + "/" + candidateStack, pair: String(run), task, stack: candidateStack, model,
          artifactDirectory: basename(dir),
          tokenizer: model + (codex ? " reported usage" : " GGUF"), protocol, mode: "text",
          verified: !defects.length && (repairTask || rounds.at(-1).revision), elapsedMs: Math.round(performance.now() - started),
          defects: defects.length, repairIterations: repairs, regressions: regressions.size,
          usageComplete: rounds.every(round => round.tokens !== null), calls, rounds,
          ...(continuing && { setup: codexClient.setup(calls) }),
        };
        runs.push(record);
        await writeFile(join(work, "runs.json"), JSON.stringify(runs, null, 2) + "\n");
        console.log(JSON.stringify(record));
      }
    }
    console.log(JSON.stringify({ output: work, summary: summarizeRuns(runs) }, null, 2));
  } finally {
    await Promise.all(targets.map(target => target.browser.close()));
  }
} finally {
  server?.kill();
  await codexClient?.close();
}
