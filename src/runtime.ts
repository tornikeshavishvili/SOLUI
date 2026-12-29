import type { Element as Declaration, Scalar } from "./language.js";
import type { collectionRenderer, Row } from "./collections.js";
import type { installExtensions, Service } from "./extensions.js";
import type { temporalInputFallback } from "./temporal-input.js";

export type RuntimeConfig = {
  initial: Record<string, Scalar>;
  actions: Record<string, Pick<Declaration, "kind" | "id" | "props">[]>;
  collections: Record<string, Row[]>;
  services: Record<string, Service>;
  pages: string[];
  document?: true;
};

export function browserRuntime(config: RuntimeConfig, makeCollections: typeof collectionRenderer, makeExtensions: typeof installExtensions,
  makeTemporalFallback: typeof temporalInputFallback) {
  type Control = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;
  type Effect = () => void;
  const state = new Map(Object.entries(config.initial));
  const pages = [...document.querySelectorAll<HTMLElement>("[data-page]")];
  const routeTitle = pages.length > 1 ? document.head.querySelector("title") : null;
  const applicationTitle = document.title;
  const bindings = new Map<string, Set<HTMLElement>>();
  const deferredLiveText = new Set<HTMLElement>();
  let liveTextTimer: number | undefined;
  const temporalInputs = makeTemporalFallback();
  let nextKey = 0;

  function isControl(node: unknown): node is Control {
    return node instanceof HTMLInputElement || node instanceof HTMLSelectElement || node instanceof HTMLTextAreaElement;
  }

  function setVisibility(node: HTMLElement, hidden: boolean) {
    node.hidden = hidden;
    if (node instanceof HTMLFieldSetElement) node.disabled = hidden;
  }

  function refresh(node: HTMLElement) {
    const { bind, when, equals, disabledWhen } = node.dataset;
    if (bind) {
      const value = state.get(bind)!;
      if (node instanceof HTMLProgressElement) node.value = Number(value);
      else if (node instanceof HTMLInputElement && node.type === "checkbox") node.checked = Boolean(value);
      else if (isControl(node)) {
        const representsNumber = node instanceof HTMLInputElement && node.type === "number" && node.valueAsNumber === value;
        if (!representsNumber && (temporalInputs.read(node) ?? node.value) !== String(value)) node.value = String(value);
        temporalInputs.validate(node);
      } else if (node.textContent !== String(value)) {
        const modal = node.matches('[role="status"],[role="alert"],[role="log"]')
          ? document.activeElement?.closest("dialog:modal") ?? document.querySelector("dialog:modal")
          : null;
        if (deferredLiveText.has(node) || (modal && !modal.contains(node))) deferredLiveText.add(node);
        else {
          const liveText = node.firstElementChild;
          const content = liveText?.hasAttribute("data-solui-status-text") ? liveText : node;
          content.textContent = String(value);
        }
      }
    }
    if (when) setVisibility(node, state.get(when) !== JSON.parse(equals!));
    if (disabledWhen && (isControl(node) || node instanceof HTMLButtonElement)) {
      const disabled = Boolean(state.get(disabledWhen));
      if (node.hasAttribute("data-focusable-when-disabled")) {
        if (disabled) node.setAttribute("aria-disabled", "true");
        else node.removeAttribute("aria-disabled");
      } else node.disabled = disabled;
    }
  }

  function register(root: ParentNode, attach: boolean) {
    if (attach) temporalInputs.prepare(root);
    for (const node of root.querySelectorAll<HTMLElement>("[data-bind],[data-when],[data-disabled-when]")) {
      for (const key of [node.dataset.bind, node.dataset.when, node.dataset.disabledWhen]) {
        if (!key) continue;
        if (attach) {
          const group = bindings.get(key) ?? new Set();
          group.add(node);
          bindings.set(key, group);
        } else bindings.get(key)?.delete(node);
      }
      if (attach) refresh(node);
      else deferredLiveText.delete(node);
    }
  }

  document.addEventListener("close", event => {
    if (!(event.target instanceof HTMLDialogElement) || !deferredLiveText.size) return;
    // Give accessibility events from modal dismissal and focus restoration time to settle.
    window.clearTimeout(liveTextTimer);
    liveTextTimer = window.setTimeout(() => {
      liveTextTimer = undefined;
      const pending = [...deferredLiveText];
      deferredLiveText.clear();
      for (const node of pending) {
        if (node.isConnected) refresh(node);
      }
    }, 150);
  }, true);

  register(document, true);
  const lists = makeCollections(config.collections, state, root => register(root, true), root => register(root, false));

  function commit(values: ReadonlyMap<string, Scalar>, changes: ReadonlyMap<string, Row[]>) {
    const changed = new Set<string>();
    for (const [key, value] of values) {
      if (!state.has(key) || !["string", "number", "boolean"].includes(typeof value) ||
        (typeof value === "number" && !Number.isFinite(value))) {
        throw new TypeError("Invalid state update for " + key);
      }
      if (!Object.is(state.get(key), value)) changed.add(key);
    }
    const rows = new Map<string, Row[]>();
    for (const [name, data] of changes) rows.set(name, lists.copy(name, data));
    lists.checkSize(rows);
    for (const key of changed) state.set(key, values.get(key)!);
    for (const key of changed) {
      for (const node of bindings.get(key) ?? []) refresh(node);
    }
    lists.commit(rows, changed);
    if (changed.size || rows.size) {
      document.dispatchEvent(new CustomEvent("solui:change", {
        detail: { state: [...changed], collections: [...rows.keys()] },
      }));
    }
  }

  function update(key: string, value: Scalar) {
    commit(new Map([[key, value]]), new Map());
  }
  const extensions = makeExtensions(config.services, commit);

  function route(focus: boolean) {
    if (config.document) return;
    const requested = location.hash.slice(1);
    const active = config.pages.includes(requested) ? requested : config.pages[0];
    for (const node of pages) {
      node.hidden = node.dataset.page !== active;
      node.toggleAttribute("data-entered", !node.hidden && focus);
      if (node.hidden) continue;
      if (routeTitle) {
        const label = node.getAttribute("aria-label")?.trim();
        routeTitle.textContent = label || applicationTitle;
        if (label && node.lang) routeTitle.lang = node.lang;
        else routeTitle.removeAttribute("lang");
      }
      if (focus) node.focus();
    }
    for (const link of document.querySelectorAll<HTMLAnchorElement>("nav a[href^='#']")) {
      if (link.hash === "#" + active) link.setAttribute("aria-current", "page");
      else link.removeAttribute("aria-current");
    }
  }

  function controlValue(control: Control): Scalar {
    if (control instanceof HTMLInputElement && control.type === "checkbox") return control.checked;
    return temporalInputs.read(control) ?? control.value;
  }

  function formNumber(control: HTMLInputElement) {
    return control.validity.valid && Number.isFinite(control.valueAsNumber) ? control.valueAsNumber : undefined;
  }

  function run(name: string, trigger: HTMLElement) {
    if (!Object.hasOwn(config.actions, name)) throw new Error("Unknown action " + name);
    const form = trigger instanceof HTMLFormElement ? trigger : trigger.closest("form");
    const fields = new Map<string, Control>();
    if (form) {
      for (const control of form.querySelectorAll<Control>("input,select,textarea")) {
        if (!control.matches(":disabled")) fields.set(control.name, control);
      }
    }
    const row = trigger.closest<HTMLElement>("[data-owner][data-key]")?.dataset;
    const changes = new Map<string, Row[]>();
    const values = new Map<string, Scalar>();
    const effects: Effect[] = [];
    const rows = (key: string) => changes.get(key) ?? lists.read(key);
    const value = (key: string) => values.get(key) ?? state.get(key);
    const resolve = (raw: Scalar): Scalar => {
      if (typeof raw !== "string" || !raw.startsWith("$")) return raw;
      if (raw.startsWith("$$")) return raw.slice(1);
      let result: Scalar | undefined;
      if (raw.startsWith("$form.")) {
        const field = fields.get(raw.slice(6));
        if (field) result = controlValue(field);
      }
      else if (raw.startsWith("$state.")) result = value(raw.slice(7));
      else if (row && raw.startsWith("$item.")) {
        const entry = rows(row.owner!).find(item => item.key === row.key);
        if (entry) result = raw === "$item.key" ? entry.key : entry.fields[raw.slice(6)];
      } else return raw;
      if (result === undefined) throw new Error("Missing action value " + raw);
      return result;
    };

    let sequence = nextKey;
    for (const step of config.actions[name]!) {
      const { kind, id, props } = step;
      switch (kind) {
        case "set": {
          const raw = props.from === undefined ? props.value! : "$form." + props.from;
          const field = typeof config.initial[id] === "number" && typeof raw === "string" && raw.startsWith("$form.")
            ? fields.get(raw.slice(6)) : undefined;
          if (field instanceof HTMLInputElement && field.type === "number") {
            const result = formNumber(field);
            if (result === undefined) throw new TypeError("Expected a valid number from form field " + field.name);
            values.set(id, result);
          } else values.set(id, resolve(raw));
          break;
        }
        case "toggle":
          values.set(id, !value(id));
          break;
        case "add": {
          const current = value(id);
          if (typeof current !== "number") throw new TypeError("Numeric state expected for " + id);
          values.set(id, current + Number(props.by ?? 1));
          break;
        }
        case "append":
        case "edit":
        case "remove": {
          const previous = rows(id);
          let key: string;
          if (props.key === undefined) {
            do { key = "row_" + ++sequence; } while (previous.some(item => item.key === key));
          } else key = String(resolve(props.key));
          const index = previous.findIndex(item => item.key === key);
          if (kind !== "append" && index === -1) throw new Error("Unknown collection row " + id + "." + key);
          if (kind === "append" && index !== -1) throw new Error("Duplicate collection row " + id + "." + key);
          const next = previous.slice();
          if (kind === "remove") next.splice(index, 1);
          else {
            const data = Object.create(null) as Row["fields"];
            for (const [field, raw] of Object.entries(props)) {
              if (field !== "key") data[field] = resolve(raw);
            }
            if (kind === "append") next.push({ key, fields: data });
            else next[index] = { key, fields: { ...previous[index]!.fields, ...data } };
          }
          changes.set(id, next);
          break;
        }
        case "go":
          effects.push(() => {
            if (location.hash === "#" + id) route(true);
            else location.hash = id;
          });
          break;
        case "request": {
          const params: Record<string, Scalar> = Object.create(null);
          for (const [key, raw] of Object.entries(props)) params[key] = resolve(raw);
          effects.push(extensions.prepare(id, params, values, action => dispatch(action, trigger)));
          break;
        }
        case "emit":
          effects.push(() => {
            document.dispatchEvent(new CustomEvent("solui:action", { detail: {
              name: id, trigger: trigger.dataset.solui, key: row?.key, collection: row?.owner,
            } }));
          });
          break;
        case "focus":
        case "open":
        case "close":
        case "reset": {
          const target = document.querySelector<HTMLElement>('[data-solui="' + id + '"]');
          if (!target) throw new Error("Missing action target " + id);
          effects.push(() => {
            if (kind === "focus") target.focus();
            if (target instanceof HTMLDialogElement) {
              if (kind === "open" && !target.open) target.showModal();
              if (kind === "close") target.close();
            }
            if (kind === "reset" && target instanceof HTMLFormElement) {
              HTMLFormElement.prototype.reset.call(target);
              for (const node of target.querySelectorAll<Control>("[data-bind]")) refresh(node);
              temporalInputs.prepare(target);
            }
          });
          break;
        }
      }
    }
    nextKey = sequence;
    commit(values, changes);
    for (const effect of effects) effect();
  }

  function dispatch(name: string, trigger: HTMLElement) {
    try {
      run(name, trigger);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const event = new CustomEvent("solui:error", {
        detail: { id: trigger.dataset.solui, action: name, message }, cancelable: true,
      });
      if (document.dispatchEvent(event)) {
        let status = document.querySelector<HTMLElement>("[data-solui-error]");
        if (!status && config.document) {
          status = document.createElement("div");
          status.setAttribute("role", "alert");
          status.setAttribute("data-solui-error", "");
          document.body.append(status);
        }
        if (status) {
          status.hidden = false;
          status.textContent = message;
        }
      }
    }
  }

  window.addEventListener("hashchange", () => route(true));
  document.addEventListener("click", event => {
    const button = event.target instanceof Element && event.target.closest<HTMLButtonElement>("button");
    if (!button) return;
    if (button.getAttribute("aria-disabled") === "true") {
      event.preventDefault();
      return;
    }
    if (button.type === "submit" && button.form) temporalInputs.prepare(button.form);
    if (button.dataset.action && !button.matches(":disabled")) {
      if (config.document && button.hasAttribute("commandfor")) event.preventDefault();
      dispatch(button.dataset.action, button);
    }
  });
  document.addEventListener("submit", event => {
    const form = event.target;
    if (!(form instanceof HTMLFormElement)) return;
    const action = Element.prototype.getAttribute.call(form, "data-action");
    if (!action) return;
    event.preventDefault();
    const submitter = event.submitter ?? Element.prototype.querySelector.call(form, "button[type=submit],input[type=submit],input[type=image]");
    if (submitter?.matches('button[aria-disabled="true"]')) return;
    const bypass = Element.prototype.hasAttribute.call(form, "novalidate") ||
      submitter?.matches("button[formnovalidate],input[formnovalidate]");
    if (temporalInputs.prepare(form) && !bypass) {
      HTMLFormElement.prototype.reportValidity.call(form);
      return;
    }
    dispatch(action, form);
  });
  document.addEventListener("reset", event => {
    const form = event.target;
    if (form instanceof HTMLFormElement) queueMicrotask(() => temporalInputs.prepare(form));
  });
  for (const eventName of ["input", "change"]) {
    document.addEventListener(eventName, event => {
      const control = event.target;
      if (!isControl(control) || control.matches(":disabled")) return;
      temporalInputs.validate(control);
      const key = control.dataset.bind;
      if (key) {
        const value = control instanceof HTMLInputElement && control.type === "number" && typeof config.initial[key] === "number"
          ? formNumber(control) : controlValue(control);
        if (value !== undefined) update(key, value);
      }
      const action = eventName === "change" ? control.dataset.change : control.dataset.input;
      if (action) dispatch(action, control);
    });
  }

  const api = Object.freeze({
    version: 1,
    get: (key: string) => state.get(key),
    set: update,
    rows: (key: string) => structuredClone(lists.read(key)),
    row: (collection: string, key: string) => structuredClone(lists.lookup(collection, key)),
    replace: (key: string, data: Row[]) => commit(new Map(), new Map([[key, data]])),
    provide: extensions.provide,
    serviceError: extensions.serviceError,
    define: extensions.define,
    batch: (values: Record<string, Scalar>, rows: Record<string, Row[]> = {}) =>
      commit(new Map(Object.entries(values)), new Map(Object.entries(rows))),
  });
  if (document.querySelector("[data-solui-dev-revision]")) {
    document.addEventListener("solui:dev-update", event => {
      const update = (event as CustomEvent<Pick<RuntimeConfig, "actions" | "initial">>).detail;
      const changed = new Set<string>();
      for (const key of state.keys()) {
        if (Object.hasOwn(update.initial, key)) continue;
        state.delete(key);
        changed.add(key);
      }
      for (const [key, initial] of Object.entries(update.initial)) {
        if (state.has(key) && typeof initial === typeof config.initial[key]) continue;
        state.set(key, initial);
        changed.add(key);
      }
      config.actions = update.actions;
      config.initial = update.initial;
      bindings.clear();
      register(document, true);
      lists.commit(new Map(), changed);
    });
  }
  Object.defineProperty(window, "solui", { value: api });
  route(false);
}
