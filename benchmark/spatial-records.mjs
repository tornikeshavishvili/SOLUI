export function layoutRecords(report) {
  const lines = [report.authority + " " + report.page + " accent=" + report.accent];
  if (report.origin !== undefined) lines.push("origin " + report.origin);
  lines.push("rect x y width height");
  const records = new Map();
  const notes = [];
  const names = [...new Set(report.results.flatMap(result => result.elements.flatMap(item => item[5])))];
  if (names.length) lines.push("caveats " + names.join(","));
  const single = report.results.length === 1;
  for (const [index, result] of report.results.entries()) {
    const { width, height, textScale } = result.view;
    const view = "v" + (index + 1);
    lines.push([view, "viewport", width, height, result.scheme, textScale ?? 1].join(" "));
    for (const [id, kind, parent, rect, layout, caveats, appearance] of result.elements) {
      const props = [parent ?? "-", kind, layout,
        ...Object.entries(appearance).sort(([a], [b]) => a.localeCompare(b, "en"))
          .map(([key, value]) => key + "=" + JSON.stringify(value))];
      if (caveats.length) props.push("caveats=" + caveats.map(name => names.indexOf(name) + 1).join(","));
      const entries = records.get(id) ?? [];
      entries.push({ props: props.join(" "), view, rect: rect.join(" ") });
      records.set(id, entries);
    }
    const note = message => notes.push(view + " " + message);
    for (const finding of result.findings) note("finding " + finding.join(" "));
    for (const [from, to, ...values] of result.relations ?? []) {
      note(["relation", from, to, ...(values[0] === null ? ["unavailable"] : values)].join(" "));
    }
    if (result.originAvailable === false) note("origin unavailable");
    if (!result.scopeVisible) note("scope absent");
    if (result.sampled) note("collections sampled");
    if (result.total > result.elements.length) note("total " + result.total);
    if (result.findingsTruncated) note("findings truncated");
  }
  lines.push("box id parent kind layout");
  for (const [id, entries] of records) {
    const groups = new Map();
    for (const { view, props, rect } of entries) {
      const rects = groups.get(props) ?? new Map();
      const views = rects.get(rect) ?? [];
      views.push(view);
      rects.set(rect, views);
      groups.set(props, rects);
    }
    for (const [props, rects] of groups) {
      lines.push("box " + id + " " + props + " " + [...rects].map(([rect, views]) =>
        (single ? "" : views.join(",") + ": ") + rect).join(" | "));
    }
  }
  if (notes.length) {
    if (report.relationSchema) lines.push("relation " + report.relationSchema.join(" "));
    if (report.results.some(result => result.findings.length)) lines.push("finding " + report.findingSchema.join(" "));
    lines.push(...notes);
  }
  lines.push("unverified " + report.unverified.join(","));
  return lines.join("\n");
}
