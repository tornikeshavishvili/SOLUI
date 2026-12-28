window.solui.provide("search", ["query"], async ({ query }, signal) => {
  const response = await fetch("/api/solui/search", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ query }),
    signal,
  });
  if (!response.ok) throw new Error("Catalog search failed");
  const items = await response.json();
  if (!Array.isArray(items)) throw new Error("Expected a list of products");
  return items.map(({ id, name }) => ({ key: String(id), fields: { name } }));
});
