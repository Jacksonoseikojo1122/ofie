"use client";
// 3D view. three.js and the scene code load only when this mounts, so the
// first page load stays small.
import { useEffect, useRef, useState } from "react";
import type { HouseModel } from "@/core/house";
import type { Viewer, ViewerPlace } from "@/viewer/index";

export function hasWebGL() {
  try {
    const c = document.createElement("canvas");
    return !!(c.getContext("webgl2") || c.getContext("webgl"));
  } catch {
    return false;
  }
}

type Props = {
  house: HouseModel;
  place: ViewerPlace;
  month: number;
  hour: number;
  cutaway: boolean;
  onSun?: (s: { altitude: number; azimuth: number }) => void;
  label: string;
};

export default function Viewer3D({ house, place, month, hour, cutaway, onSun, label }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const viewer = useRef<Viewer | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "failed">("loading");

  useEffect(() => {
    let dead = false;
    import("@/viewer/index")
      .then(async ({ createViewer }) => {
        if (dead || !host.current) return;
        const v = await createViewer(host.current);
        if (dead) {
          v.dispose();
          return;
        }
        viewer.current = v;
        setState("ready");
      })
      .catch((e) => {
        console.error(e);
        setState("failed");
      });
    return () => {
      dead = true;
      viewer.current?.dispose();
      viewer.current = null;
    };
  }, []);

  useEffect(() => {
    if (state !== "ready" || !viewer.current) return;
    viewer.current.setHouse(house, place);
    onSun?.(viewer.current.setTime(month, hour));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state, house, place.lat, place.lon, place.cls]);

  useEffect(() => {
    if (state !== "ready" || !viewer.current) return;
    onSun?.(viewer.current.setTime(month, hour));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state, month, hour]);

  useEffect(() => {
    if (state === "ready") viewer.current?.setCutaway(cutaway);
  }, [state, cutaway]);

  return (
    <div className="viewer" ref={host} role="img" aria-label={label}>
      {state === "loading" && <div className="loading">Loading the 3D view…</div>}
      {state === "failed" && <div className="loading">The 3D view could not start on this device. The plan view still works.</div>}
    </div>
  );
}
