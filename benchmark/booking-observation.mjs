export async function bookingObservation(page) {
  return page.evaluate(() => {
    const visible = node => node.getClientRects().length > 0 && getComputedStyle(node).visibility === "visible";
    const id = node => node.id || node.dataset.solui || undefined;
    const elements = selector => Array.from(document.querySelectorAll(selector)).slice(0, 8).filter(visible);
    return {
      fragment: location.hash,
      landmarks: elements("main,[role=main],[role=application]").map(node => ({
        id: id(node), tag: node.localName, role: node.getAttribute("role") || undefined,
      })),
      headings: elements("h1,[role=heading]").map(node => node.textContent.trim().slice(0, 80)),
      links: elements("nav a,[role=navigation] a").map(node => ({
        text: node.textContent.trim().slice(0, 40), fragment: node.hash,
      })),
      forms: elements("form").map(node => ({ id: id(node), nativeValidation: !node.noValidate })),
    };
  });
}

export async function describeBookingLandmark(page, expectedHeading) {
  const state = await page.evaluate(name => {
    const selector = "main,[role=main]";
    const heading = [...document.querySelectorAll('h1,[role=heading][aria-level="1"]')].find(node =>
      (node.getAttribute("aria-label") || node.textContent).trim() === name);
    if (!heading) return null;
    const main = heading.closest(selector);
    if (!main) return { outsideMain: true };
    const label = node => node.id || node.getAttribute("data-solui") || node.localName;
    const parentMain = main.parentElement?.closest(selector);
    const concealed = [];
    for (let node = main; node && concealed.length < 3; node = node.parentElement) {
      const style = getComputedStyle(node);
      if (node.hidden || node.getAttribute("aria-hidden") === "true" || style.display === "none") {
        concealed.push({ element: label(node),
          reason: node.hidden ? "the hidden attribute"
            : node.getAttribute("aria-hidden") === "true" ? "aria-hidden=true" : "CSS display:none" });
      }
    }
    return { main: label(main), parent: parentMain ? label(parentMain) : null, concealed };
  }, expectedHeading);
  if (!state) return null;
  if (state.outsideMain) return 'The "' + expectedHeading + '" heading is outside a main landmark. Place it inside its page main.';
  const problems = [];
  if (state.parent) {
    problems.push("Main " + state.main + " is nested inside main " + state.parent + ". Give each page a separate sibling main.");
  }
  if (state.concealed.length) {
    const causes = state.concealed.map(({ element, reason }) => element + " uses " + reason);
    problems.push('The "' + expectedHeading + '" page is hidden because ' + causes.join(" and ") +
      ". Show the active main and hide the inactive main.");
  }
  return problems.join(" ") || null;
}

export async function describeBookingValidation(page) {
  const blocked = await page.getByRole("main").locator("input").evaluateAll(inputs =>
    inputs.filter(field => field.getClientRects().length && field.willValidate && !field.validity.valid)
      .slice(0, 4).map(field => ({
        field: (field.labels?.[0]?.textContent.trim() || field.name || field.id || field.type).slice(0, 80),
        type: field.type,
        causes: ["customError", "badInput", "typeMismatch", "valueMissing", "patternMismatch"].filter(key => field.validity[key]),
        message: field.validationMessage.slice(0, 120),
      })));
  if (!blocked.length) return null;
  return "The form still blocks valid sample values. Invalid controls " + JSON.stringify(blocked) + ".";
}
