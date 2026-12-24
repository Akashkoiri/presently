"use client";

import "leaflet/dist/leaflet.css";
import { useEffect, useRef, useState } from "react";
import { useTheme } from "next-themes";
import { Crosshair } from "lucide-react";
import type { Map as LeafletMap, LayerGroup, TileLayer } from "leaflet";
import type { GeofenceOffice, GeoPoint, GeoValidationResult } from "@/lib/types";
import { formatDistance } from "@/lib/geo";

interface GeofenceMapProps {
  office: GeofenceOffice | null;
  point: GeoPoint | null;
  validation: GeoValidationResult | null;
  source: "gps" | "simulated" | null;
}

const CARTO_API_KEY = process.env.NEXT_PUBLIC_CARTO_API_KEY?.trim() || "";

function getTileConfig(isDark: boolean) {
  if (CARTO_API_KEY) {
    const style = isDark ? "dark_all" : "voyager";
    return {
      provider: "carto" as const,
      url: `https://basemaps.cartocdn.com/rastertiles/${style}/{z}/{x}/{y}{r}.png?key=${encodeURIComponent(CARTO_API_KEY)}`,
      attribution:
        '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> &copy; <a href="https://carto.com/attributions">CARTO</a>',
      options: { maxZoom: 20 },
    };
  }
  return {
    provider: "osm" as const,
    url: "https://tile.openstreetmap.org/{z}/{x}/{y}.png",
    attribution:
      '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    options: { maxZoom: 19 },
  };
}

function getStatusColors(status: GeoValidationResult["status"] | undefined) {
  if (status === "verified") {
    return { stroke: "#047857", fill: "#059669" };
  }
  if (status === "rejected") {
    return { stroke: "#b91c1c", fill: "#dc2626" };
  }
  if (status === "low_accuracy") {
    return { stroke: "#b45309", fill: "#d97706" };
  }
  return { stroke: "#047857", fill: "#059669" };
}

