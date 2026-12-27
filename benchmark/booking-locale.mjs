export const bookingDescription = "Choose a date and enter your email to book.";
export const bookingNotice = "يظهر عنوان بريدك الإلكتروني على إيصال الموعد.";
export const revisedBookingNotice = "لن يظهر عنوان بريدك الإلكتروني إلا على إيصال الموعد.";

export function localizedParagraph(stack, text) {
  return stack === "solui"
    ? 'text localNotice ' + JSON.stringify(text) + ' lang=ar dir=rtl; '
    : '<p lang="ar" dir="rtl">' + text + '</p>';
}

export async function checkBookingLanguages(main, notice, failures, observations) {
  const report = await main.evaluateAll((regions, { description, notice }) => {
    if (regions.length !== 1) return null;
    const [region] = regions;
    const locale = element => ({
      lang: element.closest("[lang]")?.getAttribute("lang") ?? "",
      dir: element.closest("[dir]")?.getAttribute("dir") ?? "",
      computedDir: getComputedStyle(element).direction,
    });
    const paragraphs = Array.from(region.querySelectorAll("p")).flatMap(element => {
      const text = element.textContent.trim();
      if (!text) return [];
      const textRange = document.createRange();
      textRange.selectNodeContents(element);
      const painted = Array.from(textRange.getClientRects()).some(box => box.width > 0 && box.height > 0);
      const actuallyVisible = element.checkVisibility({ opacityProperty: true, visibilityProperty: true });
      const style = getComputedStyle(element);
      const box = element.getBoundingClientRect();
      const horizontalClip = ["hidden", "clip"].includes(style.overflowX) && element.scrollWidth > element.clientWidth + 1;
      const verticalClip = ["hidden", "clip"].includes(style.overflowY) && element.scrollHeight > element.clientHeight + 1;
      const fits = box.left >= -1 && box.right <= document.documentElement.clientWidth + 1 && !horizontalClip && !verticalClip;
      return [{ text, ...locale(element), visible: painted && actuallyVisible, fits }];
    });
    return {
      document: locale(document.documentElement),
      main: locale(region),
      description: paragraphs.filter(paragraph => paragraph.text === description),
      notice: paragraphs.filter(paragraph => paragraph.text === notice),
      visibleParagraphs: paragraphs.filter(paragraph => paragraph.visible).slice(0, 6)
        .map(paragraph => ({ ...paragraph, text: paragraph.text.slice(0, 140) })),
    };
  }, { description: bookingDescription, notice });
  if (!report) {
    failures.add("Expected one visible main landmark while checking the booking languages.");
    return;
  }
  const matches = (values, language, direction) =>
    values.lang.toLowerCase().split("-")[0] === language && values.computedDir === direction;
  const previousSize = failures.size;
  if (!matches(report.document, "en", "ltr") || !matches(report.main, "en", "ltr")) {
    failures.add("Keep the document and the Booking main in English and left-to-right.");
  }
  if (report.description.length !== 1 || !report.description[0].visible || !report.description[0].fits ||
      !matches(report.description[0], "en", "ltr")) {
    failures.add("Show one unclipped English booking description with left-to-right direction.");
  }
  if (report.notice.length !== 1 || !report.notice[0].visible || !report.notice[0].fits) {
    failures.add("The description must show the exact Arabic privacy notice once in a visible, unclipped paragraph on Booking.");
  } else if (!matches(report.notice[0], "ar", "rtl") || report.notice[0].dir.toLowerCase() !== "rtl") {
    failures.add("Set the Arabic privacy notice's inherited HTML language to ar and HTML direction to rtl.");
  }
  if (failures.size !== previousSize && observations) observations.add(JSON.stringify({
    documentLanguage: report.document, mainLanguage: report.main, paragraphs: report.visibleParagraphs,
  }));
}
