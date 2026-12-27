export function temporalInputFallback() {
  const probe = document.createElement("input");
  const types = ["date", "time"].filter(type => {
    probe.type = type;
    return probe.type !== type;
  });
  const selector = types.map(type => 'input[data-solui][type="' + type + '"]').join(",");
  const isoDate = /^([0-9]{4,})-([0-9]{2})-([0-9]{2})$/;
  const isoTime = /^([01][0-9]|2[0-3]):([0-5][0-9])(?::([0-5][0-9])(?:\.([0-9]{1,3}))?)?$/;
  probe.type = "text";
  probe.pattern = "(?!)";
  if (selector) probe.value = "0";
  const invalidFormat = selector ? probe.validationMessage : "";
  const fallbackMessages = new WeakMap<HTMLInputElement, string>();
  const digitsByLocale = new Map<string | undefined, Map<string, string>>();

  function isoEntry(node: HTMLInputElement) {
    const value = node.value;
    if (/^[\x00-\x7F]*$/.test(value)) return value;
    const locale = node.closest("[lang]")?.getAttribute("lang") || undefined;
    let digits = digitsByLocale.get(locale);
    if (!digits) {
      let formatter;
      try {
        formatter = new Intl.NumberFormat(locale, { useGrouping: false });
      } catch {
        return value;
      }
      digits = new Map();
      for (let digit = 0; digit <= 9; digit++) {
        const literal = formatter.formatToParts(digit).find(part => part.type === "integer")?.value;
        if (literal) digits.set(literal, String(digit));
      }
      digitsByLocale.set(locale, digits);
    }
    return Array.from(value, character => digits.get(character) ?? character).join("");
  }

  function calendarDay(value: string) {
    const match = isoDate.exec(value);
    if (!match) return NaN;
    const year = Number(match[1]);
    const month = Number(match[2]) - 1;
    const day = Number(match[3]);
    if (year < 1) return NaN;
    const date = new Date(0);
    date.setUTCFullYear(year, month, day);
    return date.getUTCFullYear() === year && date.getUTCMonth() === month && date.getUTCDate() === day
      ? date.getTime() / 86_400_000 : NaN;
  }

  function clockTime(value: string) {
    const match = isoTime.exec(value);
    return match ? Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3] ?? 0) +
      (match[4] ? Number("0." + match[4]) : 0) : NaN;
  }

  const isTime = (node: Element) => node.getAttribute("type") === "time";
  const fallback = (node: Element): node is HTMLInputElement =>
    Boolean(selector) && node instanceof HTMLInputElement && node.matches(selector);
  const parse = (node: Element) => isTime(node) ? clockTime : calendarDay;
  function format(node: HTMLInputElement) {
    if (!isTime(node)) return "YYYY-MM-DD";
    return node.step === "any" || Number(node.step) % 60 || node.min.length > 5 || node.max.length > 5 ? "HH:MM:SS" : "HH:MM";
  }

  function read(node: Element): string | undefined {
    if (!fallback(node)) return;
    const value = isoEntry(node);
    return Number.isFinite(parse(node)(value)) ? value : "";
  }

  function validate(node: Element): boolean {
    if (!fallback(node)) return false;
    const parseValue = parse(node);
    const current = parseValue(isoEntry(node));
    const min = parseValue(node.min);
    const max = parseValue(node.max);
    const initial = parseValue(node.defaultValue);
    const base = Number.isFinite(min) ? min : Number.isFinite(initial) ? initial : 0;
    const declaredStep = Number(node.step);
    const step = Number.isFinite(declaredStep) && declaredStep > 0 ? declaredStep : isTime(node) ? 60 : 1;
    const steps = (current - base) / step;
    const keepStep = node.step === "any" || Math.abs(steps - Math.round(steps)) < 1e-8;
    const outside = isTime(node) && min > max ? current < min && current > max : current < min || current > max;
    const invalid = Boolean(node.value) && (!Number.isFinite(current) || outside || !keepStep);
    const previous = fallbackMessages.get(node);
    const hostError = node.validity.customError && (!previous || (node.willValidate && node.validationMessage !== previous));
    if (!hostError && invalid) {
      const message = invalidFormat || format(node);
      node.setCustomValidity(message);
      fallbackMessages.set(node, message);
    } else if (!hostError && previous) {
      node.setCustomValidity("");
      fallbackMessages.delete(node);
    }
    return invalid && node.willValidate;
  }

  function prepare(root: ParentNode): boolean {
    if (!selector) return false;
    let invalid = false;
    for (const control of root.querySelectorAll<HTMLInputElement>(selector)) {
      if (!control.placeholder) control.placeholder = format(control);
      if (!control.hasAttribute("aria-description")) {
        control.setAttribute("aria-description", [format(control), control.min, control.max].filter(Boolean).join(" · "));
      }
      invalid = validate(control) || invalid;
    }
    return invalid;
  }

  return { prepare, read, validate };
}
