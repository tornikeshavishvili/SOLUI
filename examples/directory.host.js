window.solui.provide("search", ["query"], async ({ query }, signal) => {
  const params = new URLSearchParams({ q: String(query) });
  const response = await fetch("/api/directory?" + params, { signal, credentials: "same-origin" });
  if (!response.ok) throw new Error("Search rejected");
  return response.json();
});

window.solui.define("avatar", (root, { key }) => {
  const mark = document.createElement("span");
  mark.setAttribute("aria-hidden", "true");
  mark.className = "badge primary";
  mark.textContent = key.replaceAll("-", " ").split(" ").map(word => word[0]).slice(0, 2).join("").toUpperCase();
  root.append(mark);
  return () => mark.remove();
});
