import type { Scalar } from "./language.js";
import type { Row } from "./collections.js";

export type Service = {
  status: string;
  result: string;
  collection: boolean;
  error?: string;
  busy?: string;
  failure: string;
  feedback?: string;
  loadingMessage?: string;
  emptyMessage?: string;
  successMessage?: string;
  announceResult?: boolean;
  timeout?: number;
  timeoutMessage?: string;
  onSuccess?: string;
  onEmpty?: string;
  onError?: string;
  onTimeout?: string;
};
export type ComponentContext = { value: string; key?: string; signal: AbortSignal };
export type Component = (element: HTMLElement, context: ComponentContext) => void | (() => void);
export type Provider = (params: Readonly<Record<string, Scalar>>, signal: AbortSignal) =>
  Scalar | Row[] | Promise<Scalar | Row[]>;

export function installExtensions(
  services: Record<string, Service>,
  commit: (state: Map<string, Scalar>, collections: Map<string, Row[]>) => void,
) {
  const providers = new Map<string, { fields: Set<string>; run: Provider }>();
  const active = new Map<string, AbortController>();
  const components = new Map<string, { mount: Component }>();
  const mounted = new Map<HTMLElement, { controller: AbortController; cleanup: void | (() => void) }>();
  const serviceMessages = new WeakMap<object, string>();

  function serviceError(message: string) {
    if (typeof message !== "string" || !message.trim() || message.length > 256) {
      throw new Error("A service error message requires 1 to 256 characters.");
    }
    const error = new Error("The service request failed.");
    serviceMessages.set(error, message);
    return error;
  }

  function provide(name: string, fields: string[], run: Provider) {
    if (!Object.hasOwn(services, name) || providers.has(name) || !Array.isArray(fields) || typeof run !== "function" ||
      fields.some(field => typeof field !== "string" || !/^[a-zA-Z_][\w-]*$/.test(field)) || new Set(fields).size !== fields.length) {
      throw new Error("Invalid or duplicate service provider " + name);
    }
    const registration = { fields: new Set(fields), run };
    providers.set(name, registration);
    return () => {
      if (providers.get(name) !== registration) return;
      const request = active.get(name);
      active.delete(name);
      providers.delete(name);
      request?.abort();
      if (request && !active.has(name)) {
        const service = services[name]!;
        const state = new Map<string, Scalar>([[service.status, "idle"]]);
        if (service.busy) state.set(service.busy, false);
        if (service.feedback) state.set(service.feedback, "");
        commit(state, new Map());
      }
    };
  }

  function prepare(name: string, params: Record<string, Scalar>, values: Map<string, Scalar>, dispatch: (action: string) => void) {
    const service = services[name]!;
    const provider = providers.get(name);
    if (!provider) throw new Error("Missing trusted provider for " + name);
    if (Object.keys(params).length !== provider.fields.size || Object.keys(params).some(key => !provider.fields.has(key))) {
      throw new Error("Request fields do not match the contract for " + name);
    }
    values.set(service.status, "loading");
    if (service.busy) values.set(service.busy, true);
    if (service.error) values.set(service.error, "");
    const { feedback, loadingMessage } = service;
    if (feedback) values.set(feedback, "");
    return async () => {
      const superseded = active.get(name);
      const controller = new AbortController();
      active.set(name, controller);
      superseded?.abort();
      if (controller.signal.aborted) return;
      const finish = new Map<string, Scalar>();
      if (service.busy) finish.set(service.busy, false);
      let timer: number | undefined;
      let timedOut = false;
      let outcome: string | undefined;
      let current = false;
      // Brief requests can announce their result without a competing loading message.
      const loadingTimer = feedback && loadingMessage ? window.setTimeout(() => {
        if (active.get(name) === controller && !controller.signal.aborted) {
          commit(new Map([[feedback, loadingMessage]]), new Map());
        }
      }, 150) : undefined;
      try {
        const run = () => provider.run(Object.freeze(params), controller.signal);
        const value = service.timeout === undefined ? await run() : await Promise.race([
          Promise.resolve().then(() => {
            controller.signal.throwIfAborted();
            return run();
          }),
          new Promise<never>((_, reject) => {
            controller.signal.addEventListener("abort", () => reject(controller.signal.reason), { once: true });
            timer = window.setTimeout(() => {
              timedOut = true;
              controller.abort();
            }, service.timeout);
          }),
        ]);
        if (controller.signal.aborted) return;
        const rows = new Map<string, Row[]>();
        if (service.collection) {
          if (!Array.isArray(value)) throw new TypeError("Expected collection result");
          rows.set(service.result, value);
        } else {
          if (Array.isArray(value)) throw new TypeError("Expected scalar result");
          finish.set(service.result, value);
        }
        const empty = Array.isArray(value) ? value.length === 0 : value === "";
        finish.set(service.status, empty ? "empty" : "success");
        if (feedback) {
          const message = empty ? service.emptyMessage : service.successMessage ??
            (service.announceResult && !Array.isArray(value) ? String(value) : undefined);
          finish.set(feedback, message ?? "");
        }
        commit(finish, rows);
        outcome = empty ? service.onEmpty : service.onSuccess;
      } catch (error) {
        if (active.get(name) !== controller || (controller.signal.aborted && !timedOut)) return;
        finish.delete(service.result);
        finish.set(service.status, "error");
        if (service.error || feedback) {
          const message = error instanceof Error ? serviceMessages.get(error) : undefined;
          const displayMessage = timedOut ? service.timeoutMessage ?? service.failure : message ?? service.failure;
          if (service.error) finish.set(service.error, displayMessage);
          if (feedback) finish.set(feedback, displayMessage);
        }
        commit(finish, new Map());
        outcome = timedOut ? service.onTimeout ?? service.onError : service.onError;
      } finally {
        if (loadingTimer !== undefined) window.clearTimeout(loadingTimer);
        if (timer !== undefined) window.clearTimeout(timer);
        current = active.get(name) === controller;
        if (current) active.delete(name);
      }
      if (current && outcome) dispatch(outcome);
    };
  }

  function detach(node: HTMLElement) {
    const instance = mounted.get(node);
    if (!instance) return;
    mounted.delete(node);
    instance.controller.abort();
    try {
      if (typeof instance.cleanup === "function") instance.cleanup();
    } catch {
      document.dispatchEvent(new CustomEvent("solui:error", {
        detail: { id: node.dataset.solui, message: "Component failed to clean up" },
      }));
    } finally {
      node.querySelector(":scope > [data-mount]")?.replaceChildren();
      const fallback = node.querySelector<HTMLElement>(":scope > [data-fallback]");
      if (fallback) fallback.hidden = false;
      delete node.dataset.mounted;
    }
  }

  function attach(node: HTMLElement) {
    if (mounted.has(node)) return;
    const component = components.get(node.dataset.slot!)?.mount;
    const root = node.querySelector<HTMLElement>(":scope > [data-mount]");
    if (!component || !root) return;
    const controller = new AbortController();
    try {
      const cleanup = component(root, {
        value: node.dataset.value ?? "",
        key: node.closest<HTMLElement>("[data-key]")?.dataset.key,
        signal: controller.signal,
      });
      mounted.set(node, { controller, cleanup });
      node.dataset.mounted = "true";
      const fallback = node.querySelector<HTMLElement>(":scope > [data-fallback]");
      if (fallback) fallback.hidden = true;
    } catch {
      controller.abort();
      root.replaceChildren();
      document.dispatchEvent(new CustomEvent("solui:error", {
        detail: { id: node.dataset.solui, message: "Component failed to mount" },
      }));
    }
  }

  const observer = new MutationObserver(records => {
    for (const event of records) {
      for (const removed of event.removedNodes) {
        if (!(removed instanceof HTMLElement) || removed.isConnected) continue;
        detach(removed);
        removed.querySelectorAll<HTMLElement>("[data-slot]").forEach(detach);
      }
      for (const added of event.addedNodes) {
        if (!(added instanceof HTMLElement) || !added.isConnected) continue;
        if (added.dataset.slot) attach(added);
        added.querySelectorAll<HTMLElement>("[data-slot]").forEach(attach);
      }
    }
  });

  function define(name: string, component: Component) {
    if (!/^[a-zA-Z_][\w-]*$/.test(name) || components.has(name) || typeof component !== "function") {
      throw new Error("Invalid or duplicate component " + name);
    }
    if (!components.size) observer.observe(document.body, { childList: true, subtree: true });
    const registration = { mount: component };
    components.set(name, registration);
    document.querySelectorAll<HTMLElement>('[data-slot="' + name + '"]').forEach(attach);
    return () => {
      if (components.get(name) !== registration) return;
      components.delete(name);
      for (const node of mounted.keys()) {
        if (node.dataset.slot === name) detach(node);
      }
      if (!components.size) observer.disconnect();
    };
  }

  return { provide, prepare, define, serviceError };
}
