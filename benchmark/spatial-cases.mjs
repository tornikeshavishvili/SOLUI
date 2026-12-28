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

export function gridCase(rtl, seed = 0) {
  const wideWidth = 240 + 6 * seed;
  const narrowWidth = 184 + 4 * seed;
  const narrowHeight = 164 + 2 * seed;
  const amberHeight = 36 + seed;
  const tealHeight = 58 + seed;
  const source = `app gridExample version=1 brand=false dir=${rtl ? "rtl" : "ltr"}{
style layout display=grid columns=3 width=${wideWidth} height=140 padding=8 gap=6{
at compact columns=1 width=${narrowWidth} height=${narrowHeight}
}
page index "Grid"{
stack frame style=layout{
stack amber @height=${amberHeight}
stack teal @height=${tealHeight}
stack coral @height=34
}
}
}
`;
  const track = (wideWidth - 28) / 3;
  const wide = { frame: [0, 0, wideWidth, 140], amber: [8, 8, track, amberHeight], teal: [14 + track, 8, track, tealHeight],
    coral: [20 + 2 * track, 8, track, 34] };
  if (rtl) {
    for (const id of ["amber", "teal", "coral"]) {
      const [x, , w] = wide[id];
      wide[id][0] = wideWidth - x - w;
    }
  }
  const phone = { frame: [0, 0, narrowWidth, narrowHeight], amber: [8, 8, narrowWidth - 16, amberHeight],
    teal: [8, 14 + amberHeight, narrowWidth - 16, tealHeight], coral: [8, 20 + amberHeight + tealHeight, narrowWidth - 16, 34] };
  const html = `<!doctype html><html lang="en" dir="${rtl ? "rtl" : "ltr"}"><meta charset="utf-8"><title>Grid</title>
<style>
#frame{box-sizing:border-box; display:grid; grid-template-columns:repeat(3,minmax(0,1fr)); width:${wideWidth}px;
height:140px;padding:8px;gap:6px;align-content:start}
#amber{height:${amberHeight}px}#teal{height:${tealHeight}px}#coral{height:34px}
@media(max-width:599px){#frame{grid-template-columns:minmax(0,1fr);width:${narrowWidth}px;height:${narrowHeight}px}}
</style><main><section id="frame"><div id="amber"></div><div id="teal"></div><div id="coral"></div></section></main></html>`;
  return { source, wide, phone, html };
}

export function nestedCase(seed) {
  const group = [12 + seed * 5, 20 + seed * 3, 145, 100];
  const marker = [8 + seed * 2, 12, seed % 2 ? 40 : 24, seed % 2 ? 50 : 18 + seed];
  const tile = [116 + seed, 30 + seed * 2, 40, 45 - seed];
  const frame = [0, 0, 240, 170];
  const colors = { frame: "#f4f3fa", panel: "#9dadf2", marker: "#2841a0", tile: "#a74419" };
  const local = [group[0] + marker[0], group[1] + marker[1], marker[2], marker[3]];
  const move = seed % 2 ? 22 : 110;
  const movedX = group[0] + move;
  const overlap = movedX < tile[0] + tile[2] && movedX + marker[2] > tile[0] &&
    local[1] < tile[1] + tile[3] && local[1] + marker[3] > tile[1];
  const svgRect = (id, [x, y, w, h]) =>
    `<rect id="${id}" x="${x}" y="${y}" width="${w}" height="${h}" fill="${colors[id]}"/>`;
  const soluiRect = (id, [x, y, w, h], position = "absolute") =>
    `stack ${id} @position=${position} @x=${x} @y=${y} @width=${w} @height=${h} @bg="${colors[id]}"`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="240" height="170">
${svgRect("frame", frame)}
<g transform="translate(${group[0]} ${group[1]})">
${svgRect("panel", [0, 0, group[2], group[3]])}
${svgRect("marker", marker)}
</g>
${svgRect("tile", tile)}
</svg>`;
  const source = `app diagram version=1 brand=false{
page home "Layout"{
${soluiRect("frame", frame, "relative")}{
${soluiRect("panel", group)}{
${soluiRect("marker", marker)}
}
${soluiRect("tile", tile)}
}
}
}`;
  const questions = [
    "What is the x,y,width,height of marker relative to frame?",
    "How many pixels is marker's top edge below panel's top edge?",
    "Which of marker and tile has the larger area?",
    "What is the six-digit hex fill of panel?",
    "Set marker's x offset relative to panel to " + move + "px. Does its rectangle intersect tile?",
  ];
  return { svg, source, boxes: { frame, panel: group, marker: local, tile }, questions,
    answers: [local, marker[1], marker[2] * marker[3] > tile[2] * tile[3] ? "marker" : "tile", colors.panel, overlap] };
}
