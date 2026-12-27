"use client";

import { useEffect, useRef } from "react";
import type { LayerGroup, Map as LMap } from "leaflet";
import "leaflet/dist/leaflet.css";

export interface MapShape {
  geometry: { type: string; coordinates: any };
  color?: string;
  radius?: number;
  title?: string;
  onClick?: () => void;
}

/** OpenStreetMap with points and lines. Without internet the shapes still show, on a plain background. */
export default function MapView({ shapes, onPick, className = "h-80", fit = true }: {
  shapes: MapShape[]; onPick?: (lat: number, lon: number) => void; className?: string; fit?: boolean;
}) {
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<LMap | null>(null);
  const layer = useRef<LayerGroup | null>(null);
  const pick = useRef(onPick);
  pick.current = onPick;

  useEffect(() => {
    let gone = false;
    (async () => {
      const L = (await import("leaflet")).default;
      if (gone || !box.current) return;
      if (!map.current) {
        map.current = L.map(box.current, { scrollWheelZoom: !!pick.current, worldCopyJump: true }).setView([5, -30], 2);
        L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
          maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
        }).addTo(map.current);
        map.current.on("click", (e) => { const p = e.latlng.wrap(); pick.current?.(p.lat, p.lng); });
        layer.current = L.layerGroup().addTo(map.current);
      }
      layer.current!.clearLayers();
      const bounds = L.latLngBounds([]);
      for (const s of shapes) {
        const color = s.color ?? "#dd8207";
        const c = s.geometry.coordinates;
        const item = s.geometry.type === "Point"
          ? L.circleMarker([c[1], c[0]], { radius: s.radius ?? 6, color: "#fff", weight: 1.5, fillColor: color, fillOpacity: 0.9 })
          : L.polyline(c.map((p: number[]) => [p[1], p[0]]), { color, weight: 4 });
        if (s.title) {
          const text = document.createElement("span"); // text, never HTML: names come from the field
          text.textContent = s.title;
          item.bindTooltip(text);
        }
        if (s.onClick) item.on("click", s.onClick);
        item.addTo(layer.current!);
        if (s.geometry.type === "Point") bounds.extend([c[1], c[0]]);
        else bounds.extend((item as any).getBounds());
      }
      if (fit && bounds.isValid()) map.current.fitBounds(bounds, { padding: [30, 30], maxZoom: 15, animate: false });
    })();
    return () => { gone = true; };
  }, [shapes, fit]);

  useEffect(() => () => { map.current?.remove(); map.current = null; }, []);

  return <div ref={box} className={`qb-map relative z-0 w-full overflow-hidden rounded-xl border border-gray-200 ${className}`} role="application" aria-label="Map" />;
}
