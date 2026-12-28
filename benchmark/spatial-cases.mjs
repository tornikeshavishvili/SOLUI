// Each case has independent authored rectangles for browser and model scoring.
export function spatialCase(seed = 0) {
  const inset = 12 + seed * 3;
  const top = 18 + seed * 2;
  const moved = 98 + seed * 5;
  const width = 50 + seed * 4;
  const base = {
    frame: [0, 0, 240, 140],
    amber: [inset, top, width, 36],
    teal: [moved, 24, 32, 58],
    coral: [156, 88, 44, 34],
  };
  const fill = { frame: "#efeff2", amber: "#aa670b", teal: "#007470", coral: "#b13c45" };
  const revised = { ...base, teal: [inset + 5, 24, 32, 58] };
  const phone = { ...base, frame: [0, 0, 184, 140], coral: [138, 88, 44, 34] };
  const svg = (rectangles) => '<svg xmlns="http://www.w3.org/2000/svg" width="' + rectangles.frame[2] + '" height="140">' +
    Object.entries(rectangles).map(([id, [x, y, w, h]]) =>
      '<rect id="' + id + '" x="' + x + '" y="' + y + '" width="' + w + '" height="' + h + '" fill="' + fill[id] + '"/>',
    ).join("") + "</svg>";
  const source = (changed = false) => `app geometry brand=false version=1 {
style frameStyle position=relative width=240 height=140 bg="${fill.frame}" overflow=hidden {
  at compact width=184
}
${Object.entries(changed ? revised : base).slice(1).map(([id, [x, y, w, h]]) =>
  `style ${id}Style position=absolute x=${x} y=${y} width=${w} height=${h} bg="${fill[id]}"` +
  (id === "coral" ? "{\nat compact x=138\n}" : "")).join("\n")}
page index "Geometry" {
stack frame style=frameStyle {
stack amber style=amberStyle
stack teal style=tealStyle
stack coral style=coralStyle
}
}
}
`;
  const inline = `app geometry brand=false version=1{
page index "Geometry"{
stack frame @position=relative @width=240 @height=140 @bg="${fill.frame}" @overflow=hidden{
${Object.entries(base).slice(1).map(([id, [x, y, w, h]]) =>
  `stack ${id} @position=absolute @x=${x} @y=${y} @width=${w} @height=${h} @bg="${fill[id]}"`).join("\n")}
}
}
}
`;
  const questions = [
    "What is the x,y,width,height of amber relative to frame?",
    "Which of amber, teal and coral is tallest?",
    "What is the horizontal gap in CSS pixels between amber's right edge and teal's left edge?",
    "What is the six-digit hex fill of coral?",
    "After moving teal's left edge to " + revised.teal[0] + " pixels relative to frame, does its rectangle overlap amber?",
  ];
  const answers = [base.amber, "teal", moved - (inset + width), fill.coral, true];
  return { source: source(), revisedSource: source(true), inline, svg: svg(base), revisedSvg: svg(revised), base, revised, phone, questions, answers };
}

export function gridCase(rtl) {
  const source = `app gridExample version=1 brand=false dir=${rtl ? "rtl" : "ltr"}{
style layout display=grid columns=3 width=240 height=140 padding=8 gap=6{
at compact columns=1 width=184 height=164
}
page index "Grid"{
stack frame style=layout{
stack amber @height=36
stack teal @height=58
stack coral @height=34
}
}
}
`;
  const wide = { frame: [0, 0, 240, 140], amber: [8, 8, 70.67, 36], teal: [84.67, 8, 70.67, 58], coral: [161.33, 8, 70.67, 34] };
  if (rtl) {
    for (const id of ["amber", "teal", "coral"]) {
      const [x, , w] = wide[id];
      wide[id][0] = 240 - x - w;
    }
  }
  const phone = { frame: [0, 0, 184, 164], amber: [8, 8, 168, 36], teal: [8, 50, 168, 58], coral: [8, 114, 168, 34] };
  return { source, wide, phone };
}