export function GeofenceMap({
  office,
  point,
  validation,
  source,
}: GeofenceMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<LeafletMap | null>(null);
  const tileLayerRef = useRef<TileLayer | null>(null);
  const overlayGroupRef = useRef<LayerGroup | null>(null);
  const leafletRef = useRef<typeof import("leaflet") | null>(null);
  const [ready, setReady] = useState(false);

  const { resolvedTheme } = useTheme();
  const isDark = resolvedTheme === "dark";

  // Initialize Leaflet map on the client
  useEffect(() => {
    const el = containerRef.current;
    if (!el || mapRef.current) return;

    let cancelled = false;

    import("leaflet").then((L) => {
      if (cancelled || !containerRef.current || mapRef.current) return;

      leafletRef.current = L;
      const initialLat = office?.lat ?? 12.9716;
      const initialLng = office?.lng ?? 77.5946;

      const map = L.map(containerRef.current, {
        center: [initialLat, initialLng],
        zoom: 16,
        zoomControl: true,
        attributionControl: true,
      });

      const tileConfig = getTileConfig(isDark);
      const tileLayer = L.tileLayer(tileConfig.url, {
        attribution: tileConfig.attribution,
        ...tileConfig.options,
      }).addTo(map);

      const overlayGroup = L.layerGroup().addTo(map);

      mapRef.current = map;
      tileLayerRef.current = tileLayer;
      overlayGroupRef.current = overlayGroup;
      setReady(true);
    });

    return () => {
      cancelled = true;
      if (mapRef.current) {
        mapRef.current.remove();
        mapRef.current = null;
        tileLayerRef.current = null;
        overlayGroupRef.current = null;
      }
    };
    // Initialize map once; updates are handled in separate effects
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Swap CARTO light/dark tile style when theme changes
  useEffect(() => {
    if (!CARTO_API_KEY) return;
    const tileLayer = tileLayerRef.current;
    if (!tileLayer) return;
    tileLayer.setUrl(getTileConfig(isDark).url);
  }, [isDark, ready]);

  // Draw office geofence, markers, accuracy halo, and fit bounds
  useEffect(() => {
    const L = leafletRef.current;
    const map = mapRef.current;
    const group = overlayGroupRef.current;
    if (!ready || !L || !map || !group) return;

    group.clearLayers();
    if (!office) return;

    const officeLatLng: [number, number] = [office.lat, office.lng];
    const colors = getStatusColors(validation?.status);

    // Geofence boundary circle (real meters)
    const fenceCircle = L.circle(officeLatLng, {
      radius: office.radiusMeters,
      color: colors.stroke,
      weight: 1.75,
      dashArray: "6 4",
      fillColor: colors.fill,
      fillOpacity: isDark ? 0.14 : 0.1,
    }).addTo(group);

    // Office architectural square pin
    const officeIcon = L.divIcon({
      className: "presently-map-marker",
      html: `<div style="width:12px;height:12px;background:${isDark ? "#f4f4f5" : "#18181b"};border:2px solid ${isDark ? "#18181b" : "#ffffff"};box-shadow:0 1px 4px rgba(0,0,0,0.35);"></div>`,
      iconSize: [12, 12],
      iconAnchor: [6, 6],
    });

    L.marker(officeLatLng, { icon: officeIcon })
      .bindTooltip(`${office.name} (${formatDistance(office.radiusMeters)})`, {
        direction: "top",
        offset: [0, -8],
        className: "presently-map-tooltip",
      })
      .addTo(group);

    const bounds = fenceCircle.getBounds();

    if (point && validation) {
      const userLatLng: [number, number] = [point.lat, point.lng];

      // Distance vector polyline
      L.polyline([officeLatLng, userLatLng], {
        color: colors.stroke,
        weight: 1.5,
        dashArray: "4 4",
      }).addTo(group);

      // GPS accuracy halo (real meters, clamped slightly only if extreme so map remains usable)
      const accuracyCircle = L.circle(userLatLng, {
        radius: Math.max(4, point.accuracyMeters),
        color: colors.stroke,
        weight: 1,
        opacity: 0.45,
        fillColor: colors.fill,
        fillOpacity: isDark ? 0.16 : 0.12,
      }).addTo(group);

      // User position dot
      const userIcon = L.divIcon({
        className: "presently-map-marker",
        html: `<div style="width:12px;height:12px;border-radius:9999px;background:${colors.stroke};border:2px solid #ffffff;box-shadow:0 1px 4px rgba(0,0,0,0.35);"></div>`,
        iconSize: [12, 12],
        iconAnchor: [6, 6],
      });

      L.marker(userLatLng, { icon: userIcon })
        .bindTooltip(formatDistance(validation.distanceMeters), {
          permanent: true,
          direction: "right",
          offset: [8, 0],
          className: "presently-map-tooltip presently-map-tooltip-solid",
        })
        .addTo(group);

      bounds.extend(userLatLng);
      // Only extend by the accuracy halo when it's reasonable (< 1.5km)
      if (point.accuracyMeters < 1500) {
        bounds.extend(accuracyCircle.getBounds());
      }
    }

    map.invalidateSize();
    map.fitBounds(bounds, { padding: [36, 36], maxZoom: 18 });
  }, [ready, office, point, validation, isDark]);

  const handleRecenter = () => {
    const L = leafletRef.current;
    const map = mapRef.current;
    if (!L || !map || !office) return;

    const bounds = L.circle([office.lat, office.lng], {
      radius: office.radiusMeters,
    }).getBounds();

    if (point) {
      bounds.extend([point.lat, point.lng]);
    }
    map.fitBounds(bounds, { padding: [36, 36], maxZoom: 18 });
  };

  return (
    <div
      data-tile-provider={CARTO_API_KEY ? "carto" : "osm"}
      className="relative flex-1 min-h-[340px] w-full isolate z-0 bg-muted/30"
    >
      <div
        ref={containerRef}
        className="w-full h-full min-h-[340px]"
        aria-label={
          office
            ? `Interactive map showing ${office.name} geofence with ${office.radiusMeters} meter radius`
            : "Interactive geofence map"
        }
      />

      {!ready && (
        <div className="absolute inset-0 flex items-center justify-center bg-muted/40 text-xs font-mono text-muted-foreground">
          Loading map...
        </div>
      )}

      {/* Status pill top-right */}
      <span className="pointer-events-none absolute top-2.5 right-2.5 z-[500] font-mono text-[10px] uppercase tracking-wider px-2 py-1 border border-border bg-card/90 backdrop-blur-xs text-muted-foreground">
        {source === "simulated"
          ? "SIMULATED FIX"
          : source === "gps"
            ? "LIVE GPS FIX"
            : "AWAITING FIX"}
      </span>

      {/* Recenter button */}
      {office && ready && (
        <button
          type="button"
          onClick={handleRecenter}
          title="Recenter on geofence"
          aria-label="Recenter map on geofence"
          className="absolute bottom-7 right-2.5 z-[500] size-7 flex items-center justify-center border border-border bg-card/95 text-foreground hover:bg-muted transition-colors shadow-xs"
        >
          <Crosshair className="size-3.5" />
        </button>
      )}
    </div>
  );
}
