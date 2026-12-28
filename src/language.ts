export type Scalar = string | number | boolean;
export type Location = { line: number; column: number; start: number; end: number };
export type Element = {
  kind: string;
  id: string;
  identifier: Location;
  props: Record<string, Scalar>;
  values: Record<string, Location>;
  assignments: Record<string, Location>;
  children: Element[];
  location: Location;
};

export class SourceError extends Error {
  constructor(message: string, readonly location: Location, public file?: string, readonly detail?: {
    hint: string;
    related: { location: Location; file?: string }[];
    formReference?: { names: string[]; prefix: "" | "$form." };
    reference?: { kind: "action" | "page" | "state"; names: string[]; expected: string };
    property?: { name: string; choices: string[]; remaining: number };
  }) {
    super(message);
  }
}

const primaryProperties = new Map([
  ["state", "value"], ["set", "value"], ["include", "file"], ["use", "component"],
  ["form", "action"], ["link", "to"], ["repeat", "collection"], ["table", "collection"],
  ["slot", "component"], ["image", "src"], ["video", "src"], ["audio", "src"],
]);
const identifier = /^[a-zA-Z_][\w-]*$/;
const propertyName = /^@?[a-zA-Z_][\w-]*$/;
const textProperty = (kind: string) => kind === "app" || kind === "page" ? "title" : "label";

export function parse(source: string): Element {
  if (source.length > 4_000_000) throw new SourceError("Source exceeds four million characters", { line: 1, column: 1, start: 0, end: 0 });
  const pattern = /\s+|#[^\r\n]*|"(?:[^"\\\r\n]|\\.)*"|-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?|@?[a-zA-Z_][\w-]*|[{}=;]/y;
  const trivia = /\s+|#[^\r\n]*/y;
  let offset = 0;
  let line = 1;
  let column = 1;
  let token = "";
  let location: Location = { line, column, start: 0, end: 0 };
  let previous = location;
  const advance = () => {
    previous = location;
    while (true) {
      location = { line, column, start: offset, end: offset };
      if (offset === source.length) {
        token = "";
        return;
      }
      pattern.lastIndex = offset;
      const match = pattern.exec(source);
      if (!match) throw new SourceError("Unexpected character", location);
      token = match[0];
      offset = pattern.lastIndex;
      location.end = offset;
      const lines = token.split(/\r\n|\n|\r/);
      line += lines.length - 1;
      column = lines.length === 1 ? column + token.length : lines.at(-1)!.length + 1;
      if (!/^[\s#]/.test(token)) return;
    }
  };
  const take = (expected: RegExp, label: string) => {
    const value = token;
    if (!expected.test(value)) throw new SourceError("Expected " + label, location);
    advance();
    return value;
  };
  const readValue = () => {
    const valueLocation = location;
    const value = take(/^(?:"|[a-zA-Z_]|-?\d)/, "a value");
    if (value.startsWith('"')) {
      try {
        return JSON.parse(value) as string;
      } catch {
        throw new SourceError("Invalid string escape", valueLocation);
      }
    }
    if (value === "true" || value === "false") return value === "true";
    if (identifier.test(value)) return value;
    const number = Number(value);
    if (!Number.isFinite(number)) throw new SourceError("Number must be finite", valueLocation);
    return number;
  };
  let declarations = 0;
  const readElement = (depth: number): Element => {
    if (depth > 64) throw new SourceError("Maximum nesting depth is 64", location);
    if (++declarations > 50000) throw new SourceError("More than 50000 declarations", location);
    const start = location;
    const kind = take(identifier, "an element type");
    const idLocation = location;
    const id = take(identifier, "an element ID");
    if (id.length > 128) throw new SourceError("An ID can contain up to 128 characters", idLocation);
    const props: Record<string, Scalar> = Object.create(null);
    const values: Record<string, Location> = Object.create(null);
    const assignments: Record<string, Location> = Object.create(null);
    const children: Element[] = [];
    const primary = primaryProperties.get(kind);
    if (token === "=" && primary) {
      const start = location;
      advance();
      values[primary] = location;
      assignments[primary] = { ...start, end: location.end };
      props[primary] = readValue();
    }
    const label = textProperty(kind);
    if (token.startsWith('"')) {
      values[label] = location;
      assignments[label] = location;
      props[label] = readValue();
    }
    while (propertyName.test(token)) {
      if (location.line > previous.line) {
        let after = location.end;
        trivia.lastIndex = after;
        while (trivia.test(source)) after = trivia.lastIndex;
        if (source[after] !== "=") break;
      }
      const propertyLocation = location;
      const key = take(propertyName, "a property");
      if (Object.hasOwn(props, key)) throw new SourceError("Duplicate property " + key, propertyLocation);
      if (token !== "=") {
        throw new SourceError("Expected = after property " + key, location, undefined, {
          hint: "Use one identifier after " + kind + ". Put any quoted title or label directly after the ID. Write each property as name=value.",
          related: [{ location: idLocation }, { location: propertyLocation }],
        });
      }
      advance();
      values[key] = location;
      assignments[key] = { ...propertyLocation, end: location.end };
      props[key] = readValue();
    }
    if (token.startsWith('"')) {
      const earlierLabel = values[label];
      throw new SourceError("Unexpected quoted text in " + kind + " " + id, location, undefined, {
        hint: earlierLabel
          ? "Give " + kind + " " + id + " a single " + label + ". The earlier value is already set."
          : "Put the quoted " + label + (primary ? " after the ID or its positional value" : " immediately after the ID") +
            " or write " + label + '="text".',
        related: [{ location: earlierLabel ?? idLocation }],
      });
    }
    let end = location.start;
    if (token === "{") {
      advance();
      while (!/^}$/.test(token)) {
        if (!token) throw new SourceError("Expected } to close " + kind + " " + id, location);
        children.push(readElement(depth + 1));
      }
      end = location.end;
      advance();
    } else if (token === ";") {
      end = location.end;
      advance();
    } else if (!token || token === "}" || location.line > previous.line) {
      end = previous.end;
    } else {
      throw new SourceError("Expected a newline, ; or {", location);
    }
    return { kind, id, identifier: idLocation, props, values, assignments, children, location: { ...start, end } };
  };
  advance();
  const root = readElement(0);
  if (token) throw new SourceError("Expected end of file", location);
  return root;
}

export function compactSource(source: string): string {
  const literal = (value: Scalar) => typeof value === "string" && identifier.test(value) &&
    value !== "true" && value !== "false" ? value : Object.is(value, -0) ? "-0" : JSON.stringify(value);
  const lines: string[] = [];
  function emit(node: Element, inForm = false) {
    const primary = primaryProperties.get(node.kind);
    const label = textProperty(node.kind);
    const entries = Object.entries(node.props).filter(([name, value]) =>
      !(inForm && node.kind === "button" && name === "submit" && value === true && node.props.action === undefined));
    const positional = entries[0]?.[0] === primary ? entries.shift() : undefined;
    const quoted = entries[0]?.[0] === label && typeof entries[0][1] === "string" ? entries.shift() : undefined;
    const header = node.kind + " " + node.id + (positional ? "=" + literal(positional[1]) : "") +
      (quoted ? " " + JSON.stringify(quoted[1]) : "") +
      entries.map(([key, value]) => " " + key + "=" + literal(value)).join("");
    if (node.children.length) {
      lines.push(header + "{");
      for (const child of node.children) emit(child, inForm || node.kind === "form");
      lines.push("}");
    } else {
      lines.push(header);
    }
  }
  emit(parse(source));
  return lines.join("\n") + "\n";
}
