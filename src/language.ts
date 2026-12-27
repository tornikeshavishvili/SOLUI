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

export function parse(source: string): Element {
  if (source.length > 4_000_000) throw new SourceError("Source exceeds four million characters", { line: 1, column: 1, start: 0, end: 0 });
  const pattern = /\s+|#[^\r\n]*|"(?:[^"\\\r\n]|\\.)*"|-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?|[a-zA-Z_][\w-]*|[{}=;]/y;
  const identifier = /^[a-zA-Z_][\w-]*$/;
  let offset = 0;
  let line = 1;
  let column = 1;
  let token = "";
  let location: Location = { line, column, start: 0, end: 0 };
  const advance = () => {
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
    const textProperty = kind === "app" || kind === "page" ? "title" : "label";
    if (token.startsWith('"')) {
      values[textProperty] = location;
      assignments[textProperty] = location;
      props[textProperty] = readValue();
    }
    while (identifier.test(token)) {
      const propertyLocation = location;
      const key = take(identifier, "a property");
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
      const previous = values[textProperty];
      throw new SourceError("Unexpected quoted text in " + kind + " " + id, location, undefined, {
        hint: previous
          ? "Give " + kind + " " + id + " a single " + textProperty + ". The earlier value is already set."
          : "Put the quoted " + textProperty + " immediately after the ID or write " + textProperty + '="text".',
        related: [{ location: previous ?? idLocation }],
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
    } else {
      end = location.end;
      take(/^;$/, "; or {");
    }
    return { kind, id, identifier: idLocation, props, values, assignments, children, location: { ...start, end } };
  };
  advance();
  const root = readElement(0);
  if (token) throw new SourceError("Expected end of file", location);
  return root;
}
