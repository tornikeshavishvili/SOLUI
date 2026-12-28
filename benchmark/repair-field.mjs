import { applyDiagnosticEdit, parse } from "../dist/index.js";

export function compilerRepair(artifact, error, intent) {
  const edit = error.detail?.edit;
  if (!edit || typeof artifact?.source !== "string") return;
  const { source } = artifact;
  const { start, end } = edit.location;
  if (source.slice(start, end) !== edit.expected) return;
  return {
    kind: "compiler-" + edit.kind,
    request: {
      json_schema: {
        type: "object",
        required: ["choice"],
        additionalProperties: false,
        properties: { choice: { enum: edit.choices } },
      },
    },
    messages: [
      { role: "system", content: 'Choose a replacement for the indicated token. Return {"choice":"replacement"}. Preserve the requested behavior.' },
      { role: "user", content: [intent, error.message + ". " + error.detail.hint,
        "Nearby source " + JSON.stringify(source.slice(Math.max(0, start - 90), end + 50)),
        "Replace " + JSON.stringify(edit.expected) + " with a choice from " + JSON.stringify(edit.choices)].join("\n") },
    ],
    apply(proposal) {
      return { ...artifact, source: applyDiagnosticEdit(source, edit, proposal?.choice).source };
    },
  };
}

export function fieldRepair(artifact, error, intent = "This booking action must display the submitted email address on the receipt.") {
  const reference = error.detail?.formReference;
  if (!reference || typeof artifact?.source !== "string") return;
  const { source } = artifact;
  const { start, end } = error.location;
  const current = source.slice(start, end);
  if (!current || !reference.names.length) return;
  return {
    request: {
      json_schema: {
        type: "object",
        required: ["field"],
        additionalProperties: false,
        properties: { field: { enum: reference.names } },
      },
    },
    messages: [
      { role: "system", content: 'Select an existing form field and return {"field":"name"}.' },
      { role: "user", content:
        intent + " " +
        error.message + ". The invalid reference is " + JSON.stringify(current) +
        ". Choose its replacement from the attached form fields " + JSON.stringify(reference.names) + "." },
    ],
    apply(proposal) {
      if (!reference.names.includes(proposal?.field)) throw new Error("Choose one of the listed form field names.");
      return { source: source.slice(0, start) + JSON.stringify(reference.prefix + proposal.field) + source.slice(end) };
    },
  };
}
export function directoryReferenceRepair(artifact, error) {
  const reference = error.detail?.reference;
  if (!reference || typeof artifact?.source !== "string") return;
  const { source } = artifact;
  const { start, end } = error.location;
  if (source.slice(start, end) !== reference.expected) return;
  const dependencies = parse(source).children.flatMap(node => {
    if (reference.kind === "action" && node.kind === "action" && node.children.some(child => child.kind === "request")) {
      return [node.id + " makes a service request"];
    }
    if (reference.kind === "state" && node.kind === "service" && typeof node.props.feedback === "string") {
      return [node.id + " writes feedback to " + node.props.feedback];
    }
    return [];
  }).slice(0, 8);
  return {
    kind: reference.kind,
    request: {
      json_schema: {
        type: "object",
        required: ["id"],
        additionalProperties: false,
        properties: { id: { enum: reference.names } },
      },
    },
    messages: [
      { role: "system", content: 'Select the correct declared ID and return {"id":"name"}.' },
      { role: "user", content: error.message + ". The directory form runs the search request and the live status shows service feedback. " +
        "Nearby source " + JSON.stringify(source.slice(Math.max(0, start - 60), end + 32)) +
        ". Available IDs " + JSON.stringify(reference.names) + ". Related behavior " + JSON.stringify(dependencies) + "." },
    ],
    apply(proposal) {
      if (!reference.names.includes(proposal?.id)) throw new Error("Choose a listed " + reference.kind + " ID.");
      return { ...artifact, source: source.slice(0, start) + JSON.stringify(proposal.id) + source.slice(end) };
    },
  };
}
