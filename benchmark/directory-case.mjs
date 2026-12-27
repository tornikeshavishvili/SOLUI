import { AxeBuilder } from "@axe-core/playwright";

export const directoryCopy = {
  title: "دليل الفريق",
  description: "ابحث بالاسم أو الفريق.",
  revision: "اكتب اسم أحد الزملاء أو اسم الفريق للعثور على جهات الاتصال المطابقة في الدليل.",
  field: "الاسم أو الفريق",
  submit: "بحث",
  loading: "جارٍ البحث…",
  error: "تعذر البحث. تحقق من الاسم وحاول مرة أخرى.",
  empty: "لا توجد نتائج.",
};

export const directoryPrompt = [
  "Build an accessible right-to-left Arabic team directory. Set the document language to ar and direction to rtl.",
  "Use one main landmark with the level-one heading " + JSON.stringify(directoryCopy.title) + ", a description " +
    JSON.stringify(directoryCopy.description) + " (exactly once as a literal), and a native form.",
  "Give the required search field the visible accessible label " + JSON.stringify(directoryCopy.field) +
    " and the submit button the label " + JSON.stringify(directoryCopy.submit) + ". Enter in the field must submit the form. An empty field must be rejected before any request.",
  "Call the supplied GET /api/directory?q=QUERY with the submitted text, URL encoded. It returns a JSON array of {key,fields:{name,team}}. A non-OK HTTP response means search failed.",
  "Display every match as a result with its name as a level-two heading and its team as text. Results must come from the response.",
  "While waiting, show " + JSON.stringify(directoryCopy.loading) + " as a live status and disable only the submit button. For a failed request, show " +
    JSON.stringify(directoryCopy.error) + " as a live status or alert. For a successful empty response, show " + JSON.stringify(directoryCopy.empty) + " as a live status.",
  "Clear outdated matches and status. Keep the query editable and let the same form recover after either a failure or an empty response, without reloading.",
  "Use a coherent layout with no page overflow or clipped content at 360px and 1200px. Use only the supplied service and local assets.",
].join("\n");

export const directorySoluiGuide = (persistentStatus, describeState = false) => [
  'Return one JSON object with string fields "source" (SOLUI code) and "host" (browser JavaScript).',
  'Use app appId "Title" version=1 lang=ar dir=rtl { ... }. Inside it declare state stateId value=idle;, state busyId value=false;, state errorId value=""; and collection rowId {}.',
  persistentStatus
    ? 'Declare service lookup status=stateId result=rowId busy=busyId feedback=errorId loadingMessage="Loading" emptyMessage="Empty" failure="Error";. Use action search { request lookup q="$form.query"; } with the actual input name.'
    : 'A service connects them, e.g. service lookup status=stateId result=rowId busy=busyId error=errorId failure="Error";. Use action search { request lookup q="$form.query"; } with the actual input name.',
  'A page is page pageId "Title" { ... }. Declare heading headingId "Title";, text introId "Copy"; and form formId action=search { input query "Label" type=search required=true; button submitId "Send" submit=true disabledWhen=busyId; }.',
  persistentStatus
    ? 'Bind the feedback state with text feedbackText bind=errorId live=true; outside every condition.'
    : 'Render status with when waiting state=stateId equals=loading { text waitingLabel "Loading" live=true; }. Use analogous when blocks for error and empty, and text alertId bind=errorId live=true; for the error. A condition can contain repeat and other elements.',
  'For results use when ready state=stateId equals=success { repeat items collection=rowId { card entry { heading nameId field=name level=2; text teamId field=team; } } }. IDs for nodes must be unique.',
  ...(describeState ? [
    "The service status state holds the phase (idle, loading, error, empty or success). Use that phase in when. Bind the live text to the separate feedback state, which starts empty and holds the translated message.",
    "The service response puts name and team in each row's fields object. Inside repeat, use field=name and field=team to read those values directly. The row key identifies the record.",
  ] : []),
  'In host use window.solui.provide("lookup", ["q"], async ({q}, signal) => { const response = await fetch(URL, {signal}); if (!response.ok) throw new Error("Search failed"); return response.json(); });. Use the service ID and request field name from your source and build the URL with URLSearchParams.',
].join("\n");

