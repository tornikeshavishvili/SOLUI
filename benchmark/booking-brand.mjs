const initial = "#315a78";
const revised = "#20534b";

const styles = {
  solui: {
    field: "source",
    initial: 'style confirmBrand bg="#315a78" color="#ffffff" radius=6 { at expanded radius=6; }',
    apply: (source, style) => source.replace("version=1 {", "version=1 { " + style)
      .replace('button confirm "Confirm appointment" submit=true;', 'button confirm "Confirm appointment" submit=true style=confirmBrand;'),
    revisions: [["radius=6 {", "radius=16 {"], ["expanded radius=6;", "expanded radius=24;"]],
  },
  "html-css-js": {
    field: "css",
    initial: 'button{background:#315a78;color:#fff;border-radius:6px}@media(min-width:840px){button{border-radius:6px}}',
    apply: (css, style) => css + "\n" + style,
    revisions: [["6px}@", "16px}@"], ["radius:6px}}", "radius:24px}}"]],
  },
  "react-mui": {
    field: "jsx",
    initial: 'sx={{backgroundColor:"#315a78",color:"#ffffff",borderRadius:{xs:"6px",lg:"6px"}}}',
    apply: (jsx, style) => jsx.replace('<Button type="submit" variant="contained">',
      '<Button type="submit" variant="contained" ' + style + '>'),
    revisions: [['xs:"6px"', 'xs:"16px"'], ['lg:"6px"', 'lg:"24px"']],
  },
};

export function brandSeed(stack, reference) {
  const spec = styles[stack];
  const field = spec.field;
  const artifact = { ...reference, [field]: spec.apply(reference[field], spec.initial) };
  const replacement = spec.revisions.reduce((style, [before, after]) => style.replace(before, after),
    spec.initial.replace(initial, revised));
  if (artifact[field].split(spec.initial).length !== 2) throw new Error("The brand seed must contain a unique style excerpt");
  return { artifact, field, excerpt: spec.initial, replacement };
}

export function brandGuidance(stack) {
  const units = {
    solui: "Use bare numbers for pixel radii. Set the base radius for compact screens and the expanded override for desktop.",
    "html-css-js": "Use px lengths. Set the base radius for compact screens and the media query override for desktop.",
    "react-mui": "Use quoted px lengths so MUI uses the literal radii. Set xs for compact screens and lg for desktop.",
  };
  return units[stack] + " The two radius values can look identical in the original. If necessary, replace the whole short style excerpt once.";
}

export async function assessBrand(page, viewport) {
  const expectedRadius = viewport.width < 840 ? "16px" : "24px";
  return page.getByRole("button", { name: "Confirm appointment", exact: true }).evaluate((button, expectedRadius) => {
    const style = getComputedStyle(button);
    const result = [];
    if (style.backgroundColor !== "rgb(32, 83, 75)") {
      result.push("Confirm appointment fill is " + style.backgroundColor + " and should be rgb(32, 83, 75).");
    }
    const radii = [style.borderTopLeftRadius, style.borderTopRightRadius, style.borderBottomRightRadius, style.borderBottomLeftRadius];
    if (radii.some(radius => radius !== expectedRadius)) {
      result.push("Confirm appointment corner radii are " + radii.join(", ") + " and should all be " + expectedRadius + ".");
    }
    return result;
  }, expectedRadius);
}
