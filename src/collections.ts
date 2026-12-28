import type { Scalar } from "./language.js";

export type Row = { key: string; fields: Record<string, Scalar> };

export function copyCollectionRows(name: string, rows: readonly Row[], fields: ReadonlySet<string>): Row[] {
  if (!Array.isArray(rows) || rows.length > 10000) throw new TypeError("Expected at most 10000 rows for " + name);
  const keys = new Set<string>();
  return rows.map(row => {
    if (!row || typeof row !== "object") throw new TypeError("Expected a row in " + name);
    const { key, fields: data } = row;
    if (typeof key !== "string" || !/^[\w-]{1,128}$/.test(key) || key.includes("--item--") || keys.has(key)) {
      throw new TypeError("Invalid or duplicate key in " + name);
    }
    keys.add(key);
    if (!data || typeof data !== "object" || Array.isArray(data)) throw new TypeError("Expected row fields in " + name);
    const values: Row["fields"] = Object.create(null);
    for (const [field, value] of Object.entries(data)) {
      if (!/^[a-zA-Z_][\w-]*$/.test(field) || !(typeof value === "string" || typeof value === "boolean" ||
        (typeof value === "number" && Number.isFinite(value)))) throw new TypeError("Invalid field in " + name);
      values[field] = value;
    }
    for (const field of fields) {
      if (!Object.hasOwn(values, field)) throw new Error("Missing field " + name + "." + field);
    }
    return { key, fields: values };
  });
}

export function selectCollectionRows(rows: readonly Row[], filter: string, sort: string | undefined, lang: string) {
  const query = filter.trim().toLocaleLowerCase(lang);
  const items = query ? rows.filter(entry => Object.values(entry.fields).some(value =>
    String(value).toLocaleLowerCase(lang).includes(query))) : rows;
  if (!sort) return items;
  const compare = new Intl.Collator(lang, { numeric: true }).compare;
  return [...items].sort((a, b) => compare(String(a.fields[sort]), String(b.fields[sort])));
}

export function collectionRenderer(
  initial: Record<string, Row[]>,
  state: ReadonlyMap<string, Scalar>,
  mount: (root: HTMLElement) => void,
  unmount: (root: HTMLElement) => void,
) {
  const views = [...document.querySelectorAll<HTMLElement>("[data-collection]")].map((root) => {
    const template = root.querySelector<HTMLTemplateElement>(":scope > template")!;
    const fields = [...template.content.querySelectorAll<HTMLElement>("[data-field]")].map(node => node.dataset.field!);
    if (root.dataset.sort) fields.push(root.dataset.sort);
    const empty = root.querySelector<HTMLElement>(":scope > [data-empty]");
    return {
      root, template, empty, fields, name: root.dataset.collection!,
      filter: root.dataset.filter, sort: root.dataset.sort,
      rows: new Map<string, HTMLElement>(),
      size: template.content.querySelectorAll("*").length,
    };
  });
  const records = new Map<string, Row[]>();
  const indexes = new Map<string, Map<string, Row>>();

  function copy(name: string, rows: readonly Row[]): Row[] {
    if (!Object.hasOwn(initial, name)) throw new Error("Unknown collection " + name);
    const fields = new Set(views.filter(view => view.name === name).flatMap(view => view.fields));
    return copyCollectionRows(name, rows, fields);
  }

  function checkSize(changes: ReadonlyMap<string, Row[]>) {
    let total = 0;
    for (const view of views) {
      total += (changes.get(view.name) ?? records.get(view.name) ?? []).length * view.size;
    }
    if (total > 100000) throw new RangeError("Collection templates exceed 100000 DOM elements");
  }

  function render(view: typeof views[number]) {
    const { root, template, name, rows } = view;
    const items = selectCollectionRows(records.get(name)!, view.filter ? String(state.get(view.filter)) : "",
      view.sort, document.documentElement.lang);
    const keep = new Set(records.get(name)!.map(row => row.key));
    const shown = new Set(items.map(row => row.key));
    for (const [key, row] of rows) {
      if (keep.has(key)) row.hidden = !shown.has(key);
      else {
        unmount(row);
        row.remove();
        rows.delete(key);
      }
    }
    if (view.empty) view.empty.hidden = items.length !== 0;
    let previous: Element = template;
    for (const item of items) {
      let row = rows.get(item.key);
      if (!row) {
        row = template.content.firstElementChild!.cloneNode(true) as HTMLElement;
        row.dataset.key = item.key;
        row.dataset.owner = name;
        for (const child of row.querySelectorAll<HTMLElement>("[data-solui]")) {
          child.dataset.soluiOrigin = child.dataset.solui;
          child.dataset.solui += "--item--" + item.key;
          if (child.matches("input[type=date][id]")) {
            const label = child.parentElement?.querySelector<HTMLLabelElement>("legend label");
            child.id = "solui-date-" + child.dataset.solui;
            if (label) label.htmlFor = child.id;
          }
        }
        mount(row);
        rows.set(item.key, row);
      }
      for (const field of row.querySelectorAll<HTMLElement>("[data-field]")) {
        const text = String(item.fields[field.dataset.field!]);
        if (field.textContent !== text) field.textContent = text;
      }
      if (previous.nextElementSibling !== row) previous.after(row);
      previous = row;
    }
  }

  function commit(changes: ReadonlyMap<string, Row[]>, stateKeys: ReadonlySet<string>) {
    for (const [name, rows] of changes) {
      records.set(name, rows);
      indexes.delete(name);
    }
    for (const view of views) {
      if (changes.has(view.name) || (view.filter && stateKeys.has(view.filter))) render(view);
    }
  }

  function read(name: string) {
    const rows = records.get(name);
    if (!rows) throw new Error("Unknown collection " + name);
    return rows;
  }

  function lookup(name: string, key: string) {
    let index = indexes.get(name);
    if (!index) {
      index = new Map(read(name).map(row => [row.key, row]));
      indexes.set(name, index);
    }
    return index.get(key);
  }

  const seed = new Map(Object.entries(initial).map(([key, rows]) => [key, copy(key, rows)]));
  checkSize(seed);
  commit(seed, new Set());
  return { copy, read, lookup, checkSize, commit };
}