export async function openDirectoryFixture() {
  const { openDirectory } = await import("../examples/directory-store.mjs");
  const directory = openDirectory(":memory:");
  let editorialHold;
  return {
    holdEditorial() {
      const { promise, resolve } = Promise.withResolvers();
      editorialHold = promise;
      return () => {
        if (editorialHold === promise) editorialHold = undefined;
        resolve();
      };
    },
    async search(request, response) {
      const url = new URL(request.url, "http://localhost");
      if (request.method !== "GET" || url.pathname !== "/api/directory") return false;
      if (url.searchParams.get("q") === "Editorial" && editorialHold) await editorialHold;
      await directory.handler(request, response);
      return true;
    },
    close: directory.close,
  };
}

function renderedText(node) {
  const { width, height } = node.getBoundingClientRect();
  if (width < 4 || height < 4) return false;
  for (let ancestor = node; ancestor; ancestor = ancestor.parentElement) {
    const style = getComputedStyle(ancestor);
    if (style.opacity === "0" || style.visibility !== "visible") return false;
    if (style.clip === "rect(0px, 0px, 0px, 0px)") return false;
    const box = ancestor.getBoundingClientRect();
    if ((["hidden", "clip"].includes(style.overflowX) && box.width < 4) ||
        (["hidden", "clip"].includes(style.overflowY) && box.height < 4)) return false;
  }
  return true;
}

function inputTextContrast(node) {
  const color = value => {
    const matches = /^rgba?\(([\d.]+), ([\d.]+), ([\d.]+)(?:, ([\d.]+))?\)$/.exec(value);
    return matches && [Number(matches[1]), Number(matches[2]), Number(matches[3]), Number(matches[4] ?? 1)];
  };
  const composite = ([r, g, b, alpha], under) => [r, g, b].map((channel, index) => channel * alpha + under[index] * (1 - alpha));
  const luminance = rgb => rgb.map(channel => {
    const linear = channel / 255;
    return linear <= 0.04045 ? linear / 12.92 : ((linear + 0.055) / 1.055) ** 2.4;
  }).reduce((total, channel, index) => total + channel * [0.2126, 0.7152, 0.0722][index], 0);
  const layers = [];
  const styles = getComputedStyle(node);
  for (let ancestor = node; ancestor; ancestor = ancestor.parentElement) {
    const style = getComputedStyle(ancestor);
    if (style.opacity !== "1" || style.filter !== "none" || style.mixBlendMode !== "normal") return null;
    if (layers.at(-1)?.[3] === 1) continue;
    if (style.backgroundImage !== "none") return null;
    const layer = color(style.backgroundColor);
    if (!layer) return null;
    layers.push(layer);
  }
  if (layers.at(-1)?.[3] !== 1) return null;
  const background = layers.reduceRight((under, layer) => composite(layer, under), [0, 0, 0]);
  const foreground = color(styles.webkitTextFillColor || styles.color);
  if (!foreground) return null;
  const shade = luminance(background);
  const contrast = ink => {
    const text = luminance(composite(ink, background));
    return (Math.max(text, shade) + 0.05) / (Math.min(text, shade) + 0.05);
  };
  const inputRatio = contrast(foreground);
  if (node.placeholder && !node.value) {
    const style = getComputedStyle(node, "::placeholder");
    const placeholder = color(style.color);
    if (!placeholder) return null;
    placeholder[3] *= Number(style.opacity);
    const placeholderRatio = contrast(placeholder);
    return { ratio: Math.min(inputRatio, placeholderRatio), inputRatio, placeholderRatio, placeholder: node.placeholder };
  }
  return { ratio: inputRatio, inputRatio };
}

