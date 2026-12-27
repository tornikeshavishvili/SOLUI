const hideOutline = "main:focus-visible { outline: none !important; }";
const hideRtlInk = `main p:dir(rtl) {
  color: transparent !important;
  -webkit-text-fill-color: transparent !important;
  text-shadow: none !important;
}`;

export async function checkBookingFocusPaint(page, notice) {
  const main = page.getByRole("main");
  const measurement = await main.getByText(notice, { exact: true }).evaluate(node => {
    const main = node.closest("main");
    if (!main?.matches(":focus-visible")) return null;
    const style = getComputedStyle(main);
    if (style.outlineStyle === "none") return null;
    const text = document.createRange();
    text.selectNodeContents(node);
    const box = text.getBoundingClientRect();
    const x = Math.max(0, Math.floor(box.left));
    const y = Math.max(0, Math.floor(box.top));
    const width = Math.min(innerWidth, Math.ceil(box.right)) - x;
    const height = Math.min(innerHeight, Math.ceil(box.bottom)) - y;
    return width > 0 && height > 0 ? {
      clip: { x, y, width, height },
      outline: {
        selector: main.id ? "#" + CSS.escape(main.id) : "main",
        style: style.outlineStyle, width: style.outlineWidth, offset: style.outlineOffset,
      },
    } : null;
  });
  if (!measurement) return null;
  const { clip, outline } = measurement;

  const screenshots = [];
  for (const style of ["", hideOutline, hideOutline + hideRtlInk]) {
    const png = await page.screenshot({ clip, style, animations: "disabled", scale: "css" });
    screenshots.push("data:image/png;base64," + png.toString("base64"));
  }
  // Decode on a blank page in a separate context so the artifact's styles and
  // content security policy never participate in the pixel comparison.
  const reader = await page.context().browser().newPage();
  try {
    const counts = await reader.evaluate(async ({ screenshots, width, height }) => {
      const [focused, withoutOutline, withoutInk] = await Promise.all(screenshots.map(async source => {
        const img = new Image();
        img.src = source;
        await img.decode();
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const context = canvas.getContext("2d");
        context.drawImage(img, 0, 0);
        return context.getImageData(0, 0, width, height).data;
      }));
      const colorChanged = (a, b, index) => Math.max(
        Math.abs(a[index] - b[index]), Math.abs(a[index + 1] - b[index + 1]), Math.abs(a[index + 2] - b[index + 2]),
      ) >= 32;
      let noticeInkPixels = 0;
      let overlappingPixels = 0;
      for (let index = 0; index < focused.length; index += 4) {
        if (!colorChanged(withoutOutline, withoutInk, index)) continue;
        noticeInkPixels++;
        if (colorChanged(focused, withoutOutline, index)) overlappingPixels++;
      }
      return { noticeInkPixels, overlappingPixels };
    }, { screenshots, width: clip.width, height: clip.height });
    return { clip, outline, ...counts };
  } finally {
    await reader.close();
  }
}
