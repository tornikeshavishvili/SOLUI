export async function measureContrastPaint({ images, ink, separateBackgrounds }) {
  const decoded = await Promise.all(images.map(async bytes => {
    const image = new Image();
    image.src = "data:image/png;base64," + bytes;
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = image.width;
    canvas.height = image.height;
    const context = canvas.getContext("2d");
    context.drawImage(image, 0, 0);
    return { width: image.width, height: image.height, data: context.getImageData(0, 0, image.width, image.height).data };
  }));
  const [visible, background] = decoded;
  if (visible.width !== background.width || visible.height !== background.height) return null;
  // Canvas pixel arrays clamp fractional values when mapped.
  const luminance = rgb => rgb.reduce((total, channel, index) => {
    const value = channel / 255;
    const linear = value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
    return total + linear * [0.2126, 0.7152, 0.0722][index];
  }, 0);
  const contrast = (a, b) => (Math.max(a, b) + .05) / (Math.min(a, b) + .05);
  let changed = 0;
  let minRatio = Infinity;
  let peakObserved = 0;
  const backgrounds = new Map();
  for (let i = 0; i < visible.data.length; i += 4) {
    const fg = visible.data.slice(i, i + 3);
    const bg = background.data.slice(i, i + 3);
    if (Math.max(...fg.map((channel, j) => Math.abs(channel - bg[j]))) < 2) continue;
    changed++;
    const hex = "#" + Array.from(bg, channel => channel.toString(16).padStart(2, "0")).join("");
    const group = backgrounds.get(hex) ?? { background: hex, pixels: 0, peakObserved: 0, strongestInk: null };
    const base = luminance(bg);
    const observed = contrast(luminance(fg), base);
    group.pixels++;
    if (observed > group.peakObserved) {
      group.peakObserved = observed;
      group.strongestInk = "#" + Array.from(fg, channel => channel.toString(16).padStart(2, "0")).join("");
    }
    backgrounds.set(hex, group);
    peakObserved = Math.max(peakObserved, observed);
    if (ink) minRatio = Math.min(minRatio, contrast(luminance(ink.slice(0, 3).map((channel, j) =>
      channel * ink[3] + bg[j] * (1 - ink[3]))), base));
  }
  return { changed, backgrounds: [...backgrounds.keys()].slice(0, 8), backgroundCount: backgrounds.size,
    computedMinimum: Number.isFinite(minRatio) ? minRatio : null, peakObserved: changed ? peakObserved : null,
    ...(separateBackgrounds && { backgroundGroups: [...backgrounds.values()] }) };
}
