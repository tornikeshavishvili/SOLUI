import { AxeBuilder } from "@axe-core/playwright";
import { describeUnboundLabel, findDateLabelOverlaps, findUnboundLabels } from "../dist/input-layout.js";
import { bookingObservation, describeBookingLandmark, describeBookingValidation } from "./booking-observation.mjs";
import { checkBookingLanguages } from "./booking-locale.mjs";
import { checkBookingFocusPaint } from "./booking-focus-paint.mjs";

export function bookingCheckProfile(protocolId) {
  const protocol = protocolId.replace(/(?:-compiler-edit)?(?:-codex(?:-continuing)?)?$/, "");
  const focusDiagnostics = ["paired-v48", "paired-v49", "paired-booking-encoding-v1", "paired-booking-encoding-v2"].includes(protocol);
  const submitDiagnostics = protocol === "paired-v47" || focusDiagnostics;
  const routeDiagnostics = ["paired-v44", "paired-v45"].includes(protocol) || submitDiagnostics;
  const twoBrowserProtocol = ["paired-v42", "paired-v43"].includes(protocol) || routeDiagnostics;
  const focusPaint = protocol === "paired-v41" || twoBrowserProtocol;
  return { focusDiagnostics, submitDiagnostics, routeDiagnostics, twoBrowserProtocol, focusPaint,
    formDiagnostics: focusPaint || protocol === "paired-v40" };
}

export async function probeDateInput(browser) {
  const page = await browser.newPage();
  try {
    return await page.evaluate(() => {
      const input = document.createElement("input");
      input.type = "date";
      return input.type;
    });
  } finally {
    await page.close();
  }
}

