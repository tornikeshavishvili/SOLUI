function cell(value) {
  if (value === undefined) return "-";
  if (typeof value === "string" && /^[a-zA-Z#][\w#-]*$/.test(value) && value !== "true" && value !== "false") return value;
  return JSON.stringify(value);
}

export function layoutTable(report, geometryOnly = false) {
  const lines = [report.authority + " " + report.page + " accent=" + report.accent];
  if (report.origin !== undefined) lines.push("origin " + report.origin);
  for (const result of report.results) {
    const { width, height, textScale } = result.view;
    lines.push("view " + [width, height, result.scheme, textScale ?? 1].join(" "));
    if (result.originAvailable === false) lines.push("origin unavailable");
    const names = [...new Set(result.elements.flatMap(item => item[5]))];
    if (names.length) lines.push("caveats " + names.join(","));
    const paint = [...new Set(result.elements.flatMap(item => Object.keys(item[6])))];
    if (result.elements.length) {
      lines.push(["id", "parent", "x", "y", "w", "h", ...(geometryOnly ? [] : ["kind", "layout"]),
        ...paint, ...(names.length ? ["caveats"] : [])].join(" "));
      for (const [id, kind, parent, rect, layout, caveats, appearance] of result.elements) {
        lines.push([id, parent ?? "-", ...rect, ...(geometryOnly ? [] : [kind, layout]),
          ...paint.map(key => cell(appearance[key])),
          ...(names.length ? [caveats.map(name => names.indexOf(name) + 1).join(",") || "-"] : [])].join(" "));
      }
    }
    if (result.findings.length) {
      lines.push("findings " + report.findingSchema.join(" "));
      for (const finding of result.findings) lines.push(finding.join(" "));
    }
    if (result.relations?.length) {
      lines.push("relations " + report.relationSchema.join(" "));
      for (const [from, to, ...values] of result.relations) {
        lines.push([from, to, ...(values[0] === null ? ["unavailable"] : values)].join(" "));
      }
    }
    if (!result.scopeVisible) lines.push("scope absent");
    if (result.sampled) lines.push("collections sampled");
    if (result.total > result.elements.length) lines.push("total " + result.total);
    if (result.findingsTruncated) lines.push("findings truncated");
  }
  lines.push("unverified " + report.unverified.join(","));
  return lines.join("\n");
}
