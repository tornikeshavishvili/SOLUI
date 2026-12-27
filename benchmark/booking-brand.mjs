const initial = { fill: "#315a78", compactRadius: 6, expandedRadius: 6 };
const revised = { fill: "#20534b", compactRadius: 16, expandedRadius: 24 };

const styles = {
  solui: {
    field: "source",
    render: ({ fill, compactRadius, expandedRadius }) =>
      'style confirmBrand bg="' + fill + '" color="#ffffff" radius=' + compactRadius + ' { at expanded radius=' + expandedRadius + '; }',
    apply: (source, style) => source.replace("version=1 {", "version=1 { " + style)
      .replace('button confirm "Confirm appointment" submit=true;', 'button confirm "Confirm appointment" submit=true style=confirmBrand;'),
  },
  "html-css-js": {
    field: "css",
    render: ({ fill, compactRadius, expandedRadius }) => 'button{background:' + fill + ';color:#fff;border-radius:' +
      compactRadius + 'px}@media(min-width:840px){button{border-radius:' + expandedRadius + 'px}}',
    apply: (css, style) => css + "\n" + style,
  },
  "react-mui": {
    field: "jsx",
    render: ({ fill, compactRadius, expandedRadius }) => 'sx={{backgroundColor:"' + fill + '",color:"#ffffff",borderRadius:{xs:"' +
      compactRadius + 'px",lg:"' + expandedRadius + 'px"}}}',
    apply: (jsx, style) => jsx.replace('<Button type="submit" variant="contained">',
      '<Button type="submit" variant="contained" ' + style + '>'),
  },
};

export function brandSeed(stack, reference) {
  const spec = styles[stack];
  const field = spec.field;
  const excerpt = spec.render(initial);
  const artifact = { ...reference, [field]: spec.apply(reference[field], excerpt) };
  if (artifact[field].split(excerpt).length !== 2) throw new Error("The brand seed must contain a unique style excerpt");
  return { artifact, field, excerpt, replacement: spec.render(revised) };
}

export const brandValueSchema = {
  type: "object",
  required: ["fill", "compactRadius", "expandedRadius"],
  additionalProperties: false,
  properties: {
    fill: { type: "string", pattern: "^#[0-9a-fA-F]{6}$" },
    compactRadius: { type: "integer", minimum: 0, maximum: 100 },
    expandedRadius: { type: "integer", minimum: 0, maximum: 100 },
  },
};

export function brandStyleExcerpt(stack, values) {
  if (typeof values?.fill !== "string" || !/^#[\da-f]{6}$/i.test(values.fill) ||
    ![values.compactRadius, values.expandedRadius].every(radius => Number.isInteger(radius) && radius >= 0 && radius <= 100)) {
    throw new Error("The fill needs six hex digits and the pixel radii need integers from zero to 100.");
  }
  return styles[stack].render(values);
}

export function brandGuidance(stack) {
  const units = {
    solui: "Use bare numbers for pixel radii. Set the base radius for compact screens and the expanded override for desktop.",
    "html-css-js": "Use px lengths. Set the base radius for compact screens and the media query override for desktop.",
    "react-mui": "Use quoted px lengths so MUI uses the literal radii. Set xs for compact screens and lg for desktop.",
  };
  return units[stack] + " The two radius values can look identical in the original. If necessary, replace the whole short style excerpt once.";
}

export async function assessBrand(page, viewport, checkTextColor) {
  const expectedRadius = viewport.width < 840 ? "16px" : "24px";
  return page.getByRole("button", { name: "Confirm appointment", exact: true }).evaluate((button, { expectedRadius, checkTextColor }) => {
    const style = getComputedStyle(button);
    const result = [];
    if (style.backgroundColor !== "rgb(32, 83, 75)") {
      result.push("Confirm appointment fill is " + style.backgroundColor + " and should be rgb(32, 83, 75).");
    }
    if (checkTextColor && style.color !== "rgb(255, 255, 255)") {
      result.push("Confirm appointment text must keep its white color.");
    }
    const radii = [style.borderTopLeftRadius, style.borderTopRightRadius, style.borderBottomRightRadius, style.borderBottomLeftRadius];
    if (radii.some(radius => radius !== expectedRadius)) {
      result.push("Confirm appointment corner radii are " + radii.join(", ") + " and should all be " + expectedRadius + ".");
    }
    return result;
  }, { expectedRadius, checkTextColor });
}
