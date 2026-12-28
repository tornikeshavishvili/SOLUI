// ASCII advances in font units from the packaged Roboto Latin WOFF2 at weight 400.
// Reproduce with benchmark/font-advances.mjs.
const roboto = [
  508, 528, 656, 1261, 1151, 1500, 1274, 358, 701, 713,
  882, 1162, 403, 566, 540, 845, 1151, 1151, 1151, 1151,
  1151, 1151, 1151, 1151, 1151, 1151, 496, 433, 1041, 1124,
  1071, 968, 1839, 1336, 1276, 1333, 1344, 1164, 1132, 1395,
  1461, 557, 1130, 1285, 1103, 1788, 1461, 1409, 1292, 1409,
  1262, 1216, 1222, 1328, 1304, 1817, 1284, 1230, 1227, 543,
  841, 543, 856, 924, 633, 1114, 1150, 1072, 1155, 1086,
  712, 1150, 1128, 498, 490, 1038, 498, 1796, 1131, 1168,
  1150, 1164, 694, 1057, 670, 1129, 992, 1539, 1016, 969,
  1016, 693, 500, 693, 1393,
];

function advance(char: string, useRoboto: boolean) {
  const code = char.codePointAt(0)!;
  if (useRoboto) {
    const base = code < 128 ? code : char.normalize("NFD").codePointAt(0)!;
    const width = roboto[base - 32];
    if (width !== undefined) return width / 2048;
  }
  if (/\s/.test(char)) return .26;
  if (/\p{Nonspacing_Mark}/u.test(char)) return 0;
  return code < 128 ? .53 : .85;
}

export function textWidth(text: string, font: number, useRoboto = true, spacing = 0) {
  let units = 0;
  let count = 0;
  for (const char of text.slice(0, 10000).trim().replace(/\s+/g, " ")) {
    units += advance(char, useRoboto);
    count++;
  }
  return Math.max(0, units * font + count * spacing);
}

export function estimateLines(text: string, font: number, available: number, useRoboto: boolean, spacing = 0) {
  if (!useRoboto || /[^\s\u0020-\u024f]/.test(text)) {
    return Math.max(1, Math.ceil(textWidth(text, font, useRoboto, spacing) / available));
  }
  const space = advance(" ", useRoboto) * font + spacing;
  let lines = 1;
  let filled = 0;
  for (const word of text.trim().slice(0, 10000).split(/\s+/)) {
    const width = textWidth(word, font, useRoboto, spacing);
    if (filled && filled + space + width > available) {
      lines++;
      filled = 0;
    }
    if (width <= available) {
      filled += (filled ? space : 0) + width;
      continue;
    }
    for (const char of word) {
      const glyph = Math.max(0, advance(char, useRoboto) * font + spacing);
      if (filled && filled + glyph > available) {
        lines++;
        filled = 0;
      }
      filled += glyph;
    }
  }
  return lines;
}
