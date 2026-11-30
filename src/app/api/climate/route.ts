// GET /api/climate?lat=..&lon=..
// Snaps to the 0.1 degree grid, returns a cached typical year if there is
// one, otherwise fetches ten years of hourly data from Open-Meteo (falling
// back to NASA POWER, then PVGIS), builds the typical year, caches it and
// returns it. One upstream fetch per grid cell, ever, keeps use far inside
// Open-Meteo's free, non-commercial limits.
import { promises as fs } from "node:fs";
import path from "node:path";
import { NextResponse } from "next/server";
import { packClimate, snapCell, type PackedClimate } from "@/core/climate";
import { CITIES } from "@/core/cities";
import { fetchClimate } from "@/core/sources";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const CACHE_DIR = process.env.OFIE_CACHE_DIR ?? path.join(process.cwd(), ".cache", "climate");
const MAX_BUILDS_PER_HOUR = Number(process.env.OFIE_MAX_BUILDS_PER_HOUR ?? 20);
const memory = new Map<string, string>();
const inflight = new Map<string, Promise<string>>();
const builds: number[] = [];

const fetcher = async (url: string) => {
  const r = await fetch(url, { headers: { "User-Agent": "ofie/0.1 (open-source climate house designer, non-commercial)" }, signal: AbortSignal.timeout(90_000) });
  return { ok: r.ok, status: r.status, json: () => r.json() };
};

async function readCache(cell: string) {
  if (memory.has(cell)) return memory.get(cell)!;
  try {
    const s = await fs.readFile(path.join(CACHE_DIR, `${cell}.json`), "utf8");
    memory.set(cell, s);
    return s;
  } catch {
    return null;
  }
}

async function writeCache(cell: string, s: string) {
  memory.set(cell, s);
  try {
    await fs.mkdir(CACHE_DIR, { recursive: true });
    await fs.writeFile(path.join(CACHE_DIR, `${cell}.json`), s);
  } catch {
    // Read-only file systems (some hosts): memory cache only.
  }
}

async function demoFile(cell: string) {
  for (const c of CITIES) {
    if (snapCell(c.lat, c.lon).cell !== cell) continue;
    try {
      return await fs.readFile(path.join(process.cwd(), "public", "climate", `${c.id}.json`), "utf8");
    } catch {
      return null;
    }
  }
  return null;
}

export async function GET(req: Request) {
  const u = new URL(req.url);
  const lat = Number(u.searchParams.get("lat")), lon = Number(u.searchParams.get("lon"));
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
    return NextResponse.json({ error: "Give lat and lon in degrees." }, { status: 400 });
  }
  const { cell } = snapCell(lat, lon);
  const headers = { "Content-Type": "application/json", "Cache-Control": "public, max-age=2592000, immutable", "X-Ofie-Cell": cell };
  const cached = (await readCache(cell)) ?? (await demoFile(cell));
  if (cached) return new Response(cached, { headers });

  let job = inflight.get(cell);
  if (!job) {
    const now = Date.now();
    while (builds.length && now - builds[0] > 3600_000) builds.shift();
    if (builds.length >= MAX_BUILDS_PER_HOUR) {
      return NextResponse.json({ error: "Ofie has fetched a lot of new places this hour. Please try again later, or use one of the demo cities." }, { status: 429 });
    }
    builds.push(now);
    job = (async () => {
      const c = await fetchClimate(lat, lon, fetcher, (s) => console.warn(`[climate ${cell}] ${s}`));
      const packed: PackedClimate = packClimate(c);
      const s = JSON.stringify(packed);
      await writeCache(cell, s);
      return s;
    })();
    inflight.set(cell, job);
    job.finally(() => inflight.delete(cell)).catch(() => {});
  }
  try {
    return new Response(await job, { headers });
  } catch (e) {
    return NextResponse.json({ error: `Climate data is not available for this place right now (${String(e).slice(0, 160)}).` }, { status: 502 });
  }
}
