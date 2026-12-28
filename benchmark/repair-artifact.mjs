const string = { type: "string" };

export class ArtifactEditError extends Error {
  constructor(message, hint) {
    super(message);
    this.hint = hint;
  }
}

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
    throw new ArtifactEditError("Return one to four exact text replacements in edits.");
  }
  const updated = { ...artifact };
  for (const edit of proposal.edits) {
    if (!edit || !Object.hasOwn(artifact, edit.field) || typeof updated[edit.field] !== "string" ||
      typeof edit.find !== "string" || !edit.find || typeof edit.replace !== "string") {
      throw new ArtifactEditError("Each edit needs a source field and exact find and replace text.");
    }
    if (requireChange && edit.find === edit.replace) {
      throw new ArtifactEditError("An edit must change the source text.",
        "Replace text in " + edit.field + " with a different value that addresses the original diagnostic.");
    }
    const text = updated[edit.field];
    const offset = text.indexOf(edit.find);
    if (offset < 0 || text.indexOf(edit.find, offset + 1) >= 0) {
      throw new ArtifactEditError("Find text must match exactly once in field " + edit.field + ".", offset < 0
        ? "Copy the exact current source, including whitespace and punctuation."
        : "Include nearby source text so the match identifies one location.");
    }
    updated[edit.field] = text.slice(0, offset) + edit.replace + text.slice(offset + edit.find.length);
  }
  return updated;
}

export function applyExcerptEdit(artifact, field, excerpt, proposal) {
  const changed = applyArtifactEdits({ [field]: excerpt }, {
    edits: [{ field, find: proposal?.find, replace: proposal?.replace }],
  })[field];
  return {
    excerpt: changed,
    artifact: applyArtifactEdits(artifact, { edits: [{ field, find: excerpt, replace: changed }] }),
  };
}

export function rejectedEditFeedback(error, previous) {
  const diagnostic = "Rejected edit. " + error.message + (error.hint ? " " + error.hint : "");
  return [...previous.filter(defect => !defect.startsWith("Rejected edit. ")), diagnostic];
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

export function directoryPlaceholderRepair(artifact, observations) {
  const placeholders = new Set();
  for (const value of observations ?? []) {
    const { placeholder } = JSON.parse(value);
    if (typeof placeholder === "string") placeholders.add(placeholder);
  }
  if (placeholders.size !== 1) return;
  const current = placeholders.values().next().value;
  if (!current || /["'\\&<>{}\r\n]/u.test(current)) return;
  const matches = [];
  for (const field of ["source", "html", "jsx"]) {
    if (typeof artifact?.[field] !== "string") continue;
    const pattern = new RegExp("(?<=\\s)placeholder\\s*=\\s*([\"'])" + RegExp.escape(current) + "\\1(?=[\\s;/>])", "gu");
    for (const match of artifact[field].matchAll(pattern)) matches.push({ field, find: match[0] });
  }
  if (matches.length !== 1) return;
  const [match] = matches;
  if (artifact[match.field].split(match.find).length !== 2) return;
  return {
    kind: "placeholder",
    request: {
      json_schema: {
        type: "object",
        required: ["decision"],
        additionalProperties: false,
        properties: { decision: { enum: ["remove", "keep"] } },
      },
    },
    messages: [
      { role: "system", content: 'Decide whether to remove a single optional search placeholder. Return {"decision":"remove"} or {"decision":"keep"}.' },
      { role: "user", content: "The browser measured low contrast on the optional placeholder " + JSON.stringify(current) +
        ". The input already has a visible label and the entered text has sufficient contrast. The brief asks to omit placeholder text." },
    ],
    apply(proposal) {
      if (proposal?.decision !== "remove") throw new Error("Choose remove to apply the proposed placeholder fix.");
      return applyArtifactEdits(artifact, { edits: [{ ...match, replace: "" }] }, true);
    },
  };
}
