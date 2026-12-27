const string = { type: "string" };

export const editsSchema = {
  type: "object",
  required: ["edits"],
  additionalProperties: false,
  properties: {
    edits: {
      type: "array", minItems: 1, maxItems: 4,
      items: {
        type: "object",
        required: ["field", "find", "replace"],
        additionalProperties: false,
        properties: { field: string, find: string, replace: string },
      },
    },
  },
};

export function applyArtifactEdits(artifact, proposal, requireChange = false) {
  if (!Array.isArray(proposal?.edits) || !proposal.edits.length || proposal.edits.length > 4) {
    throw new Error("Return one to four exact text replacements in edits.");
  }
  const updated = { ...artifact };
  for (const edit of proposal.edits) {
    if (!edit || !Object.hasOwn(artifact, edit.field) || typeof updated[edit.field] !== "string" ||
      typeof edit.find !== "string" || !edit.find || typeof edit.replace !== "string") {
      throw new Error("Each edit needs a source field and exact find and replace text.");
    }
    if (requireChange && edit.find === edit.replace) throw new Error("An edit must change the source text.");
    const text = updated[edit.field];
    const offset = text.indexOf(edit.find);
    if (offset < 0 || text.indexOf(edit.find, offset + 1) >= 0) {
      throw new Error("Find text must match exactly once in field " + edit.field + ".");
    }
    updated[edit.field] = text.slice(0, offset) + edit.replace + text.slice(offset + edit.find.length);
  }
  return updated;
}

export function artifactEditSchema(fields) {
  const item = editsSchema.properties.edits.items;
  return {
    ...editsSchema,
    properties: {
      edits: {
        ...editsSchema.properties.edits,
        items: { ...item, properties: { ...item.properties, field: { enum: fields } } },
      },
    },
  };
}

export function directoryDescriptionRepair(artifact, observations, expected) {
  const found = new Set();
  for (const value of observations ?? []) {
    const { description } = JSON.parse(value);
    if (description?.expected === expected) found.add(description.observed);
  }
  if (found.size !== 1) return;
  const current = found.values().next().value;
  const safeText = /^[^"'`&<>\r\n\\]+$/u;
  if (current === expected || !safeText.test(current) || !safeText.test(expected)) return;
  const matches = Object.entries(artifact ?? {}).filter(([field, text]) =>
    ["source", "html", "jsx", "js"].includes(field) && typeof text === "string" && text.includes(current));
  if (matches.length !== 1 || matches[0][1].split(current).length !== 2) return;
  const [field] = matches[0];
  return {
    kind: "description",
    request: {
      json_schema: {
        type: "object",
        required: ["replace"],
        additionalProperties: false,
        properties: { replace: string },
      },
    },
    messages: [
      { role: "system", content: 'Repair one visible text value. Return {"replace":"the requested text"}.' },
      { role: "user", content: "The browser displayed " + JSON.stringify(current) +
        " as the description. The requested description is " + JSON.stringify(expected) + "." },
    ],
    apply(proposal) {
      if (proposal?.replace !== expected) throw new Error("The replacement must be the exact requested description.");
      return applyArtifactEdits(artifact, { edits: [{ field, find: current, replace: proposal.replace }] }, true);
    },
  };
}
