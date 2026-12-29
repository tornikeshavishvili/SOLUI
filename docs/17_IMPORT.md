# Import existing designs and web pages

Use a local page or design you own or have permission to reproduce. The importer parses the source, packages referenced local assets, and writes an editable SOLUI app.

~~~sh
solui import path/to/index.html my-import
cd my-import
npm run dev
npm run verify
npm run compare:import
~~~

Pass `--trust-scripts` only for approved JavaScript that you intend to run in the imported app. The importer reads scripts during conversion and the generated host loads them when the app runs. Local classic scripts, modules, and statically named local module imports can be packaged. The generated preview and comparison restrict traffic to the local app. External API integration belongs in an approved host and proxy configuration.

## What the importer writes

- `app.solui` has a single document page with stable SOLUI IDs, original DOM IDs, editable native elements and text. The compiler renders the page directly as `body` for CSS that depends on the document structure. Existing CSS supplies the design. Use regular SOLUI declarations and the native `element` and `literal` declarations in the same page. In script-free pages the importer maps supported native modal commands to SOLUI `open` and `close` actions. [Native dialog commands](https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Elements/dialog)
- `imported.css` loads the imported stylesheets. Linked CSS and supported asset dependencies are packaged together under `assets/`. CSS media queries, labels, stock form controls, native disclosure, local anchors, SVG and author-defined element attributes are retained where supported. Responsive images retain supported local `srcset` candidates, `sizes`, and `picture` media rules.
- `host.js` is generated when trusted JavaScript is included. The standard SOLUI CLI can build, preview, inspect, verify and export the imported app.
- `import-report.toon` shows the source-to-SOLUI addresses, copied resources, and behaviors needing review. `.solui/reference/` stores the normalized input page and its own copy of the stylesheet, assets and trusted scripts so later app edits remain comparable with the original import.
- `scenarios.toon` starts with phone and desktop verification views. Add user flows using the rendered IDs from the report. `ONBOARDING.md` and `AGENTS.md` guide an AI through the project before editing.

HTML is parsed locally, without executing the input. Executable HTML event attributes, embedded frames and remote resources are excluded or reported. Only local dependencies contained under the input file's directory are packaged. The report flags unsupported HTML or metadata, malformed source sets, unpackaged candidates, form submissions and scripts that depend on unavailable inputs or original execution timing. Bare package imports, dynamic import expressions, backend code and remote services need their own integration. Inline styles are supported for compiled document pages. Preview still applies its existing same-origin and form-submission controls. [HTML parser](https://parse5.js.org/)

## Design inputs

Import an exported SVG directly to edit its supported vector elements and text in SOLUI. An export adapter can express a design as a JSON or TOON document with the same model used by HTML import. Declare any local CSS files in `styles` and approved JavaScript module files in `scripts`.

~~~toon
version: 1
title: Store design
lang: en
nodes[1]:
  - tag: main
    attrs:
      class: catalog
    children[1]:
      - tag: h1
        attrs:
          id: catalogHeading
        children[1]:
          - text: Open the catalog
~~~

Each node is either a `text` leaf or a named HTML or supported SVG `tag` with optional string `attrs` and `children`. The document can also specify `dir`, `htmlAttributes`, and `bodyAttributes`. SVG and structured exports preserve the design represented by the file. Live interactions require authored scenarios and the relevant behavior source.

## Compare with the reference

Run `solui compare-import <project> [scenarios.toon]`. It builds the current SOLUI app, opens both pages in the requested real browser views, and runs your scenarios on each side. Both views use the same SOLUI addresses. The read-only report shows errors and changes in measured geometry, visible text, color, font size, and selected image resources for up to 120 initially imported elements. Use `npm run verify` for the ordinary accessibility and browser checks as well. A comparison is scoped to the measured elements and supplied interactions. The report retains unverified areas, including manual accessibility, external resources, and subjective design quality.

An imported page can pass after deliberate changes if the owner accepts the reported differences or updates the reference under review. Keep the original material available for future comparisons.
