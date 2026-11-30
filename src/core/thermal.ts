// Hourly thermal model: ISO 13790:2008 annex C simple hourly method (the
// 5R1C network), one zone for the whole house, plus a roof node.
//
//   theta_e ----Htr_em---- theta_m (Cm) ----Htr_ms---- theta_s ----Htr_is---- theta_air
//                                                       |                     |
//                       window, ceiling and ground paths (Htr_w')      Hve to theta_sup
//
// The roof node is our addition (data-and-methods.md, 2.5). In a tropical
// single-storey house the roof is the largest heat gain, and a lumped
// U-value misses how hot the ceiling gets. The node is the roof space (or
// a concrete roof slab): it is driven by the sol-air temperature on the
// outer skin, vented to outside air, and coupled through the ceiling to the
// internal surface node theta_s, because a hot ceiling mostly heats people
// by radiation. It is solved implicitly each hour using the previous hour's
// theta_s, which is stable for any capacitance.
//
// Several conductances to theta_s (windows to outside air, ceiling to the
// roof node, ground floor to the ground) are folded into one path Htr_w'
// with a weighted driving temperature. This is exact for a linear network.
//
// Everything here is an ESTIMATE. See docs/validation.md for what has and
// has not been checked.

import { HOURS, type ClimateYear, localHourOf, dayOfHour, mean } from "./climate.ts";
import { type HouseModel, isOutdoor, floorArea, eaveAt, UNROOFED } from "./house.ts";
import { type Pt, dist, outward, azimuthOf } from "./geom.ts";
import { shellOf } from "./shell.ts";
import { sunTable, facadeIrradiance, overhangShade } from "./irradiance.ts";
import { buildingWindFlow, siteWind, stackFlow, combine, indoorAirSpeed, effectiveArea, singleOpeningStack } from "./ventilation.ts";
import { dailyMeans, runningMean } from "./comfort.ts";

const RHO_C = 1200; // J/(m3 K), ISO 13790 rho_a c_a
const H_IS = 3.45; // W/(m2 K), ISO 13790 eq. 9
const H_MS = 9.1; // W/(m2 K), ISO 13790 eq. 64
const R_SE = 0.04; // m2K/W, external surface resistance
const SKY_DT = 11; // K, ISO 13790 11.4.6 average sky temperature depression
const H_R = 4.14; // W/(m2 K), external radiative coefficient (ISO 13790 11.4.6, eps 0.9)

export type WindowGroup = {
  az: number;
  area: number;
  U: number;
  /** Total solar energy transmittance with frame: g_gl * (1 - F_F). */
  gEff: number;
  /** Overhang depth and gap above the window head, and window height. */
  P: number;
  e: number;
  H: number;
  /** Extra beam shading from trees or screens (0 = none, 1 = full). */
  screen: number;
  openable: number;
  high: boolean;
};

export type WallGroup = { az: number; area: number; U: number; alpha: number; screen: number };

export type SimModel = {
  Af: number;
  volume: number;
  walls: WallGroup[];
  windows: WindowGroup[];
  floor: { area: number; U: number; ground: boolean };
  roof: {
    ceilArea: number;
    planArea: number;
    alpha: number;
    emissivity: number;
    uDeck: number;
    uCeil: number;
    voidAch: number;
    voidVolume: number;
    /** J/K */
    C: number;
    slab: boolean;
  };
  /** Internal heat capacity Cm (J/K) and effective mass area Am (m2). */
  Cm: number;
  Am: number;
  infiltrationAch: number;
  control: HouseModel["ventControl"];
  cross: number;
  stackHeight: number;
  fans: boolean;
  terrain: "open" | "suburban" | "urban";
  eavesHeight: number;
  people: number;
  /** Long-wave loss from walls to the sky (ISO 13790 11.3.5). On unless a test turns it off. */
  skyLoss?: boolean;
};

/** Turn a HouseModel into the numbers the network needs. Curved walls are
 *  split into their straight edges, each with its own compass direction;
 *  edges and windows are then grouped in 5 degree bins to keep the hourly
 *  loop fast. */
