export async function bookingObservation(page) {
  return page.evaluate(() => {
    const visible = node => node.getClientRects().length > 0 && getComputedStyle(node).visibility === "visible";
    const id = node => node.id || node.dataset.solui || undefined;
    const elements = selector => Array.from(document.querySelectorAll(selector)).slice(0, 8).filter(visible);
    return {
      fragment: location.hash,
      landmarks: elements("main,[role=main],[role=application]").map(node => ({
        id: id(node), tag: node.localName, role: node.getAttribute("role") || undefined,
      })),
      headings: elements("h1,[role=heading]").map(node => node.textContent.trim().slice(0, 80)),
      links: elements("nav a,[role=navigation] a").map(node => ({
        text: node.textContent.trim().slice(0, 40), fragment: node.hash,
      })),
      forms: elements("form").map(node => ({ id: id(node), nativeValidation: !node.noValidate })),
    };
  });
}
