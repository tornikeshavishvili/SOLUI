export type FlexTrack = {
  basis: number;
  margin: number;
  min: number;
  max: number;
  grow: number;
};

export function flexWidths(tracks: readonly FlexTrack[], available: number, gap: number) {
  const space = available - gap * Math.max(0, tracks.length - 1) -
    tracks.reduce((sum, track) => sum + track.margin * 2, 0);
  const sizes = tracks.map(({ basis, min, max }) => Math.max(min, Math.min(basis, max)));
  const growing = sizes.reduce((sum, size) => sum + size, 0) < space;
  const active = tracks.map((track, index) =>
    growing ? track.grow > 0 && track.basis <= sizes[index]! : track.basis > 0 && track.basis >= sizes[index]!);
  const balance = () => space - tracks.reduce((sum, track, i) => sum + (active[i] ? track.basis : sizes[i]!), 0);
  const initialFree = balance();
  while (active.some(Boolean)) {
    const factors = tracks.map((track, i) => !active[i] ? 0 : growing ? track.grow : track.basis);
    const total = factors.reduce((sum, factor) => sum + factor, 0);
    if (!total) break;
    const free = balance();
    const distribute = growing && total < 1 ? Math.min(free, initialFree * total) : free;
    const violations = tracks.map((track, i) => {
      if (!active[i]) return 0;
      const raw = track.basis + distribute * factors[i]! / total;
      sizes[i] = Math.max(track.min, Math.min(raw, track.max));
      return sizes[i]! - raw;
    });
    const sum = violations.reduce((a, b) => a + b, 0);
    if (Math.abs(sum) < 1e-7) break;
    for (const [i, violation] of violations.entries()) {
      if (violation * sum > 0) active[i] = false;
    }
  }
  return sizes;
}