export function simModel(h: HouseModel): SimModel {
  const Af = floorArea(h.rooms);
  const levels = h.levels;
  const volume = Af * h.ceilingHeight;
  const roomById = new Map(h.rooms.map((r) => [r.id, r]));
  const topLevel = levels - 1;
  const wallBins = new Map<string, WallGroup>();
  const winBins = new Map<string, WindowGroup>();
  const screenOf = new Map(h.screens.map((x) => [x.wall, 1 - x.openness]));
  const shell = shellOf(h);
  for (const w of h.walls) {
    const facing = w.facesRoom ? roomById.get(w.facesRoom) : null;
    const ops = h.openings.filter((o) => o.wall === w.id && o.kind !== "door");
    let sa = 0;
    for (let i = 1; i < w.pts.length; i++) {
      const pa = w.pts[i - 1], pb = w.pts[i];
      const l = dist(pa, pb);
      const sb = sa + l;
      if (l < 1e-3) continue;
      const az = azimuthOf(outward(pa, pb));
      // Depth of shade in front of this edge.
      let P = 0;
      let e = h.ceilingHeight - 2.1;
      if (facing && !UNROOFED.has(facing.kind)) {
        P = Math.min(4, Math.max(1, facing.area / Math.max(1, w.length))) + 0.4;
      } else if (facing && facing.kind === "court") {
        P = 0.6;
        e = 0.3;
      } else if (w.level === topLevel) {
        P = eaveAt(h.roof, az);
        const mid: Pt = [(pa[0] + pb[0]) / 2, (pa[1] + pb[1]) / 2];
        e = Math.max(0.1, shell.heightAt(mid) - shell.H0) + h.ceilingHeight - 2.1;
      }
      const westish = az > 200 && az < 340;
      const tree = h.westShade.trees && westish ? 0.6 : 0;
      const scr = !facing ? screenOf.get(w.id) ?? 0 : 0;
      const screen = 1 - (1 - tree) * (1 - scr);
      let opArea = l * h.ceilingHeight;
      for (const o of ops) {
        const o0 = o.at - o.width / 2, o1 = o.at + o.width / 2;
        const ov = Math.max(0, Math.min(sb, o1) - Math.max(sa, o0));
        if (ov <= 0) continue;
        const a = ov * (o.head - o.sill);
        opArea -= a;
        const glazed = o.kind !== "vent";
        // ISO 13790 11.3.3: g_gl = F_w g_n, F_w = 0.9 for non-scattering glazing (angle of incidence).
        const g = glazed ? 0.9 * (o.kind === "glazedDoor" ? 0.6 : h.glazing.g) * (1 - h.glazing.frame) : 0;
        const ownHood = o.hood > 0;
        const Pw = ownHood ? o.hood : P;
        const ew = ownHood ? 0.15 : Math.max(0, e - (2.1 - o.head));
        const k = `${Math.round(az / 5)}|${Pw.toFixed(1)}|${ew.toFixed(1)}|${(o.head - o.sill).toFixed(1)}|${screen.toFixed(2)}|${glazed}|${o.kind === "vent"}`;
        const g0 = winBins.get(k);
        if (g0) {
          g0.area += a;
          g0.openable += o.openable * a;
        } else winBins.set(k, { az: Math.round(az / 5) * 5, area: a, U: glazed ? h.glazing.U : 3.0, gEff: g, P: Pw, e: ew, H: o.head - o.sill, screen, openable: o.openable * a, high: o.kind === "vent" });
      }
      const kw = `${Math.round(az / 5)}|${screen.toFixed(2)}`;
      const w0 = wallBins.get(kw);
      if (w0) w0.area += Math.max(0, opArea);
      else wallBins.set(kw, { az: Math.round(az / 5) * 5, area: Math.max(0, opArea), U: h.wall.U, alpha: h.wall.alpha, screen });
      sa = sb;
    }
  }
  const walls = [...wallBins.values()];
  const windows = [...winBins.values()];
  const footprint = h.rooms.filter((r) => !isOutdoor(r) && r.level === 0).reduce((s, r) => s + r.area, 0);
  const planArea = shell.planArea;
  const ceilArea = h.rooms.filter((r) => !isOutdoor(r) && r.level === topLevel).reduce((s, r) => s + r.area, 0);
  const slab = h.roof.type === "slab";
  const voidVolume = slab ? 0 : ceilArea * Math.max(0.3, shell.rise / 2);
  const wallArea = walls.reduce((s, w) => s + w.area, 0);
  const partArea = h.interior.reduce((s, w) => s + w.length, 0) * h.ceilingHeight;
  const items: [number, number][] = [
    [wallArea, h.wall.kappa],
    [partArea * 2, h.partition.kappa],
    [footprint, h.floor.kappa],
    [ceilArea, slab ? 0 : 10],
  ];
  if (levels === 2) items.push([footprint * 2, 20]);
  const Cm = items.reduce((s, [a, k]) => s + a * k * 1000, 0);
  const sumK2 = items.reduce((s, [a, k]) => s + a * k * k * 1e6, 0);
  const Am = sumK2 > 0 ? (Cm * Cm) / sumK2 : 2.5 * Af;
  return {
    Af,
    volume,
    walls,
    windows,
    floor: { area: footprint, U: h.floor.U, ground: h.floor.ground },
    roof: {
      ceilArea,
      planArea,
      alpha: h.roof.alpha,
      emissivity: h.roof.emissivity,
      uDeck: h.roof.uDeck,
      uCeil: h.roof.uCeiling,
      voidAch: h.roof.voidAch,
      voidVolume,
      C: ceilArea * h.roof.kappa * 1000,
      slab,
    },
    Cm,
    Am,
    infiltrationAch: h.infiltrationAch,
    control: h.ventControl,
    cross: h.crossVent,
    stackHeight: h.nightVents ? 1.5 : 0.8,
    fans: h.fans > 0,
    terrain: h.brief.terrain,
    eavesHeight: h.floor.height + h.ceilingHeight * h.levels,
    people: h.brief.people,
  };
}

