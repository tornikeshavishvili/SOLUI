window.solui.provide("availability", ["day"], async ({ day }, signal) => {
  const response = await fetch("/api/availability?" + new URLSearchParams({ day }), { signal });
  if (!response.ok) throw new Error("Availability lookup failed");
  const { slots } = await response.json();
  if (!Array.isArray(slots)) throw new Error("Invalid calendar response");
  if (!slots.length) return "";
  if (slots.length === 1) return "يتوفر موعد واحد.";
  if (slots.length === 2) return "يتوفر موعدان.";
  return "تتوفر " + new Intl.NumberFormat("ar").format(slots.length) + " مواعيد.";
});
