"use client";

import "maplibre-gl/dist/maplibre-gl.css";
import { useEffect, useRef, useState } from "react";
import { useTheme } from "next-themes";
import { Crosshair, Loader2, Maximize2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import type {
  GeoJSONSource,
  LngLatBoundsLike,
  Map as MapLibreMap,
  Marker,
} from "maplibre-gl";
import {
  formatDistance,
  haversineDistanceMeters,
  offsetCoordinate,
} from "@/lib/geo";

interface OfficeAreaPickerMapProps {
  lat: number;
  lng: number;
  radiusMeters: number;
  onChange: (next: { lat: number; lng: number; radiusMeters?: number }) => void;
  /** Increment to force the map view to re-fit the current center and radius (e.g., after GPS fix). */
  fitTrigger?: number;
  /** Optional handler to open the map in an expanded pop-up window. */
  onExpand?: () => void;
  /** Set true when rendered inside the expanded pop-up modal to fill available height. */
  expanded?: boolean;
}

const OPENFREEMAP_STYLES = {
  light: "https://tiles.openfreemap.org/styles/positron",
  dark: "https://tiles.openfreemap.org/styles/dark",
} as const;

const FENCE_SOURCE_ID = "office-picker-fence";
const RADIUS_LINE_SOURCE_ID = "office-picker-radius-line";

const MIN_RADIUS_METERS = 20;
const MAX_RADIUS_METERS = 5000;

function clampRadius(value: number): number {
  if (!Number.isFinite(value)) return 150;
  return Math.min(MAX_RADIUS_METERS, Math.max(MIN_RADIUS_METERS, Math.round(value)));
}

function createCirclePolygon(
  lat: number,
  lng: number,
  radiusMeters: number,
  steps = 64
): GeoJSON.Feature<GeoJSON.Polygon> {
  const coordinates: [number, number][] = [];
  for (let i = 0; i <= steps; i++) {
    const bearing = (i / steps) * 360;
    const p = offsetCoordinate(lat, lng, radiusMeters, bearing);
    coordinates.push([p.lng, p.lat]);
  }
  return {
    type: "Feature",
    properties: {},
    geometry: {
      type: "Polygon",
      coordinates: [coordinates],
    },
  };
}

function createRadiusLineFeature(
  lat: number,
  lng: number,
  radiusMeters: number
): GeoJSON.Feature<GeoJSON.LineString> {
  const edge = offsetCoordinate(lat, lng, radiusMeters, 90);
  return {
    type: "Feature",
    properties: {},
    geometry: {
      type: "LineString",
      coordinates: [
        [lng, lat],
        [edge.lng, edge.lat],
      ],
    },
  };
}

function emptyFeatureCollection(): GeoJSON.FeatureCollection {
  return { type: "FeatureCollection", features: [] };
}

function getBoundsFromCoords(coords: [number, number][]): LngLatBoundsLike {
  let minLng = Infinity;
  let maxLng = -Infinity;
  let minLat = Infinity;
  let maxLat = -Infinity;

  for (const [lng, lat] of coords) {
    if (lng < minLng) minLng = lng;
    if (lng > maxLng) maxLng = lng;
    if (lat < minLat) minLat = lat;
    if (lat > maxLat) maxLat = lat;
  }

  return [
    [minLng, minLat],
    [maxLng, maxLat],
  ];
}

function ensurePickerLayers(map: MapLibreMap, isDark: boolean) {
  if (!map.getSource(FENCE_SOURCE_ID)) {
    map.addSource(FENCE_SOURCE_ID, {
      type: "geojson",
      data: emptyFeatureCollection(),
    });
  }
  if (!map.getLayer("office-picker-fence-fill")) {
    map.addLayer({
      id: "office-picker-fence-fill",
      type: "fill",
      source: FENCE_SOURCE_ID,
      paint: {
        "fill-color": "#059669",
        "fill-opacity": isDark ? 0.18 : 0.12,
      },
    });
  }
  if (!map.getLayer("office-picker-fence-line")) {
    map.addLayer({
      id: "office-picker-fence-line",
      type: "line",
      source: FENCE_SOURCE_ID,
      paint: {
        "line-color": "#047857",
        "line-width": 2,
        "line-dasharray": [4, 3],
      },
    });
  }

  if (!map.getSource(RADIUS_LINE_SOURCE_ID)) {
    map.addSource(RADIUS_LINE_SOURCE_ID, {
      type: "geojson",
      data: emptyFeatureCollection(),
    });
  }
  if (!map.getLayer("office-picker-radius-line-layer")) {
    map.addLayer({
      id: "office-picker-radius-line-layer",
      type: "line",
      source: RADIUS_LINE_SOURCE_ID,
      paint: {
        "line-color": "#047857",
        "line-width": 1.25,
        "line-dasharray": [2, 2],
        "line-opacity": 0.85,
      },
    });
  }
}

export function OfficeAreaPickerMap({
  lat,
  lng,
  radiusMeters,
  onChange,
  fitTrigger = 0,
  onExpand,
  expanded = false,
}: OfficeAreaPickerMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const maplibreRef = useRef<typeof import("maplibre-gl") | null>(null);
  const centerMarkerRef = useRef<Marker | null>(null);
  const edgeMarkerRef = useRef<Marker | null>(null);
  const currentStyleRef = useRef<string>("");
  const isDraggingRef = useRef(false);
  const hasFittedInitialRef = useRef(false);

  const onChangeRef = useRef(onChange);
  const latestCoordsRef = useRef({ lat, lng, radiusMeters: clampRadius(radiusMeters) });

  useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);

  useEffect(() => {
    latestCoordsRef.current = {
      lat,
      lng,
      radiusMeters: clampRadius(radiusMeters),
    };
  }, [lat, lng, radiusMeters]);

  const [ready, setReady] = useState(false);
  const [styleVersion, setStyleVersion] = useState(0);

  const { resolvedTheme } = useTheme();
  const isDark = resolvedTheme === "dark";
  const targetStyle = isDark ? OPENFREEMAP_STYLES.dark : OPENFREEMAP_STYLES.light;

  const updateCircleSources = (
    map: MapLibreMap,
    nextLat: number,
    nextLng: number,
    nextRadius: number
  ) => {
    const fenceSource = map.getSource(FENCE_SOURCE_ID) as GeoJSONSource | undefined;
    const radiusSource = map.getSource(RADIUS_LINE_SOURCE_ID) as
      | GeoJSONSource
      | undefined;

    fenceSource?.setData({
      type: "FeatureCollection",
      features: [createCirclePolygon(nextLat, nextLng, nextRadius)],
    });
    radiusSource?.setData({
      type: "FeatureCollection",
      features: [createRadiusLineFeature(nextLat, nextLng, nextRadius)],
    });
  };

  // Initialize MapLibre GL map
  useEffect(() => {
    const el = containerRef.current;
    if (!el || mapRef.current) return;

    let cancelled = false;
    let resizeObserver: ResizeObserver | null = null;

    import("maplibre-gl").then((maplibregl) => {
      if (cancelled || !containerRef.current || mapRef.current) return;

      maplibreRef.current = maplibregl;
      maplibregl.setWorkerUrl("/maplibre-gl-worker.mjs");

      const initial = latestCoordsRef.current;
      const initialStyle = isDark
        ? OPENFREEMAP_STYLES.dark
        : OPENFREEMAP_STYLES.light;
      currentStyleRef.current = initialStyle;

      const map = new maplibregl.Map({
        container: containerRef.current,
        style: initialStyle,
        center: [initial.lng, initial.lat],
        zoom: 16,
        maxZoom: 20,
        attributionControl: false,
      });

      map.getCanvas().style.cursor = "crosshair";

      map.addControl(
        new maplibregl.NavigationControl({ showCompass: false }),
        "top-left"
      );
      map.addControl(
        new maplibregl.AttributionControl({ compact: true }),
        "bottom-right"
      );

      map.on("style.load", () => {
        ensurePickerLayers(map, isDark);
        setStyleVersion((v) => v + 1);
      });

      map.on("load", () => {
        setReady(true);
      });

      map.on("click", (e) => {
        const nextLat = Number(e.lngLat.lat.toFixed(6));
        const nextLng = Number(e.lngLat.lng.toFixed(6));
        const currentRadius = latestCoordsRef.current.radiusMeters;
        latestCoordsRef.current = {
          lat: nextLat,
          lng: nextLng,
          radiusMeters: currentRadius,
        };
        updateCircleSources(map, nextLat, nextLng, currentRadius);
        centerMarkerRef.current?.setLngLat([nextLng, nextLat]);
        const edge = offsetCoordinate(nextLat, nextLng, currentRadius, 90);
        edgeMarkerRef.current?.setLngLat([edge.lng, edge.lat]);
        onChangeRef.current({ lat: nextLat, lng: nextLng });
      });

      resizeObserver = new ResizeObserver(() => {
        map.resize();
      });
      resizeObserver.observe(containerRef.current);

      mapRef.current = map;
    });

    return () => {
      cancelled = true;
      resizeObserver?.disconnect();
      centerMarkerRef.current?.remove();
      centerMarkerRef.current = null;
      edgeMarkerRef.current?.remove();
      edgeMarkerRef.current = null;
      if (mapRef.current) {
        mapRef.current.remove();
        mapRef.current = null;
      }
      hasFittedInitialRef.current = false;
    };
    // Initialize map once per mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Switch light/dark style on theme change
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    if (currentStyleRef.current === targetStyle) return;

    currentStyleRef.current = targetStyle;
    setStyleVersion(0);
    map.setStyle(targetStyle);
  }, [targetStyle, ready]);

  // Create draggable center & radius edge markers once style is loaded
  useEffect(() => {
    const maplibregl = maplibreRef.current;
    const map = mapRef.current;
    if (!ready || !maplibregl || !map || styleVersion === 0) return;

    ensurePickerLayers(map, isDark);
    map.setPaintProperty(
      "office-picker-fence-fill",
      "fill-opacity",
      isDark ? 0.18 : 0.12
    );

    const { lat: curLat, lng: curLng, radiusMeters: curRadius } =
      latestCoordsRef.current;

    // Remove previous markers before recreating (e.g., on theme change)
    centerMarkerRef.current?.remove();
    edgeMarkerRef.current?.remove();

    // Center draggable office pin
    const centerEl = document.createElement("div");
    centerEl.title = "Drag to move office center";
    centerEl.setAttribute("aria-label", "Office center pin");
    centerEl.style.width = "16px";
    centerEl.style.height = "16px";
    centerEl.style.background = isDark ? "#f4f4f5" : "#18181b";
    centerEl.style.border = `2px solid ${isDark ? "#18181b" : "#ffffff"}`;
    centerEl.style.boxShadow = "0 2px 6px rgba(0,0,0,0.35)";
    centerEl.style.boxSizing = "border-box";
    centerEl.style.cursor = "grab";

    const centerMarker = new maplibregl.Marker({
      element: centerEl,
      anchor: "center",
      draggable: true,
    })
      .setLngLat([curLng, curLat])
      .addTo(map);

    centerMarker.on("dragstart", () => {
      isDraggingRef.current = true;
      centerEl.style.cursor = "grabbing";
    });

    centerMarker.on("drag", () => {
      const pos = centerMarker.getLngLat();
      const nextLat = Number(pos.lat.toFixed(6));
      const nextLng = Number(pos.lng.toFixed(6));
      const r = latestCoordsRef.current.radiusMeters;
      latestCoordsRef.current = { lat: nextLat, lng: nextLng, radiusMeters: r };
      updateCircleSources(map, nextLat, nextLng, r);
      const edge = offsetCoordinate(nextLat, nextLng, r, 90);
      edgeMarkerRef.current?.setLngLat([edge.lng, edge.lat]);
      onChangeRef.current({ lat: nextLat, lng: nextLng });
    });

    centerMarker.on("dragend", () => {
      isDraggingRef.current = false;
      centerEl.style.cursor = "grab";
    });

    centerMarkerRef.current = centerMarker;

    // Edge draggable radius handle
    const edgeCoords = offsetCoordinate(curLat, curLng, curRadius, 90);
    const edgeEl = document.createElement("div");
    edgeEl.title = "Drag to resize office radius";
    edgeEl.setAttribute("aria-label", "Resize office radius handle");
    edgeEl.style.width = "14px";
    edgeEl.style.height = "14px";
    edgeEl.style.borderRadius = "9999px";
    edgeEl.style.background = "#059669";
    edgeEl.style.border = "2px solid #ffffff";
    edgeEl.style.boxShadow = "0 2px 6px rgba(0,0,0,0.35)";
    edgeEl.style.boxSizing = "border-box";
    edgeEl.style.cursor = "ew-resize";

    const edgeMarker = new maplibregl.Marker({
      element: edgeEl,
      anchor: "center",
      draggable: true,
    })
      .setLngLat([edgeCoords.lng, edgeCoords.lat])
      .addTo(map);

    edgeMarker.on("dragstart", () => {
      isDraggingRef.current = true;
    });

    edgeMarker.on("drag", () => {
      const pos = edgeMarker.getLngLat();
      const { lat: cLat, lng: cLng } = latestCoordsRef.current;
      const dist = haversineDistanceMeters(cLat, cLng, pos.lat, pos.lng);
      const nextRadius = clampRadius(dist);
      latestCoordsRef.current = {
        lat: cLat,
        lng: cLng,
        radiusMeters: nextRadius,
      };
      updateCircleSources(map, cLat, cLng, nextRadius);
      onChangeRef.current({
        lat: cLat,
        lng: cLng,
        radiusMeters: nextRadius,
      });
    });

    edgeMarker.on("dragend", () => {
      isDraggingRef.current = false;
      const { lat: cLat, lng: cLng, radiusMeters: r } = latestCoordsRef.current;
      const snappedEdge = offsetCoordinate(cLat, cLng, r, 90);
      edgeMarker.setLngLat([snappedEdge.lng, snappedEdge.lat]);
    });

    edgeMarkerRef.current = edgeMarker;

    updateCircleSources(map, curLat, curLng, curRadius);

    if (!hasFittedInitialRef.current) {
      hasFittedInitialRef.current = true;
      const fence = createCirclePolygon(curLat, curLng, curRadius);
      const coords = fence.geometry.coordinates[0].map(
        (c) => [c[0], c[1]] as [number, number]
      );
      map.fitBounds(getBoundsFromCoords(coords), {
        padding: 44,
        maxZoom: 18,
        duration: 0,
      });
    }
  }, [ready, styleVersion, isDark]);

  // Sync external form changes (typing coords, radius slider, GPS button) back onto map
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map || styleVersion === 0 || isDraggingRef.current) return;

    const safeRadius = clampRadius(radiusMeters);
    if (
      !Number.isFinite(lat) ||
      !Number.isFinite(lng) ||
      lat < -90 ||
      lat > 90 ||
      lng < -180 ||
      lng > 180
    ) {
      return;
    }

    updateCircleSources(map, lat, lng, safeRadius);
    centerMarkerRef.current?.setLngLat([lng, lat]);
    const edge = offsetCoordinate(lat, lng, safeRadius, 90);
    edgeMarkerRef.current?.setLngLat([edge.lng, edge.lat]);
  }, [ready, styleVersion, lat, lng, radiusMeters]);

  // Fit bounds when explicitly requested (e.g. after GPS capture)
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map || fitTrigger === 0) return;

    const safeRadius = clampRadius(latestCoordsRef.current.radiusMeters);
    const { lat: cLat, lng: cLng } = latestCoordsRef.current;
    if (
      !Number.isFinite(cLat) ||
      !Number.isFinite(cLng) ||
      cLat < -90 ||
      cLat > 90 ||
      cLng < -180 ||
      cLng > 180
    ) {
      return;
    }

    const fence = createCirclePolygon(cLat, cLng, safeRadius);
    const coords = fence.geometry.coordinates[0].map(
      (c) => [c[0], c[1]] as [number, number]
    );
    map.fitBounds(getBoundsFromCoords(coords), {
      padding: 44,
      maxZoom: 18,
      duration: 400,
    });
  }, [ready, fitTrigger]);

  const handleRecenter = () => {
    const map = mapRef.current;
    if (!map) return;

    const safeRadius = clampRadius(radiusMeters);
    const fence = createCirclePolygon(lat, lng, safeRadius);
    const coords = fence.geometry.coordinates[0].map(
      (c) => [c[0], c[1]] as [number, number]
    );
    map.fitBounds(getBoundsFromCoords(coords), {
      padding: 44,
      maxZoom: 18,
      duration: 350,
    });
  };

  return (
    <div
      data-tile-provider="openfreemap"
      className={
        expanded
          ? "relative w-full flex-1 min-h-[360px] border border-border bg-muted/30 isolate z-0 overflow-hidden"
          : "relative w-full h-[300px] lg:h-full min-h-[300px] lg:min-h-[420px] border border-border bg-muted/30 isolate z-0 overflow-hidden"
      }
    >
      <div
        ref={containerRef}
        className="w-full h-full"
        aria-label="Interactive map to select office center and geofence radius"
      />

      {!ready && (
        <div className="absolute inset-0 flex items-center justify-center bg-muted/40">
          <Loader2
            className="size-5 animate-spin text-muted-foreground"
            aria-label="Loading map"
          />
        </div>
      )}

      <div className="absolute top-2.5 right-2.5 z-10 flex items-center gap-1.5">
        <span className="pointer-events-none font-mono text-[10px] uppercase tracking-wider px-2 py-1 border border-border bg-card/90 backdrop-blur-xs text-muted-foreground tabular-nums">
          {formatDistance(clampRadius(radiusMeters))} radius
        </span>
        {onExpand && (
          <Button
            type="button"
            variant="outline"
            size="icon-xs"
            onClick={onExpand}
            title="Open map in pop-up window"
            aria-label="Open map in pop-up window"
            className="size-[26px] bg-card/95 shadow-xs"
          >
            <Maximize2 className="size-3.5" />
          </Button>
        )}
      </div>

      <div className="pointer-events-none absolute bottom-2.5 left-2.5 z-10 hidden sm:block font-mono text-[10px] px-2 py-1 border border-border bg-card/90 backdrop-blur-xs text-muted-foreground">
        Click map · Drag pin · Drag edge to resize
      </div>

      {ready && (
        <Button
          type="button"
          variant="outline"
          size="icon-sm"
          onClick={handleRecenter}
          title="Fit selected area in view"
          aria-label="Fit selected area in view"
          className="absolute bottom-7 right-2.5 z-10 bg-card/95 shadow-xs"
        >
          <Crosshair className="size-3.5" />
        </Button>
      )}
    </div>
  );
}

