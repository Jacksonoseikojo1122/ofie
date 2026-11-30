// Browser helpers: climate loading with a memory cache, URL state, and
// formatting. Designs are shared by URL; nothing is stored on a server.
import { unpackClimate, type ClimateYear, type PackedClimate } from "@/core/climate";
import { CITIES, DEFAULT_BRIEF } from "@/core/cities";
import type { Brief } from "@/core/house";
import { MOVE_ORDER, type MoveId, type MoveState } from "@/core/strategies";

export type Place = { kind: "city"; id: string; name: string; lat: number; lon: number } | { kind: "point"; name: string; lat: number; lon: number };

const cache = new Map<string, Promise<ClimateYear>>();

export function placeKey(p: Place) {
  return p.kind === "city" ? `city:${p.id}` : `pt:${p.lat.toFixed(1)},${p.lon.toFixed(1)}`;
}

export function loadClimate(p: Place): Promise<ClimateYear> {
  const key = placeKey(p);
  let hit = cache.get(key);
  if (!hit) {
    const url = p.kind === "city" ? `/climate/${p.id}.json` : `/api/climate?lat=${p.lat.toFixed(3)}&lon=${p.lon.toFixed(3)}`;
    hit = fetch(url).then(async (r) => {
      if (!r.ok) {
        const msg = await r.json().catch(() => ({ error: `HTTP ${r.status}` }));
        throw new Error((msg as { error?: string }).error ?? `HTTP ${r.status}`);
      }
      const c = unpackClimate((await r.json()) as PackedClimate);
      if (p.kind === "city") c.name = p.name;
      return c;
    });
    hit.catch(() => cache.delete(key));
    cache.set(key, hit);
  }
  return hit;
}

export function cityPlace(id: string): Place {
  const c = CITIES.find((x) => x.id === id) ?? CITIES[0];
  return { kind: "city", id: c.id, name: `${c.name}, ${c.country}`, lat: c.lat, lon: c.lon };
}

export type UrlState = { place: Place; brief: Brief; overrides: Partial<MoveState>; alt: number };

export function readUrl(search: string): UrlState {
  const q = new URLSearchParams(search);
  let place: Place;
  const lat = Number(q.get("lat")), lon = Number(q.get("lon"));
  if (q.get("lat") && Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180) {
    place = { kind: "point", lat, lon, name: q.get("name")?.slice(0, 80) || `${fmtLat(lat)}, ${fmtLon(lon)}` };
  } else place = cityPlace(q.get("city") ?? "accra");
  const city = place.kind === "city" ? CITIES.find((c) => c.id === place.id) : null;
  const beds = Number(q.get("beds"));
  const brief: Brief = {
    ...DEFAULT_BRIEF,
    beds: beds === 1 || beds === 2 || beds === 3 ? beds : 3,
    floods: (["yes", "no", "unsure"] as const).find((f) => f === q.get("floods")) ?? city?.floods ?? "unsure",
    terrain: (["open", "suburban", "urban"] as const).find((f) => f === q.get("terrain")) ?? "suburban",
    style: q.get("style") === "simple" ? "simple" : q.get("style") === "contemporary" ? "contemporary" : "futuristic",
  };
  brief.people = brief.beds === 3 ? 5 : brief.beds === 2 ? 4 : 2;
  const overrides: Partial<MoveState> = {};
  for (const id of (q.get("on") ?? "").split(",")) if (MOVE_ORDER.includes(id as MoveId)) overrides[id as MoveId] = true;
  for (const id of (q.get("off") ?? "").split(",")) if (MOVE_ORDER.includes(id as MoveId)) overrides[id as MoveId] = false;
  const alt = Math.max(0, Math.min(2, Number(q.get("alt")) || 0));
  return { place, brief, overrides, alt };
}

export function writeUrl(s: UrlState) {
  const q = new URLSearchParams();
  if (s.place.kind === "city") q.set("city", s.place.id);
  else {
    q.set("lat", s.place.lat.toFixed(3));
    q.set("lon", s.place.lon.toFixed(3));
    q.set("name", s.place.name);
  }
  if (s.brief.beds !== 3) q.set("beds", String(s.brief.beds));
  const city = s.place.kind === "city" ? CITIES.find((c) => c.id === (s.place as { id: string }).id) : null;
  if (s.brief.floods !== (city?.floods ?? "unsure")) q.set("floods", s.brief.floods);
  if (s.brief.terrain !== "suburban") q.set("terrain", s.brief.terrain);
  if (s.brief.style && s.brief.style !== "futuristic") q.set("style", s.brief.style);
  if (s.alt) q.set("alt", String(s.alt));
  const on = MOVE_ORDER.filter((id) => s.overrides[id] === true);
  const off = MOVE_ORDER.filter((id) => s.overrides[id] === false);
  if (on.length) q.set("on", on.join(","));
  if (off.length) q.set("off", off.join(","));
  const str = q.toString();
  return str ? `?${str}` : "";
}

export const fmtLat = (x: number) => `${Math.abs(x).toFixed(2)}° ${x >= 0 ? "N" : "S"}`;
export const fmtLon = (x: number) => `${Math.abs(x).toFixed(2)}° ${x >= 0 ? "E" : "W"}`;
export const pct5 = (x: number) => (x >= 0.975 ? "over 95 %" : x <= 0.025 && x > 0 ? "under 5 %" : `${Math.round((x * 100) / 5) * 5} %`);
export const r1 = (x: number) => (Math.round(x * 10) / 10).toFixed(1);
export const r0 = (x: number) => Math.round(x).toLocaleString("en-GB");
/** Round to a "nice" number for energy estimates. */
export const nice = (x: number) => {
  if (x < 100) return Math.round(x / 10) * 10;
  if (x < 1000) return Math.round(x / 50) * 50;
  return Math.round(x / 100) * 100;
};

export function download(name: string, data: string, type: string) {
  const blob = new Blob([data], { type });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    URL.revokeObjectURL(a.href);
    a.remove();
  }, 500);
}
