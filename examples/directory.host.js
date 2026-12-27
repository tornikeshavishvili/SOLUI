window.solui.provide("search", ["query"], async ({ query }, signal) => {
  const params = new URLSearchParams({ q: String(query) });
  const response = await fetch("/api/directory?" + params, { signal, credentials: "same-origin" });
  if (response.status === 422) throw window.solui.serviceError("Enter at least two letters and try again.");
  if (!response.ok) throw new Error("Search rejected");
  return response.json();
});

window.solui.provide("create", ["name", "team"], async (contact, signal) => {
  const response = await fetch("/api/directory", {
    method: "POST", signal, credentials: "same-origin",
    headers: { "content-type": "application/json" }, body: JSON.stringify(contact),
  });
  if (response.status === 409) throw window.solui.serviceError("This teammate is already listed in that team.");
  if (!response.ok) throw new Error("Could not create contact");
  return response.json();
});

window.solui.define("avatar", (root, { key }) => {
  const mark = document.createElement("span");
  mark.setAttribute("aria-hidden", "true");
  mark.className = "badge primary";
  const name = window.solui.row("people", key)?.fields.name ?? "";
  mark.textContent = name.split(/\s+/).map(word => [...word][0]).slice(0, 2).join("").toLocaleUpperCase();
  root.append(mark);
  return () => mark.remove();
});
