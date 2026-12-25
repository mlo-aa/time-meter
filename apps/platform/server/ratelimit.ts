// Ventana fija en memoria: alcanza para un solo proceso, como el medidor.
export function rateLimit(now = Date.now) {
  const hits = new Map<string, { count: number; reset: number }>();
  return (key: string, max: number, windowMs = 60_000): boolean => {
    const time = now();
    if (hits.size > 10_000) for (const [k, v] of hits) if (v.reset <= time) hits.delete(k);
    let entry = hits.get(key);
    if (!entry || entry.reset <= time) hits.set(key, (entry = { count: 0, reset: time + windowMs }));
    return ++entry.count <= max;
  };
}
