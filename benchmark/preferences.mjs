import { AxeBuilder } from "@axe-core/playwright";

export const preferencesCopy = {
  original: "Save your preferred name. You can change it again any time.",
  revision: "Set the name you want us to use. Saving a new name replaces the previous preference.",
};

export async function assessPreferences(page, viewport, expected, url, manualChecks, capture) {
  const failures = new Set();
  const main = page.getByRole("main");
  const title = main.getByRole("heading", { name: "Preferences", level: 1, exact: true });
  const description = main.getByText(expected, { exact: true });
  const nameField = main.getByRole("textbox", { name: "Name", exact: true });
  const save = main.getByRole("button", { name: "Save", exact: true });
  const result = main.getByRole("status");
  const check = async (node, condition, message) => {
    try {
      if (await node.count() !== 1 || !await condition(node)) failures.add(message);
    } catch {
      failures.add(message);
    }
  };
  try {
    await main.first().waitFor({ state: "visible" });
  } catch (error) {
    if (error.name !== "TimeoutError") throw error;
    return ["Expected one visible main landmark for the Preferences screen."];
  }
  if (await main.count() !== 1) return ["Expected one visible main landmark for the Preferences screen."];
  await check(main, node => node.isVisible(), "The main landmark is hidden.");
  await check(title, node => node.isVisible(), "Expected one visible level-one Preferences heading.");
  await check(description, node => node.isVisible(), "The description does not show the required text.");
  await check(nameField, node => node.evaluate(el => el.required), "The Name field must be an accessible and required text box.");
  await check(save, node => node.isVisible(), "Expected one visible Save button.");
  await check(result, node => node.evaluate(el => el.textContent.trim() === ""), "Expected one initially empty status region.");
  const pageOverflow = await page.evaluate(() => {
    const root = document.documentElement;
    return root.scrollWidth > root.clientWidth + 1;
  });
  const descriptionClip = await description.count() === 1 && await description.evaluate(element => {
    const style = getComputedStyle(element);
    if (!["hidden", "clip"].includes(style.overflowX) || element.scrollWidth <= element.clientWidth + 1) return;
    return { content: element.scrollWidth, available: element.clientWidth, whiteSpace: style.whiteSpace, overflow: style.overflowX };
  });
  if (pageOverflow) failures.add("Rendered content clips or overflows at " + viewport.width + "px across the document.");
  if (descriptionClip) {
    failures.add("Rendered content clips or overflows at " + viewport.width + "px. Description needs " +
      descriptionClip.content + "px in a " + descriptionClip.available + "px box. Computed white-space=" +
      descriptionClip.whiteSpace + ", overflow-x=" + descriptionClip.overflow + ".");
  }
  const audit = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  for (const finding of audit.violations) failures.add("Accessibility " + finding.id + ": " + finding.help);
  for (const finding of audit.incomplete) manualChecks?.add(finding.id + " for " +
    finding.nodes.map(node => node.target.join(" ")).join(", "));
  try {
    if (capture) await capture("initial");
    await save.click();
    if ((await result.textContent()).trim()) failures.add("Blank form submission changed the result.");
    if (capture) await capture("required");
    for (const [name, state] of [["Avery", "saved"], ["Jo <b>Rivera</b>", "updated"]]) {
      await nameField.fill(name);
      await nameField.press("Enter");
      if ((await result.textContent()).trim() !== name || await result.locator("b").count()) {
        failures.add("Keyboard save must show the exact latest name as plain text.");
      }
      if (capture) await capture(state);
    }
    if (page.url() !== url) failures.add("Saving changed the location.");
  } catch (error) {
    if (capture) throw error;
    failures.add("Name or Save was unusable during the keyboard test.");
  }
  return [...failures];
}
