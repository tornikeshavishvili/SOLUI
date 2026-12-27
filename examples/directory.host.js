window.solui.provide("search", ["query"], async ({ query }, signal) => {
  const params = new URLSearchParams({ q: String(query) });
  const response = await fetch("/api/directory?" + params, { signal, credentials: "same-origin" });
  if (response.status === 422) throw window.solui.serviceError("Enter at least two letters and try again.");
  if (!response.ok) throw new Error("Search rejected");
  return response.json();
});

let pendingCreate;
window.solui.provide("create", ["name", "team"], async (contact, signal) => {
  const body = JSON.stringify(contact);
  if (pendingCreate?.body !== body) pendingCreate = { body, key: JSON.stringify(crypto.randomUUID()) };
  const attempt = pendingCreate;
  const finish = () => { if (pendingCreate === attempt) pendingCreate = undefined; };
  const response = await fetch("/api/directory", {
    method: "POST", signal, credentials: "same-origin",
    headers: { "content-type": "application/json", "idempotency-key": attempt.key }, body,
  });
  if (response.status === 409) {
    const failure = await response.json();
    finish();
    if (failure.code !== "idempotency_conflict") throw window.solui.serviceError("This teammate is already listed in that team.");
  }
  if (response.status >= 400 && response.status < 500 && response.status !== 408 && response.status !== 429) finish();
  if (!response.ok) throw new Error("Could not create contact");
  const saved = await response.json();
  signal.throwIfAborted();
  finish();
  return saved;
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
