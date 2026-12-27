export function fieldRepair(artifact, error) {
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
        "This booking action must display the submitted email address on the receipt. " +
        error.message + ". The invalid reference is " + JSON.stringify(current) +
        ". Choose its replacement from the attached form fields " + JSON.stringify(reference.names) + "." },
    ],
    apply(proposal) {
      if (!reference.names.includes(proposal?.field)) throw new Error("Choose one of the listed form field names.");
      return { source: source.slice(0, start) + JSON.stringify(reference.prefix + proposal.field) + source.slice(end) };
    },
  };
}
