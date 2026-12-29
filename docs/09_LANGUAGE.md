# SOLUI language reference

SOLUI v1 describes web interfaces, state, and actions. The compiler emits HTML, CSS, and a browser module. Trusted application JavaScript supplies external services and custom components.

## Onboarding

Complete onboarding before your first edit. Read the project's `AGENTS.md`, README, package scripts, SOLUI entry and included modules. Locate its styles, assets, integration adapters, and verification scenarios. Start with the source and tests involved in the task. Use `solui guide` to list the authoritative language topics and read the ones that govern the change.

- An `app` contains routes, state, actions, collections, services, and reusable components. A `page` supplies the main landmark. Keep rendered IDs stable so source lookup, tests, and repairs address the same elements. Read the grammar, application declarations, actions, and style or component topics relevant to the task.
- `solui build` emits HTML, CSS, and a JavaScript runtime. The browser owns state and interaction. A trusted host module registers external providers and components. With the REST proxy, the browser calls a named same-origin operation and the server reads credentials from its environment. Use the credential variable name when editing a contract.
- Use `solui source` to locate a declaration, `solui plan` to estimate layout before rendering, and `solui inspect` to observe actual browser output. Edit the authored source or use guarded repair. Treat compiled files as generated output.
- Run the project's baseline scenarios. After editing, build and rerun the affected scenarios and relevant existing checks. Use the browser result for acceptance and identify subjective or manual checks that still need review.

Before editing, identify the entry file, the declarations and integrations involved, and the command and expected result that will verify the change. For the generated catalog starter, use `npm run verify` for fixture-based tests and `solui guide rest-proxy-quickstart` for live API configuration.

## Configuration formats