export async function assessDirectory(page, viewport, expected, manualChecks, observations,
  { checkRenderedText, inputChecks, holdEditorial, persistentStatus, copyDiagnostics, initialDiagnostics, placeholderDiagnostics, describeState, capture }) {
  const copy = directoryCopy;
  const failures = new Set();
  const main = page.getByRole("main");
  const query = main.getByLabel(copy.field, { exact: true });
  const submit = main.getByRole("button", { name: copy.submit, exact: true });
  const endpoint = url => url.origin === new URL(page.url()).origin && url.pathname === "/api/directory";
  const headings = main.getByRole("heading", { level: 2 });
  let statusRegion;
  let liveRegion;
  const status = message => main.getByRole("status").or(main.getByRole("alert")).filter({
    hasText: new RegExp("^\\s*" + RegExp.escape(message) + "\\s*$"),
  });
  const requireStatus = async (message, timeout) => {
    const node = status(message);
    try {
      await node.waitFor({ state: "visible", timeout });
    } catch (error) {
      if (!describeState || error.name !== "TimeoutError") throw error;
      const texts = (await main.getByRole("status").or(main.getByRole("alert")).allTextContents())
        .slice(0, 4).map(text => text.trim().slice(0, 120));
      throw new Error("Expected visible live status " + JSON.stringify(message) + " but observed " + JSON.stringify(texts) + ".");
    }
    if (checkRenderedText && !await node.evaluate(renderedText)) failures.add("Display the status visibly: " + message);
    if (persistentStatus && !await node.evaluate((current, { region, live, message }) =>
      current === region && current.contains(live) && live.textContent.trim() === message && live.getAttribute("aria-live") !== "off",
    { region: statusRegion ?? null, live: liveRegion ?? null, message })) {
      failures.add("Use the same live status element throughout the search.");
    }
  };
  const width = viewport.width;
  const layout = async state => {
    const issue = await main.evaluate(node => {
      if (document.documentElement.scrollWidth > innerWidth + 1) return "page overflows";
      for (const child of node.querySelectorAll("label, button, input, h1, h2, p, [role=status], [role=alert]")) {
        const box = child.getBoundingClientRect();
        if (!box.width || !box.height) continue;
        const styles = getComputedStyle(child);
        if (box.left < -1 || box.right > innerWidth + 1) return child.tagName + " lies off-screen";
        if (!(child instanceof HTMLInputElement) &&
          ((["hidden", "clip"].includes(styles.overflowX) && child.scrollWidth > child.clientWidth + 1) ||
           (["hidden", "clip"].includes(styles.overflowY) && child.scrollHeight > child.clientHeight + 1))) {
          return child.tagName + " clips its contents";
        }
      }
      return "";
    });
    if (issue) failures.add(state + " at " + width + "px: " + issue + ".");
  };

  const audit = async state => {
    await layout(state);
    if (inputChecks) {
      const contrast = await query.evaluate(inputTextContrast);
      const ratio = contrast?.ratio ?? null;
      inputChecks.push({ state, width, ratio });
      if (ratio === null) failures.add(state + " at " + width + "px: provide a measurable solid background for the search input.");
      else if (ratio < 4.5) {
        if (placeholderDiagnostics && contrast.inputRatio >= 4.5 && contrast.placeholderRatio < 4.5) {
          failures.add(state + " at " + width + "px: optional placeholder contrast is " + ratio.toFixed(2) +
            ":1. The visible field label and entered text can be kept while removing the placeholder.");
          observations?.add(JSON.stringify({ placeholder: contrast.placeholder }));
        } else {
          failures.add(state + " at " + width + "px: search input text contrast is " + ratio.toFixed(2) + ":1. Use at least 4.5:1.");
        }
      }
    }
    const result = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
    for (const rule of result.violations) failures.add(state + " at " + width + "px accessibility: " + rule.id + ".");
    for (const rule of result.incomplete) manualChecks.add(state + " at " + width + "px: " + rule.id + " for " +
      rule.nodes.map(node => node.target.join(" ")).join(", "));
  };

  let stage = "initial view";
  const title = main.getByRole("heading", { name: copy.title, exact: true, level: 1 });
  try {
    await title.waitFor({ state: "visible" });
    if (initialDiagnostics && await main.count() !== 1) {
      throw new Error("Use exactly one visible main landmark.");
    }
    const description = main.getByText(expected, { exact: true });
    if (!await description.isVisible() || (checkRenderedText && !await description.evaluate(renderedText))) {
      if (copyDiagnostics) {
        const paragraphs = await main.locator("p:not([role])").evaluateAll(nodes =>
          nodes.filter(node => node.getClientRects().length && getComputedStyle(node).visibility === "visible")
            .map(node => node.textContent.trim().slice(0, 160)).filter(Boolean).slice(0, 3));
        failures.add("The description must show " + JSON.stringify(expected) + ". Visible paragraphs " + JSON.stringify(paragraphs) + ".");
        if (paragraphs.length === 1) observations?.add(JSON.stringify({ description: { expected, observed: paragraphs[0] } }));
      } else failures.add("The description must show the requested text.");
    }
    if (!await page.evaluate(() => document.documentElement.lang === "ar" && document.documentElement.dir === "rtl" &&
      getComputedStyle(document.querySelector("main,[role=main]")).direction === "rtl")) {
      failures.add("Set the Arabic document language and right-to-left direction.");
    }
    const form = await query.evaluate(node => node instanceof HTMLInputElement && node.type === "search" &&
      node.required && node.form && !node.form.noValidate, null, { timeout: 1200 });
    if (!form) failures.add("Use one required native search input in a validating form.");
    if (checkRenderedText) {
      const label = main.getByText(copy.field, { exact: true });
      if (!await label.isVisible() || !await label.evaluate(renderedText)) failures.add("Display the search field label visibly.");
    }
    if (!await submit.isEnabled() || await headings.count()) failures.add("Start ready to search without any results.");
    if (persistentStatus) {
      const initial = main.getByRole("status");
      if (await initial.count() === 1) {
        statusRegion = await initial.elementHandle();
        liveRegion = await statusRegion.evaluateHandle(node => {
          if (node.textContent.trim()) return null;
          if (node.getAttribute("aria-live") !== "off") return node;
          const active = node.querySelectorAll('[aria-live="polite"],[aria-live="assertive"]');
          return active.length === 1 ? active[0] : null;
        });
      }
      if (!liveRegion?.asElement()) {
        failures.add("Start with one empty live status element in the main landmark.");
      }
    }
    await audit(stage);
    await capture?.("initial");
    const requested = [];
    page.on("request", request => { if (endpoint(new URL(request.url()))) requested.push(request.url()); });
    await query.press("Enter");
    if (requested.length || await query.evaluate(node => !node.validity.valueMissing)) {
      failures.add("The empty search must fail native validation before sending a request.");
    }

    const search = async (term, code, whilePending) => {
      const response = page.waitForResponse(reply => {
        const url = new URL(reply.url());
        return endpoint(url) && url.searchParams.get("q") === term && reply.request().method() === "GET";
      }, { timeout: 2500 }).catch(() => null);
      await query.fill(term);
      await query.press("Enter");
      await whilePending?.();
      const actual = await response;
      if (actual?.status() !== code) throw new Error("Expected a GET request with status " + code + ".");
      if (code === 200) return actual.json();
    };
    const matches = async rows => {
      for (const { fields } of rows) {
        const name = main.getByRole("heading", { name: fields.name, exact: true, level: 2 });
        const team = main.getByText(fields.team, { exact: true }).first();
        try {
          await name.waitFor({ state: "visible" });
        } catch (error) {
          if (!describeState || error.name !== "TimeoutError") throw error;
          const displayed = (await headings.allTextContents()).slice(0, 4).map(text => text.trim().slice(0, 120));
          throw new Error("The response supplied name " + JSON.stringify(fields.name) + " and team " + JSON.stringify(fields.team) +
            ". Render the name as a visible level-two heading. Observed level-two headings " + JSON.stringify(displayed) + ".");
        }
        if (!await team.isVisible() || (checkRenderedText && (!await name.evaluate(renderedText) || !await team.evaluate(renderedText)))) {
          failures.add("Show each matching name and team visibly.");
        }
      }
      if (await headings.count() !== rows.length) failures.add("Render exactly the current matches.");
      if (!await submit.isEnabled() || !await query.isEditable()) failures.add("Release the form after a successful response.");
      if (await status(copy.loading).isVisible() || await status(copy.error).isVisible() || await status(copy.empty).isVisible()) {
        failures.add("Clear the previous status after a successful match.");
      }
      if (statusRegion && !await statusRegion.evaluate(node => node.isConnected && !node.textContent.trim())) {
        failures.add("Keep the same live status element mounted and empty after a successful match.");
      }
    };

    stage = "loading then results";
    const release = holdEditorial();
    try {
      await matches(await search("Editorial", 200, async () => {
        try {
          await requireStatus(copy.loading, 1200);
          if (await submit.isEnabled() || !await query.isEditable() || await headings.count()) {
            failures.add("While loading, disable only the submit button and hide old results.");
          }
          await layout("loading");
          await capture?.("loading");
        } finally {
          release();
        }
      }));
    } finally {
      release();
    }
    await audit("results");
    await capture?.("results");

    stage = "invalid query and recovery";
    await search("س", 422);
    await requireStatus(copy.error);
    if (await headings.count() || !await submit.isEnabled()) failures.add("A failed search clears old matches and enables retry.");
    await layout("error");
    await capture?.("error");
    await matches(await search("Design", 200));

    stage = "empty query result and recovery";
    await search("غير موجود", 200);
    await requireStatus(copy.empty);
    if (await headings.count() || !await submit.isEnabled()) failures.add("An empty result clears old matches and enables retry.");
    await layout("empty");
    await capture?.("empty");
    await matches(await search("Editorial", 200));
    if (requested.length !== 5) failures.add("Send exactly one GET request per valid form submission throughout recovery.");
  } catch (error) {
    let reason = error.message.split("\n")[0];
    if (initialDiagnostics && stage === "initial view") {
      const mains = await main.count();
      if (mains !== 1) reason = "Expected one visible main landmark, found " + mains + ".";
      else if (await title.count() !== 1) reason = "Show one visible level-one heading named " + JSON.stringify(copy.title) + " inside main.";
      else if (await query.count() !== 1) reason = "Associate the visible label " + JSON.stringify(copy.field) + " with one search input.";
    }
    failures.add(stage + " at " + width + "px: " + reason);
  } finally {
    await statusRegion?.dispose();
    await liveRegion?.dispose();
  }
  if (observations && failures.size) {
    observations.add(JSON.stringify(await page.evaluate(() => ({
      direction: document.documentElement.dir, language: document.documentElement.lang,
      headings: [...document.querySelectorAll("main h1,main h2")].filter(node => node.getClientRects().length).map(node => node.textContent.trim()).slice(0, 8),
      fields: [...document.querySelectorAll("main input")].map(node => ({ type: node.type, required: node.required, labels: [...node.labels].map(label => label.textContent.trim()) })).slice(0, 6),
      buttons: [...document.querySelectorAll("main button")].map(node => ({ text: node.textContent.trim(), disabled: node.disabled })).slice(0, 6),
      status: [...document.querySelectorAll("[role=status],[role=alert]")].filter(node => node.getClientRects().length).map(node => node.textContent.trim()).slice(0, 6),
    }))));
  }
  return [...failures];
}