/** Internal gains (W) by local hour: people (70 W sensible each, ISO 7730
 *  sedentary at home), with fewer people at home in the day, plus cooking,
 *  lighting and appliances. Averages about 4 W/m2 for a family of five in
 *  90 m2, in line with ISO 13790 table G.8 for dwellings. */
export function internalGains(hour: number, people: number, Af: number) {
  const home = hour < 7 || hour >= 17 ? people : hour < 8 ? people * 0.8 : people * 0.4;
  const cooking = hour === 6 || hour === 12 || hour === 18 || hour === 19 ? 700 : 0;
  const lights = hour >= 18 && hour <= 22 ? 2 * Af : 0;
  return home * 70 + cooking + lights + 1.2 * Af;
}

export type SimOptions = {
  /** Heat to this air temperature when colder (deg C), or null for free-running. */
  heatSet: number | null;
  /** Cool to this air temperature when warmer, or null. Closes windows. */
  coolSet: number | null;
  /** Override internal gains: 24 values (W) by local hour. For tests and validation cases. */
  gainProfile?: number[];
};

export type SimResult = {
  tAir: Float32Array;
  tOp: Float32Array;
  tRoof: Float32Array;
  ach: Float32Array;
  airSpeed: Float32Array;
  open: Uint8Array;
  heating: Float32Array; // W
  cooling: Float32Array; // W
  heatingKWh: number;
  coolingKWh: number;
};

