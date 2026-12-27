type UnboundLabel = {
  id?: string;
  target?: string;
  targetExists: boolean;
  nested?: { tag: string; id?: string; name?: string };
};

export function findUnboundLabels(scope?: string): UnboundLabel[] {
  const boundary = scope ? document.querySelector('[data-solui="' + scope + '"]') : null;
  const findings: UnboundLabel[] = [];
  const bounded = (value: string | null) => value === null ? undefined : value.slice(0, 128);
  for (const label of document.querySelectorAll<HTMLLabelElement>("label[for]")) {
    if (scope && (!boundary || (!boundary.contains(label) && !label.contains(boundary)))) continue;
    if (label.control || !label.getClientRects().length || getComputedStyle(label).visibility !== "visible") continue;
    const wrapped = label.querySelectorAll<HTMLElement>("input:not([type=hidden]), select, textarea, button");
    const control = wrapped.length === 1 ? wrapped[0] : undefined;
    const source = (control ?? label).closest<HTMLElement>("[data-solui]") ?? label.closest<HTMLElement>("[data-solui]");
    const target = document.getElementById(label.htmlFor);
    const obscured = label.closest("[data-private]") || control?.closest("[data-private]") || target?.closest("[data-private]");
    findings.push({
      id: source?.dataset.solui,
      target: obscured ? undefined : bounded(label.htmlFor),
      targetExists: Boolean(target),
      ...(!obscured && control && {
        nested: { tag: control.localName, id: bounded(control.id || null), name: bounded(control.getAttribute("name")) },
      }),
    });
  }
  return findings;
}

export function describeUnboundLabel(finding: UnboundLabel): string {
  const label = finding.target === undefined ? "An explicit label" : "Label for=" + JSON.stringify(finding.target);
  const cause = finding.targetExists ? " points to an element that cannot be labeled." : " has no matching control ID.";
  const nested = finding.nested;
  const hint = nested
    ? " Its nested " + nested.tag + (nested.name ? " has name=" + JSON.stringify(nested.name) : "") +
      (nested.id ? " and ID " + JSON.stringify(nested.id) + "." : " and needs a matching ID if the label keeps for.")
    : "";
  return label + cause + hint;
}

export function findDateLabelOverlaps(scope?: string) {
  const findings: { id?: string }[] = [];
  const boundary = scope ? document.querySelector('[data-solui="' + scope + '"]') : null;
  const editors = document.querySelectorAll<HTMLInputElement>(
    'input:is([type=date],[type=time],[type=month],[type=week],[type=datetime-local])',
  );
  const number = (value: string) => parseFloat(value) || 0;
  for (const editor of editors) {
    if (scope && !boundary?.contains(editor)) continue;
    const box = editor.getBoundingClientRect();
    const style = getComputedStyle(editor);
    if (!box.width || !box.height || style.visibility !== "visible" || style.writingMode !== "horizontal-tb" ||
      !editor.labels?.length) continue;
    const left = box.left + number(style.borderLeftWidth) + number(style.paddingLeft);
    const right = box.right - number(style.borderRightWidth) - number(style.paddingRight);
    const top = box.top + number(style.borderTopWidth) + number(style.paddingTop);
    const bottom = box.bottom - number(style.borderBottomWidth) - number(style.paddingBottom);
    if (right <= left || bottom <= top) continue;
    const fontSize = number(style.fontSize);
    const center = (top + bottom) / 2;
    // Native date and time segments paint text in an internal editor, even when empty.
    // Check the first segment at the inline start, away from the picker icon.
    const width = Math.min(fontSize * 2.25, right - left);
    const band = {
      left: style.direction === "rtl" ? right - width : left,
      right: style.direction === "rtl" ? right : left + width,
      top: center - fontSize / 2,
      bottom: center + fontSize / 2,
    };
    for (const label of editor.labels) {
      const walker = document.createTreeWalker(label, NodeFilter.SHOW_TEXT);
      const range = document.createRange();
      let hit = false;
      for (let text = walker.nextNode(); text && !hit; text = walker.nextNode()) {
        if (!text.textContent?.trim() || !text.parentElement || getComputedStyle(text.parentElement).visibility !== "visible") continue;
        range.selectNodeContents(text);
        hit = Array.from(range.getClientRects()).some(rect =>
          Math.min(rect.right, band.right) - Math.max(rect.left, band.left) >= 4 &&
          Math.min(rect.bottom, band.bottom) - Math.max(rect.top, band.top) >= 4);
      }
      if (hit) {
        findings.push({ id: editor.dataset.solui ?? (editor.id || undefined) });
        break;
      }
    }
  }
  return findings;
}