SOLUI-owned structured inputs accept both TOON and JSON. Use the `.toon` extension for TOON. The generated starter uses it for the proxy contract, local fixtures, and browser scenarios. TOON and JSON pass through the same schema validators. The language source remains `.solui`. [TOON specification](https://github.com/toon-format/spec/blob/main/SPEC.md)

Use `solui config config.toon config.json` to produce JSON when a downstream tool requires it, or reverse the extensions to migrate to TOON. The converter writes a new file. App build manifests, `package.json`, server environment files, and REST request and response bodies keep their existing formats. `solui verify --report <file>` writes JSON or TOON by extension. `solui export --proof <file>` reads either format.

## Grammar

~~~ebnf
source      = declaration ;
declaration = identifier identifier [ "=" value ] [ string ] { property }
              ( ";" | leaf_end | "{" { declaration } "}" ) ;
property    = [ "@" ] identifier "=" value ;
value       = string | number | boolean | identifier ;
boolean     = "true" | "false" ;
identifier  = ( letter | "_" ) { letter | digit | "_" | "-" } ;
~~~

Identifiers use ASCII letters. Strings use JSON quoting and escapes. Put Unicode content inside strings. Numbers are finite decimal literals and can use fractions or exponents. Bare identifiers denote text except for the two booleans. A hash begins a line comment outside strings. Source locations count lines and columns from one and UTF-16 offsets from zero.

A single positional string before named properties sets title on an app or page and label elsewhere. A leaf ends at a semicolon, a newline before the next declaration, a closing brace, or the end of input. Braces enclose children. A named property may continue on a following line. Duplicate properties and invalid references produce compile errors.

A positional value after the ID is available for these declarations. A quoted label can follow it.

| Declaration | Implicit property |
| --- | --- |
| state, set | value |
| include | file |
| use, slot | component |
| form | action |
| link | to |
| repeat, table | collection |
| image, video, audio | src |

The named forms are equivalent. For example, `form f=save { … }` and `form f action=save { … }` compile identically. `solui compact <source> <new-source>` converts one entry or module to compact syntax and drops comments. It writes a new file. Building, source lookup, patching, and guarded repair accept both syntax forms.

`solui fix-syntax <source> <new-source>` copies the source with one redundant assignment removed when the earlier assignment has the same value. This applies to named properties, inline styles, and properties supplied first in positional form. Preserve a conflicting assignment until the intended value is selected. Use `solui build` to verify the resulting program.

A build error can contain an `edit` with the original token, its exact source range and compiler-derived choices. Use the app requirements to choose. Save the edit and the selected string as `{"edit":{...},"choice":"home"}` and run `solui apply-diagnostic <source> <choice.json> <new-source>`. Use the source file named by the diagnostic for an included module. The command checks the original token and writes a new file. Build again and run the affected browser scenarios to check the choice. Applications can use `applyDiagnosticEdit` directly to prepare the same edit before verification.

A button inside a form defaults to submitting that form when it declares neither an action nor a submit value. An explicit action still creates an action button, and an explicit `submit` value still controls its original behavior.

~~~solui
app feedback "Feedback" version=1 theme=auto {
  state response value="";
  action record { set response from=comment; }
  page home "Feedback" {
    heading title "Send feedback";
    form feedbackForm action=record {
      textarea comment "Comment" required=true;
      button submit "Send" submit=true;
    }
    text response bind=response live=true;
  }
}
~~~

## Form echo quickstart

Return `{"source":"..."}`. A SOLUI `page` supplies the main landmark. Put its content directly inside it. Use the requested text, distinct IDs and the actual input ID in `from`.

~~~solui
app survey version=1 {
  state r value="";
  action save { set r from=n; }
  page home "Survey" {
    heading h "Survey"; text d "Leave a comment.";
    form f action=save { input n "Comment" required=true; button b "Send" submit=true; }
    text s bind=r live=true;
  }
}
~~~

## Compact form quickstart

Return SOLUI source. A SOLUI `page` supplies the main landmark. Put its content directly inside it. Use the requested copy and distinct rendered IDs. Read a submitted control by its actual input ID. A form button without an action uses native submission.

~~~solui
app poll version=1{
state result=""
action send{
set result from=reply
}
page home "Poll"{
heading question "Your response"
form answer=send{
input reply "Response" required=true
button sendReply "Send"
}
text status bind=result live=true
}
}
~~~

## Spatial quickstart

Use a row, stack or grid for flow. To place a fixed box, declare a positioned ancestor and logical offsets relative to it.

~~~solui
app geometry version=1 brand=false{
page home "Composition"{
heading title "Composition"
stack panel @position=relative @width="100%" @maxWidth=240 @height=120 @bg=surfaceContainer{
stack tile @position=absolute @x=16 @y=24 @width=48 @height=32 @bg=primary
}
}
}
~~~

Use `solui plan <source> [options.json] --rows` for a scoped report before the browser. Use `--against <candidate>` to compare two revisions. Use `--changes <changes.json>` to preview a batch of exact property or declaration edits on the current project. The file contains the same `changes` array accepted by `repair-project`. For a selected pair, pass `relations` with `from` and `to` IDs to get gaps and intersection. Browser verification checks the predicted outcome after compilation.

Set `includeText: true` in the planning options when a task needs visible labels or estimated font sizes. The report includes up to 120 characters per public label and flags truncation. Bound state, collection field values and private text are excluded.

## Application declarations

| Declaration | Meaning |
|---|---|
| app | Root with version 1. The title defaults to the first page's title. Accepts lang, dir, theme, accent, icon and brand. |
| page | A route with a title and a browser main landmark. The first page is the entry route. In a multi-page app, the browser title uses the current page title and language. |
| nav | Labeled header navigation containing links to pages. |
| state | One scalar value. It can be edited and bound to the view. |
| collection | Keyed item declarations with named scalar fields. |
| message | Strings keyed by language. Lookup tries the most specific tag first, then progressively less specific tags. |
| component | A reusable subtree with one visual root and optional typed parameters. |
| action | Ordered steps that update data or perform effects. |
| service | A request contract with status, result and optional error, busy, failure, timeout, timeoutMessage and feedback properties. |
| color | A color role with a light or dark six-digit hex override. |
| style | Reusable styling. Child at declarations override it for compact, medium and expanded widths. |

Top-level declarations and rendered elements have separate ID namespaces. Instances prefix rendered descendants with their instance path. Path segments normally join with --. A join that would form the reserved row separator uses ~ at that boundary, as in results--item~name. Repeated children append the row key after --item--. Inspection and repair resolve repeated IDs to their template declarations.

## Projects and modules

Run `solui import <local-document> <new-directory>` to convert a local web page, SVG, or structured design into a SOLUI project. The generated app uses `document=true` for a single body page. The `element` declaration emits a supported native HTML or SVG tag with optional `attrs` supplied as a JSON object string. A `literal` emits editable text without adding a wrapper. Run `solui compare-import <project>` to compare the browser output with the saved reference. [Import guide](17_IMPORT.md)

Put reusable declarations in a .solui file with a module root and version=1. In the app or another module, an include declaration names a relative file. Imports stay within the app entry file's directory tree, including when files are linked. A module contributes its children to the application's shared declaration namespace. The compiler reports duplicate includes and cycles.

~~~solui
app dashboard "Dashboard" version=1 {
  include screens file="views/dashboard.solui";
}
~~~

The source command and verification reports give the original filename and location. Use repair-project with the entry file, repair JSON and a fresh destination directory to apply changes across modules. It verifies the combined candidate and writes the project source files with their original layout. Continue to supply custom CSS, media and host modules through the corresponding build options.

A param accepts type string, number, or boolean and can declare a default. To reference an argument in a template property, write the exact string "$paramName". Two leading dollar signs keep a literal dollar sign. A use declaration names the component and supplies its arguments.

## Components

Stack arranges elements vertically, row wraps elements, grid creates responsive columns and card groups related content. Cards support default, outlined, elevated and tonal variants. Headings accept levels one through six. Text can show a literal, message, state binding or repeated field. Set live=true or use a supported live role to announce status. A repeat shows keyed rows and supports filtering, sorting, an empty state and a grid layout. A table displays the selected collection columns through native table semantics.

Rendered table cells use the table ID, column ID and row key. For example, roster--name--item--atlas identifies the name cell for the Atlas record. Inspection can trace that cell to its column. Mark a column private to omit its values in browser inspection.

Forms support input, textarea and select. Inputs accept text, date, time, email, number, URL, telephone, search, checkbox and password. Use required, min, max, step, minLength, maxLength and pattern where supported by the control. Select requires option children. Input and change properties bind actions to their browser events. Bind synchronizes a control with state. Buttons support submit, action, disabled, disabledWhen, variants and icons.

Give each option a value and exactly one of label or message. An option message uses the language declared on the option or inherited from the select. The submitted value stays the same across translations.

Browsers with native date and time controls use those controls. When a browser exposes either declared type as a text field, SOLUI supplies the ISO entry format and checks the calendar value, range and step before submission. Fallback fields accept ASCII digits and the digits of the field's effective language, using the separators shown in the format hint. The field keeps the typed digits and submits ASCII digits in the ISO value. Fallback time ranges can wrap past midnight.

Dialog uses the browser modal and keyboard behavior. Menu uses native disclosure. Image, audio and video load packaged local assets. Supply alt text for meaningful images and captions for video with speech. When toggles a subtree based on scalar equality. It disables hidden form fields. Slot names a trusted renderer and can display fallback content. Progress can show a fixed or bound value. Badge and divider provide emphasis and separation.

## Actions

| Step | Operation |
|---|---|
| set | Assign a scalar literal or a named form field to state. |
| toggle, add | Toggle a boolean or add a number to numeric state. |
| append, edit, remove | Create, change or remove collection rows. Edit and remove need a key. Append can generate one. |
| go | Change the page and focus its main region. |
| open, close, focus, reset | Control a dialog, focus an element or reset a form. |
| request | Call a trusted provider with explicit named arguments. |

A service can set timeout in milliseconds and provide a localized timeoutMessage. A timed-out request clears busy state, reports an error and aborts the provider signal. The browser ignores any later result from that request. The external system controls whether an operation that was already accepted can be canceled.

A service can run a named action with `onSuccess`, `onEmpty`, `onError`, or `onTimeout`. An empty result is an empty collection or an empty string. The runtime commits the result, status, and any feedback before running the selected action. Each request can run one outcome action. A canceled or superseded request runs none. A timeout uses `onTimeout` when declared, or `onError` otherwise. Declare a service `timeout` to use `onTimeout`.

~~~solui
service search status=status result=products onEmpty=showMissing;
action showMissing { open productNotFound; }
~~~

Outcome actions can read app state and schedule another service request. They have no current form or collection row, so use state for data carried across the async boundary. The compiler rejects automatic request cycles. The catalog starter uses `onEmpty` to open its dismissible dialog and keeps its existing provider.

A trusted provider can throw the result of window.solui.serviceError with a localized message up to 256 characters. The runtime uses it as the service's displayed error text. Use fixed messages chosen by the host for known outcomes such as invalid input or a duplicate record. The service's failure text covers other failures.

Set `feedback` to a distinct text state and bind an always-present `text` with `live=true` to it. The service clears the old message when a request starts and writes `loadingMessage` if it is still pending after 150 ms. It uses `emptyMessage` or `successMessage` on completion and leaves the region empty when that message is omitted. Errors use the same message as the optional `error` state. A service with a scalar result can use `announceResult=true` in place of `successMessage`. Enable it for results intended for display and announcement. The region stays in the document before and during the request. [W3C technique for status messages](https://www.w3.org/WAI/WCAG22/Techniques/aria/ARIA22)

A native number input keeps a numeric state numeric when binding directly or assigning through a form action. An empty or invalid draft in a bound field leaves the last valid numeric state in place. Native form validation still applies. A form action assigning an empty or invalid number to a numeric state reports an error. Reading the field into a text state or passing it as a request argument uses the input's text.
| emit | Dispatch a named event for trusted host code. |

Action values can read "$state.name", "$form.field" and "$item.field". The special "$item.key" refers to the enclosing row key. Mutations validate collection rows and keys before committing.

## REST proxy quickstart

A SOLUI service can call a named same-origin REST operation. Use `solui proxy proxy.toon <operation>` to load the operation contract. The equivalent JSON input is accepted.

- Declare the upstream's origin and, if needed, the server environment variable for its bearer token or API key.
- Declare the operation's method and path. `query` and `body` map upstream field names to browser argument names. A `{name}` path segment reads the argument with that name.
- Select the public response fields explicitly. The response may be a JSON object or a list of objects. Convert projected list entries to SOLUI rows in the host service provider when its result is a collection.
- The browser calls `POST /api/solui/<operation>` with a JSON object of arguments. The proxy builds the upstream request and keeps its credentials on the server.
- Use `--proxy proxy.toon` on the local server and verifier. Use `--proxy-fixtures fixtures.toon` for offline verification, or `--proxy-env .env` to read private server credentials for a connected server.

[Starter and full proxy configuration](15_STARTER_AND_REST_PROXY.md)

## Styles, localization, and edits

Set `maxWidth` on `app` to cap the width of the main area and app bar. For example, `maxWidth="76rem"` makes that constraint available to both the browser and the planner. Numbers use CSS pixels. Patch it through an address such as `app/studio`.

Styles accept `position=relative` and `position=absolute`, logical offsets `x` and `y` in pixels or CSS length units, an integer `layer` for z-order, and `columns` for a grid with equal tracks. An absolute child's offsets use the nearest positioned ancestor. With inherited RTL direction, positive `x` measures from the right. Apply responsive overrides with `at compact`, `at medium` and `at expanded`.

Prefix a style property with `@` to set it directly on a visual element. For example, `stack mark @position=absolute @x=16 @y=8 @width=48 @height=32 @bg=primary` places a filled box in a positioned ancestor. Direct style values override the referenced style, including its breakpoint rules. Use a named style for reusable values or viewport-specific overrides. Use the rendered ID and a property like `@x` to patch a direct style value.

Lookup and patch IDs of the form `style/styleId` and `style/styleId/compact` address the source style or a breakpoint override. A style change reports affected rendered IDs. `solui plan <source> [options.json] [--against <candidate>]` predicts layout and compares an edit by those IDs before browser verification. [Prediction contract](13_AI_NATIVE_LAYOUT.md)

Material colors follow the accent seed. Theme can be light, dark or auto. The default stylesheet sits in the `solui-defaults` cascade layer, so explicitly declared styles take priority for colors, typography, spacing, alignment, sizing and layout. A trusted CSS file can define additional styles, fonts and animations. Use the assets build option to package an approved local asset directory. The browser layout uses logical sizing and spacing in right-to-left and left-to-right directions.

Default navigation underlines the current page. The default theme uses system colors and visible borders for filled buttons, elevated cards and dialogs in forced-colors mode. Set `forcedColors` to `"active"` in a verification view to check these states while preserving the chosen viewport and browser. [Forced-colors behavior](https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/At-rules/@media/forced-colors)

Set lang and dir on a page, component instance, container, or individual rendered element to mark mixed-language content. Descendants inherit the enclosing language and direction. A message uses its local language. For `zh-Hant-TW`, lookup tries `zh-Hant-TW`, `zh-Hant`, then `zh`. Translation keys are case-insensitive. Supply a single translation per key. Direction accepts ltr, rtl or auto. A component parameter named lang or dir retains its meaning on the instance. Its value can be used on a declaration inside the component. [Language lookup](https://www.rfc-editor.org/rfc/rfc4647#section-3.4) · [Language of parts](https://www.w3.org/WAI/WCAG22/Understanding/language-of-parts.html) · [HTML direction](https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Global_attributes/dir)

Scoped browser inspection reports the selected element's declared language after inheritance, its computed direction, and its visible status text.

A requirement property associates a rendered element with an externally defined requirement. Mark a declaration private to omit its content from inspection text. Repair uses source IDs and expected values. A null expected value inserts a property. A null replacement removes a property. Every edited candidate must compile, and guarded repair also requires the supplied browser checks to pass.

For a failed assertion on bound text, the verifier lists the action steps that write the value. Use their addresses in the source and repair commands. For example, action/book/0 refers to the first step in the book action. Guard the present property value before editing a step.

An unknown action, page or state reference can report `reference.kind`, `reference.names` and `reference.expected` alongside the source location. Use these fields to propose a declared ID for the in-scope literal, then rebuild and verify the result. Unknown properties report the property token, its enclosing declaration and a bounded list of recognized properties under `property.choices`.

A scenario step like `{"op":"rendered","id":"summary","value":true}` requires a rendered box with visible CSS, nonzero opacity through its ancestors and a nonempty area after overflow clipping. An expected value of false also accepts an absent element. The verifier waits for the requested state and reports the element and requirement if it fails.

A failed scenario can include up to six recent browser events from the current document. The trace records pointer arrival coordinates, click and submit targets, and native validation events. Events inside private regions stay out of the report.

Browser verification checks visible HTML labels that explicitly reference a form control. A broken association reports the label target and identifies a nested native control when present. For a trusted component, the finding links to the owning slot.

Full-page verification reports horizontal document overflow when no SOLUI element already explains it. The diagnostic records the route, document width and viewport width. This covers overflow from CSS decorations and markup without a SOLUI ID.

A scenario step like `{"op":"accessible","id":"email","role":"textbox","name":"Email address"}` checks the browser's computed role and accessible name. Omit the name to check the role alone. Set lang to check the declared language after inheritance. Use this to verify labels, landmarks, dialogs and live regions in the relevant interaction state.

A scenario step like `{"op":"tab","id":"email"}` presses Tab from the browser's current focus and requires focus to land on email. Set `"value":"previous"` to use Shift+Tab. This checks the order selected by the browser, including tab order inside native dialogs.

The `text` step waits for an element's trimmed text to match. Pair it with `rendered` when the text must also be visible to the user.

If a native modal makes a bound live region inert, SOLUI waits 150 ms after the dialog's close event before applying the latest text. This gives focus and accessibility events time to settle. State and collection changes commit during the action as usual. [Native modal behavior](https://developer.mozilla.org/en-US/docs/Web/API/HTMLDialogElement/showModal)

A button with `disabledWhen` can also use `focusableWhenDisabled=true` to retain keyboard focus while its action is unavailable. The browser reports it as disabled, and SOLUI blocks clicks and form submissions through it. This is useful for temporary request states. [ARIA disabled behavior](https://developer.mozilla.org/en-US/docs/Web/Accessibility/ARIA/Reference/Attributes/aria-disabled)

Guarded repair also accepts a declaration operation. Give it a rendered ID or action step address, the exact expected declaration text and the replacement declaration with the same ID. Supply null to remove the declaration. The compiler validates references and the browser suite checks the resulting app before the command saves the source.

In guarded repair, a scenario step like `{"op":"preserve","id":"email","properties":["value","width","style:padding"]}` measures the original element and compares the candidate at the same scenario step in every configured browser view. Supported properties are visible, width, height, text, value, lang, and style followed by a colon and a CSS property. Width and height are rounded to CSS pixels. A difference blocks saving and reports the affected element and property names. Measurements stay in the repair process. Original-app scenarios run through their last preservation step, so use an isolated service for scenarios that write data.

Version 1 remains the source format for all current examples. Unsupported version numbers produce a compile error. Incompatible language changes require a new version and migration instructions.

The file-based compiler reads regular source files up to 16 million UTF-8 bytes each, with a combined budget of 32 million bytes across the entry file and its includes. Comments and in-memory edits count toward these budgets. Individual and expanded sources still have their four-million-character limits.