/** Run the hourly model for one typical year (after a 30-day warm-up). */
export function simulate(c: ClimateYear, m: SimModel, opt: SimOptions = { heatSet: null, coolSet: null }): SimResult {
  const sun = sunTable(c);
  const h = c.hourly;
  const At = 4.5 * m.Af;
  const Htr_is = H_IS * At;
  const Htr_ms = H_MS * m.Am;
  let Hop = m.walls.reduce((s, w) => s + w.U * w.area, 0);
  if (!m.floor.ground) Hop += m.floor.U * m.floor.area;
  const Htr_em = Hop > 0 ? 1 / (1 / Hop - 1 / Htr_ms) : 0.01;
  const Hwin = m.windows.reduce((s, w) => s + w.U * (w.high ? 0 : w.area), 0);
  const Hceil = m.roof.uCeil * m.roof.ceilArea;
  const Hground = m.floor.ground ? m.floor.U * m.floor.area : 0;
  const Hw = Hwin + Hceil + Hground;
  const Cm = m.Cm;
  const ann = mean(h.T);
  const daily = dailyMeans(h.T);
  const tpma = runningMean(daily);

  // Fixed openable areas by facade for the ventilation model.
  const lowGroups = m.windows.filter((w) => !w.high && w.openable > 0).map((w) => ({ az: w.az, area: w.openable }));
  const highArea = m.windows.filter((w) => w.high).reduce((s, w) => s + w.openable, 0);
  const lowArea = lowGroups.reduce((s, g) => s + g.area, 0);
  const uFactor = siteWind(1, m.eavesHeight, m.terrain);
  const roofTilt = 0;
  const winIrr = m.windows.map((w) => facadeIrradiance(c, w.az));
  const wallIrr = m.walls.map((w) => facadeIrradiance(c, w.az));

  const out: SimResult = {
    tAir: new Float32Array(HOURS),
    tOp: new Float32Array(HOURS),
    tRoof: new Float32Array(HOURS),
    ach: new Float32Array(HOURS),
    airSpeed: new Float32Array(HOURS),
    open: new Uint8Array(HOURS),
    heating: new Float32Array(HOURS),
    cooling: new Float32Array(HOURS),
    heatingKWh: 0,
    coolingKWh: 0,
  };

  let tm = ann;
  let tAirPrev = ann;
  let tsPrev = ann;
  let tRoof = ann;
  const warm = 30 * 24;
  for (let k = -warm; k < HOURS; k++) {
    const i = (k + HOURS) % HOURS;
    const Te = h.T[i];
    const hour = localHourOf(i, c.utcOffset);
    const day = dayOfHour(i);
    const neutral = 0.31 * Math.min(33.5, Math.max(10, tpma[day])) + 17.8;

    // Solar gains through windows and on opaque walls.
    let phiSol = 0;
    const alt = sun.alt[i], saz = sun.az[i];
    for (let wi = 0; wi < m.windows.length; wi++) {
      const w = m.windows[wi];
      if (w.gEff <= 0) continue;
      const beam = winIrr[wi].beam[i], diffuse = winIrr[wi].diffuse[i];
      const sh = overhangShade(alt, saz, w.az, w.P, w.e, w.H);
      const beamIn = beam * (1 - sh) * (1 - w.screen);
      const diffIn = diffuse * (1 - (0.5 * w.P) / (w.P + w.e + w.H + 1e-6));
      phiSol += w.gEff * w.area * (beamIn + diffIn);
    }
    for (let wi = 0; wi < m.walls.length; wi++) {
      const w = m.walls[wi];
      const beam = wallIrr[wi].beam[i], diffuse = wallIrr[wi].diffuse[i];
      const I = beam * (1 - w.screen) + diffuse;
      phiSol += w.alpha * R_SE * w.U * w.area * I - (m.skyLoss === false ? 0 : R_SE * w.U * w.area * H_R * SKY_DT * 0.5);
    }

    // Roof node: sol-air on the outer skin, vented roof space, ceiling.
    const ghi = h.ghi[i];
    const ws = h.ws[i];
    const ho = 9 + 3.8 * Math.min(ws * 0.6, 8); // outer film: radiation (~5 W/m2K) plus McAdams-type wind convection
    const cloud = h.cloud[i] / 100;
    const skyLoss = m.roof.emissivity * 63 * (1 - 0.8 * cloud); // ASHRAE: eps dR ~ 63 W/m2 for a clear sky, horizontal
    const roofI = ghi; // horizontal; pitched roofs are close enough at these pitches
    void roofTilt;
    const Tsa = Te + (m.roof.alpha * roofI - skyLoss) / ho;
    const Hout = m.roof.planArea / (1 / ho + 1 / Math.max(0.1, m.roof.uDeck));
    const Hvoid = (RHO_C * m.roof.voidAch * m.roof.voidVolume) / 3600;
    const CdtR = m.roof.C / 3600;
    tRoof = (CdtR * tRoof + Hout * Tsa + Hvoid * Te + Hceil * tsPrev) / (CdtR + Hout + Hvoid + Hceil);

    // Ground: annual mean outdoor air, a common simplification for slabs.
    const Tg = ann;

    // Ventilation control.
    const inside = tAirPrev;
    let open = false;
    switch (m.control) {
      case "always-when-warm":
        open = inside > neutral - 2 && (Te < inside + 1 || inside > neutral + 1);
        break;
      case "when-warm":
        open = inside > neutral + 0.5 && Te < inside;
        break;
      case "night-flush":
        open = inside > neutral - 2 && Te < inside - 0.5;
        break;
      case "daytime-habit":
        open = hour >= 6 && hour < 21 && Te > 16;
        break;
      case "cold-climate":
        open = Te > 12 && inside > 24 && Te < inside;
        break;
      case "closed":
        open = false;
        break;
    }
    if (opt.coolSet != null) open = false;
    const u = h.ws[i] * uFactor;
    let q = (m.infiltrationAch * m.volume) / 3600;
    let v = 0.1;
    if (open) {
      const qw = buildingWindFlow(lowGroups, u, h.wd[i], m.cross);
      const dT = Math.max(0, inside - Te);
      const qs = highArea > 0 ? stackFlow(effectiveArea(lowArea, highArea), m.stackHeight, dT, (inside + Te) / 2) : singleOpeningStack(lowArea, 1.2, dT, (inside + Te) / 2);
      q += combine(qw, qs);
      q = Math.min(q, (40 * m.volume) / 3600);
      v = Math.max(v, indoorAirSpeed(u, m.cross));
    }
    const occupiedWarm = inside > 25 && (hour < 8 || hour >= 16 || m.people > 0);
    if (m.fans && occupiedWarm) v = Math.max(v, 0.9);
    const Hve = RHO_C * q;

    const phiInt = opt.gainProfile ? opt.gainProfile[Math.floor(hour)] : internalGains(Math.floor(hour), m.people, m.Af);
    const phiIa = 0.5 * phiInt;
    const phiM = (m.Am / At) * (0.5 * phiInt + phiSol);
    const phiSt = (1 - m.Am / At - Hwin / (H_MS * At)) * (0.5 * phiInt + phiSol);
    const Tw = Hw > 0 ? (Hwin * Te + Hceil * tRoof + Hground * Tg) / Hw : Te;
    const Tsup = Te;

    const H1 = 1 / (1 / Hve + 1 / Htr_is);
    const H2 = H1 + Hw;
    const H3 = 1 / (1 / H2 + 1 / Htr_ms);

    const step = (phiHC: number) => {
      const phiMtot = phiM + Htr_em * Te + (H3 * (phiSt + Hw * Tw + H1 * ((phiIa + phiHC) / Hve + Tsup))) / H2;
      const tmT = (tm * (Cm / 3600 - 0.5 * (H3 + Htr_em)) + phiMtot) / (Cm / 3600 + 0.5 * (H3 + Htr_em));
      const tmAvg = (tmT + tm) / 2;
      const ts = (Htr_ms * tmAvg + phiSt + Hw * Tw + H1 * (Tsup + (phiIa + phiHC) / Hve)) / (Htr_ms + Hw + H1);
      const ta = (Htr_is * ts + Hve * Tsup + phiIa + phiHC) / (Htr_is + Hve);
      return { tmT, ts, ta };
    };

    // Ideal loads, ISO 13790 C.4.2: from the free-floating temperature and
    // the response to 10 W/m2, find the power that reaches the set point.
    let r = step(0);
    let phi = 0;
    const need = (set: number) => {
      const r10 = step(10 * m.Af);
      const phi10 = 10 * m.Af;
      return (phi10 * (set - r.ta)) / (r10.ta - r.ta);
    };
    if (opt.heatSet != null && r.ta < opt.heatSet) {
      phi = need(opt.heatSet);
      r = step(phi);
    } else if (opt.coolSet != null && r.ta > opt.coolSet) {
      phi = need(opt.coolSet);
      r = step(phi);
    }
    tm = r.tmT;
    tAirPrev = r.ta;
    tsPrev = r.ts;
    if (k >= 0) {
      out.tAir[i] = r.ta;
      out.tOp[i] = 0.3 * r.ta + 0.7 * r.ts; // ISO 13790 eq. C.11
      out.tRoof[i] = tRoof;
      out.ach[i] = (q * 3600) / m.volume;
      out.airSpeed[i] = v;
      out.open[i] = open ? 1 : 0;
      if (phi > 0) {
        out.heating[i] = phi;
        out.heatingKWh += phi / 1000;
      } else if (phi < 0) {
        out.cooling[i] = -phi;
        out.coolingKWh += -phi / 1000;
      }
    }
  }
  return out;
}

