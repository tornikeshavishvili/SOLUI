let attempts = 0;
let latestRequest = 0;

document.addEventListener("solui:action", async (event) => {
  if (event.detail.name !== "availability") return;
  const request = ++latestRequest;
  const attempt = ++attempts;
  await new Promise((resolve) => setTimeout(resolve, 100));
  if (request !== latestRequest) return;
  if (attempt === 1) {
    window.solui.set("message", "تعذر جلب المواعيد. حاول مرة أخرى.");
    window.solui.set("status", "error");
  } else {
    window.solui.set("message", "يتوفر موعد واحد.");
    window.solui.set("status", "success");
  }
});
