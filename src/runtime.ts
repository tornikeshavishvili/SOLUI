import type { Element, Scalar } from "./language.js";

export function browserRuntime(config: {
  initial: Record<string, Scalar>;
  actions: Record<string, Pick<Element, "kind" | "id" | "props">[]>;
  pages: string[];
}) {
  const state = new Map(Object.entries(config.initial));
  const pages = [...document.querySelectorAll<HTMLElement>("[data-page]")];
  const bindings = new Map<string, HTMLElement[]>();
  const conditions = new Map<string, { node: HTMLElement; expected: Scalar }[]>();
  for (const node of document.querySelectorAll<HTMLElement>("[data-bind]")) {
    const key = node.dataset.bind!;
    const group = bindings.get(key) ?? [];
    group.push(node);
    bindings.set(key, group);
  }
  for (const node of document.querySelectorAll<HTMLElement>("[data-when]")) {
    const key = node.dataset.when!;
    const group = conditions.get(key) ?? [];
    group.push({ node, expected: JSON.parse(node.dataset.equals!) as Scalar });
    conditions.set(key, group);
  }
  function update(key: string, value: Scalar) {
    if (!state.has(key) || !["string", "number", "boolean"].includes(typeof value) ||
      (typeof value === "number" && !Number.isFinite(value))) {
      throw new TypeError("Invalid SOLUI state update");
    }
    if (state.get(key) === value) return;
    state.set(key, value);
    for (const node of bindings.get(key) ?? []) node.textContent = String(value);
    for (const { node, expected } of conditions.get(key) ?? []) node.hidden = value !== expected;
  }
  function route(focus: boolean) {
    const requested = location.hash.slice(1);
    const active = config.pages.includes(requested) ? requested : config.pages[0];
    for (const node of pages) {
      node.hidden = node.dataset.page !== active;
      if (!node.hidden && focus) node.focus();
    }
    for (const link of document.querySelectorAll<HTMLAnchorElement>("nav a[href^='#']")) {
      if (link.hash === "#" + active) link.setAttribute("aria-current", "page");
      else link.removeAttribute("aria-current");
    }
  }
  function run(name: string, form?: HTMLFormElement) {
    if (!Object.hasOwn(config.actions, name)) return;
    const fields = form && new FormData(form);
    for (const step of config.actions[name]!) {
      if (step.kind === "set") {
        const value = step.props.value ?? fields?.get(String(step.props.from));
        if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") update(step.id, value);
      } else if (step.kind === "go") {
        if (location.hash === "#" + step.id) route(true);
        else location.hash = step.id;
      } else if (step.kind === "emit") {
        document.dispatchEvent(new CustomEvent("solui:action", { detail: { name: step.id } }));
      }
    }
  }
  window.addEventListener("hashchange", () => route(true));
  document.addEventListener("click", (event) => {
    const button = event.target instanceof HTMLElement && event.target.closest<HTMLButtonElement>("button[data-action]");
    if (button && !button.disabled) run(button.dataset.action!);
  });
  document.addEventListener("submit", (event) => {
    if (!(event.target instanceof HTMLFormElement) || !event.target.dataset.action) return;
    event.preventDefault();
    run(event.target.dataset.action, event.target);
  });
  // Trusted host modules can update declared state without granting descriptions code execution.
  Object.defineProperty(window, "solui", { value: Object.freeze({ set: update }) });
  route(false);
}