export async function assessBooking(page, viewport, expected, manualChecks, observations, {
  targetedRepair, visualChecks, routeFocus, mixedLocale, formDiagnostics, focusPaint, allowDateFallback, routeDiagnostics,
  submitDiagnostics, focusDiagnostics,
}) {
  const failures = new Set();
  const main = page.getByRole("main");
  const navigation = page.getByRole("navigation");
  const link = name => navigation.getByRole("link", { name, exact: true });
  const heading = name => main.getByRole("heading", { name, level: 1, exact: true });
  const date = main.getByLabel(/^Appointment date\b/i);
  const email = main.getByLabel(/^Email address\b/i);
  const status = main.getByRole("status");
  const button = main.getByRole("button", { name: "Confirm appointment", exact: true });
  const booking = "Book an appointment";
  const receipt = "Appointment receipt";

  async function screen(name, trigger) {
    await heading(name).waitFor({ state: "visible" });
    if (await main.count() !== 1) {
      failures.add("Expected one visible main landmark on " + name + ".");
      return;
    }
    if (mixedLocale && name === booking) await checkBookingLanguages(main, expected, failures, observations);
    if (routeFocus && trigger) {
      const focused = await main.evaluate(async region => {
        for (let frame = 0; frame < 4 && !region.contains(document.activeElement); frame++) {
          await new Promise(requestAnimationFrame);
        }
        return region.contains(document.activeElement);
      });
      if (!focused) failures.add("Move keyboard focus into " + name + " after " + trigger + ".");
    }
    if (focusPaint && name === booking) {
      const notice = main.getByText(expected, { exact: true });
      if (await notice.count() !== 1 || !await notice.isVisible()) return;
      await page.evaluate(() => document.fonts.ready);
      const paint = await checkBookingFocusPaint(page, expected);
      const state = trigger ? " after " + trigger : " on initial display";
      if (paint?.overlappingPixels) {
        const detail = focusDiagnostics
          ? " On " + paint.outline.selector + ":focus-visible, computed outline style is " + paint.outline.style +
            ", width is " + paint.outline.width + ", and offset is " + paint.outline.offset +
            ". Set an explicit visible outline on that main landmark with positive outline-offset and room at its edges."
          : "";
        failures.add("The Booking main focus outline paints over the Arabic notice at " + viewport.width + "px" +
          state + ". Keep the focus cue visible and move the outline outside the text." + detail);
      } else if (paint && !paint.noticeInkPixels) {
        manualChecks.add("Booking at " + viewport.width + "px" + state + ": focus outline versus Arabic text.");
      }
    }
  }

  async function audit(name) {
    const clipped = await main.evaluate(region => {
      const root = document.documentElement;
      if (root.scrollWidth > root.clientWidth + 1) return "document";
      for (const element of region.querySelectorAll("h1, p, label, button, input, a, [role=status]")) {
        if (!element.getClientRects().length) continue;
        const box = element.getBoundingClientRect();
        if (box.left < -1 || box.right > root.clientWidth + 1) {
          return (element.textContent.trim() || element.getAttribute("name") || element.tagName).slice(0, 100);
        }
        if (element instanceof HTMLInputElement) continue;
        const style = getComputedStyle(element);
        const horizontal = ["clip", "hidden"].includes(style.overflowX) && element.scrollWidth > element.clientWidth + 1;
        const vertical = ["clip", "hidden"].includes(style.overflowY) && element.scrollHeight > element.clientHeight + 1;
        if (horizontal || vertical) return element.textContent.trim().slice(0, 100) || element.tagName;
      }
      return "";
    });
    if (clipped) failures.add(name + " clips or overflows at " + viewport.width + "px near " + clipped + ".");
    const result = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
    for (const finding of result.violations) {
      const affected = targetedRepair ? " Affected elements " + finding.nodes.slice(0, 3).map(node => node.target.join(" ")).join(", ") + "." : "";
      failures.add(name + " accessibility " + finding.id + ": " + finding.help + affected);
    }
    for (const finding of result.incomplete) {
      manualChecks.add(name + " at " + viewport.width + "px: " + finding.id + " for " +
        finding.nodes.map(node => node.target.join(" ")).join(", "));
    }
  }

  try {
    await screen(booking);
  } catch {
    const problem = routeDiagnostics && await describeBookingLandmark(page, booking);
    return [problem || "Start on Booking with one visible main and a level-one heading " + booking + "."];
  }
  if (!mixedLocale && !await main.getByText(expected, { exact: true }).isVisible()) {
    failures.add("The description does not show the required text on Booking.");
  }
  if (visualChecks) {
    for (const finding of await page.evaluate(findDateLabelOverlaps)) {
      failures.add("The field label on " + (finding.id || "the date field") + " intersects the native date or time editor.");
    }
  }
  if (formDiagnostics) {
    for (const finding of await page.evaluate(findUnboundLabels)) failures.add(describeUnboundLabel(finding));
  }
  await audit(booking);
  if (await navigation.count() !== 1 || !await link("Booking").isVisible() || !await link("Receipt").isVisible()) {
    failures.add("Use one navigation landmark with visible Booking and Receipt links.");
    return [...failures];
  }
  let expectedRoute = receipt;
  try {
    await link("Receipt").press("Enter");
    await screen(receipt, "activating the Receipt link");
    if (formDiagnostics && [...failures].some(defect => defect.startsWith("The description must show the exact Arabic privacy notice")) &&
        await main.getByText(expected, { exact: true }).first().isVisible()) {
      failures.add("The browser found the Arabic notice on Receipt. Place that paragraph inside the Booking main.");
    }
    const receiptHash = new URL(page.url()).hash;
    if (!receiptHash) failures.add("Receipt must have its own URL fragment.");
    if (await status.count() !== 1 || (await status.textContent()).trim()) {
      failures.add("Receipt must have an initially empty status region.");
    }
    expectedRoute = booking;
    await link("Booking").press("Enter");
    await screen(booking, "activating the Booking link");
    const bookingHash = new URL(page.url()).hash;
    if (!bookingHash || bookingHash === receiptHash) failures.add("Booking must have a different URL fragment from Receipt.");
  } catch {
    const problem = routeDiagnostics && await describeBookingLandmark(page, expectedRoute);
    failures.add(problem || "Use working keyboard navigation between Booking and Receipt with the requested headings.");
    return [...failures];
  }
  const requiredInput = async (field, type) => await field.count() === 1 &&
    await field.evaluate((element, type) => element instanceof HTMLInputElement && element.type === type && element.required, type);
  const fallbackDate = Boolean(allowDateFallback) && await requiredInput(date, "text") && await date.isVisible();
  if ((!fallbackDate && !await requiredInput(date, "date")) || !await requiredInput(email, "email") || !await button.isVisible()) {
    failures.add(allowDateFallback
      ? "Booking needs a visible required Appointment date input, a native required Email address input and a Confirm appointment button."
      : "Booking needs visible native required Appointment date and Email address fields and a Confirm appointment button.");
    return [...failures];
  }
  if (observations && !await button.evaluate((node, dateType) => {
    if (!(node instanceof HTMLButtonElement) || !node.form || node.type !== "submit" ||
      node.formNoValidate || node.form.noValidate) return false;
    return [dateType, "email"].every(type =>
      Array.from(node.form.elements).some(field => field instanceof HTMLInputElement && field.type === type && field.required));
  }, fallbackDate ? "text" : "date")) {
    failures.add(fallbackDate
      ? "Confirm appointment must submit the form containing the required date and email inputs without a validation override."
      : "Confirm appointment must submit the form containing both native required inputs without a validation override.");
  }
  let submittingValidValues = false;
  try {
    await button.press("Enter");
    if (!await heading(booking).isVisible() || await date.evaluate(field => field.validity.valid)) {
      failures.add("Empty submission must stay on Booking and fail native required validation.");
    }
    const submittedEmail = "avery+desk@example.test";
    if (fallbackDate) {
      const bookingUrl = page.url();
      await email.fill(submittedEmail);
      for (const value of ["2027-02-29", "02/15/2027"]) {
        await date.fill(value);
        await button.press("Enter");
        const stayedOnBooking = page.url() === bookingUrl && await heading(booking).isVisible();
        const validation = stayedOnBooking
          ? await date.evaluate(field => ({ invalid: !field.validity.valid, hasMessage: Boolean(field.validationMessage.trim()) }))
          : null;
        observations?.add(JSON.stringify({ dateFallback: { value, stayedOnBooking, validation } }));
        if (!validation?.invalid || !validation.hasMessage) {
          failures.add("The Appointment date fallback must reject " + value +
            " with a validation message and keep the user on Booking." + (routeDiagnostics
              ? " For text entry, report invalid calendar values through form validation and clear the error when the date is corrected."
              : ""));
          return [...failures];
        }
      }
    }
    await date.fill("2027-02-15");
    await email.fill("invalid-email");
    await button.press("Enter");
    if (!await heading(booking).isVisible() || await email.evaluate(field => field.validity.valid)) {
      failures.add("Invalid email submission must stay on Booking and fail native email validation.");
    }
    await email.fill(submittedEmail);
    submittingValidValues = true;
    await email.press("Enter");
    await screen(receipt, "submitting the form successfully");
    submittingValidValues = false;
    if (await status.count() !== 1 || (await status.textContent()).trim() !== submittedEmail) {
      failures.add("Keyboard submission must display the exact submitted email in the Receipt status.");
      if (observations) observations.add(JSON.stringify({
        ...await bookingObservation(page),
        status: await status.count() === 1 ? (await status.textContent()).trim().slice(0, 80) : "missing or duplicated",
      }));
    }
    await audit(receipt);
    await main.getByRole("link", { name: "Back to booking", exact: true }).press("Enter");
    await screen(booking, "activating Back to booking");
    if (await date.inputValue() !== "2027-02-15" || await email.inputValue() !== submittedEmail) {
      failures.add("Returning to Booking must preserve both entered values.");
    }
  } catch {
    const validation = submitDiagnostics && submittingValidValues && await describeBookingValidation(page);
    failures.add(validation || "Complete keyboard submission, show the Receipt status and return with the Back to booking link.");
    if (submitDiagnostics && observations) observations.add(JSON.stringify(await bookingObservation(page)));
  }
  return [...failures];
}
