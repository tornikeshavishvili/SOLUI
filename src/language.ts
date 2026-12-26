export type Scalar = string | number | boolean;
export type Location = { line: number; column: number; start: number; end: number };
export type Element = {
  kind: string;
  id: string;
  props: Record<string, Scalar>;
  values: Record<string, Location>;
  children: Element[];
  location: Location;
};

export class SourceError extends Error {
  constructor(message: string, readonly location: Location) {
    super(message);
  }
}

export function parse(source: string): Element {
  const pattern = /\s+|#[^\r\n]*|"(?:[^"\\\r\n]|\\.)*"|-?(?:0|[1-9]\d*)(?:\.\d+)?|[a-zA-Z_][\w-]*|[{}=;]/y;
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
  const readElement = (depth: number): Element => {
    if (depth > 64) throw new SourceError("Maximum nesting depth is 64", location);
    const start = location;
    const kind = take(identifier, "an element type");
    const id = take(identifier, "an element ID");
    const props: Record<string, Scalar> = Object.create(null);
    const values: Record<string, Location> = Object.create(null);
    const children: Element[] = [];
    while (identifier.test(token)) {
      const propertyLocation = location;
      const key = take(identifier, "a property");
      if (Object.hasOwn(props, key)) throw new SourceError("Duplicate property " + key, propertyLocation);
      take(/^=$/, "=");
      const valueLocation = location;
      const value = take(/^(?:"|[a-zA-Z_]|-?\d)/, "a value");
      values[key] = valueLocation;
      if (value.startsWith('"')) {
        try {
          props[key] = JSON.parse(value) as string;
        } catch {
          throw new SourceError("Invalid string escape", valueLocation);
        }
      } else if (value === "true" || value === "false") {
        props[key] = value === "true";
      } else if (identifier.test(value)) {
        props[key] = value;
      } else {
        const number = Number(value);
        if (!Number.isFinite(number)) throw new SourceError("Number must be finite", valueLocation);
        props[key] = number;
      }
    }
    let end = location.start;
    if (token === "{") {
      advance();
      while (token !== "}" as string) children.push(readElement(depth + 1));
      end = location.end;
      advance();
    } else {
      end = location.end;
      take(/^;$/, "; or {");
    }
    return { kind, id, props, values, children, location: { ...start, end } };
  };
  advance();
  const root = readElement(0);
  if (token) throw new SourceError("Expected end of file", location);
  return root;
}
