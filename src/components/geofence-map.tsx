"use client";

import "maplibre-gl/dist/maplibre-gl.css";
import { useEffect, useRef, useState } from "react";
import { useTheme } from "next-themes";
import { Crosshair, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import type {
  GeoJSONSource,
  LngLatBoundsLike,
  Map as MapLibreMap,
  Marker,
} from "maplibre-gl";
import type { GeofenceOffice, GeoPoint, GeoValidationResult } from "@/lib/types";
import { formatDistance, offsetCoordinate } from "@/lib/geo";

interface GeofenceMapProps {
  office: GeofenceOffice | null;
  point: GeoPoint | null;
  validation: GeoValidationResult | null;
  source: "gps" | "simulated" | null;
  interactive?: boolean;
  onPointChange?: (next: GeoPoint) => void;
}

const OPENFREEMAP_STYLES = {
  light: "https://tiles.openfreemap.org/styles/positron",
  dark: "https://tiles.openfreemap.org/styles/dark",
} as const;

const FENCE_SOURCE_ID = "presently-fence";
const ACCURACY_SOURCE_ID = "presently-accuracy";
const VECTOR_SOURCE_ID = "presently-vector";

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

function ensureOverlayLayers(map: MapLibreMap) {
  if (!map.getSource(FENCE_SOURCE_ID)) {
    map.addSource(FENCE_SOURCE_ID, {
      type: "geojson",
      data: emptyFeatureCollection(),
    });
  }
  if (!map.getLayer("presently-fence-fill")) {
    map.addLayer({
      id: "presently-fence-fill",
      type: "fill",
      source: FENCE_SOURCE_ID,
      paint: {
        "fill-color": "#059669",
        "fill-opacity": 0.1,
      },
    });
  }
  if (!map.getLayer("presently-fence-line")) {
    map.addLayer({
      id: "presently-fence-line",
      type: "line",
      source: FENCE_SOURCE_ID,
      paint: {
        "line-color": "#047857",
        "line-width": 1.75,
        "line-dasharray": [4, 3],
      },
    });
  }

  if (!map.getSource(ACCURACY_SOURCE_ID)) {
    map.addSource(ACCURACY_SOURCE_ID, {
      type: "geojson",
      data: emptyFeatureCollection(),
    });
  }
  if (!map.getLayer("presently-accuracy-fill")) {
    map.addLayer({
      id: "presently-accuracy-fill",
      type: "fill",
      source: ACCURACY_SOURCE_ID,
      paint: {
        "fill-color": "#059669",
        "fill-opacity": 0.12,
      },
    });
  }
  if (!map.getLayer("presently-accuracy-line")) {
    map.addLayer({
      id: "presently-accuracy-line",
      type: "line",
      source: ACCURACY_SOURCE_ID,
      paint: {
        "line-color": "#047857",
        "line-width": 1,
        "line-opacity": 0.45,
      },
    });
  }

  if (!map.getSource(VECTOR_SOURCE_ID)) {
    map.addSource(VECTOR_SOURCE_ID, {
      type: "geojson",
      data: emptyFeatureCollection(),
    });
  }
  if (!map.getLayer("presently-vector-line")) {
    map.addLayer({
      id: "presently-vector-line",
      type: "line",
      source: VECTOR_SOURCE_ID,
      paint: {
        "line-color": "#047857",
        "line-width": 1.5,
        "line-dasharray": [3, 3],
      },
    });
  }
}

export function GeofenceMap({
  office,
  point,
  validation,
  source,
  interactive = false,
  onPointChange,
}: GeofenceMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const maplibreRef = useRef<typeof import("maplibre-gl") | null>(null);
  const officeMarkerRef = useRef<Marker | null>(null);
  const userMarkerRef = useRef<Marker | null>(null);
  const currentStyleRef = useRef<string>("");
  const interactiveRef = useRef(interactive);
  const onPointChangeRef = useRef(onPointChange);
  const officeRef = useRef(office);
  const pointRef = useRef(point);
  const skipNextFitRef = useRef(false);

  useEffect(() => {
    interactiveRef.current = interactive;
    onPointChangeRef.current = onPointChange;
    officeRef.current = office;
    pointRef.current = point;
  });

  const [ready, setReady] = useState(false);
  const [styleVersion, setStyleVersion] = useState(0);

  const { resolvedTheme } = useTheme();
  const isDark = resolvedTheme === "dark";
  const targetStyle = isDark ? OPENFREEMAP_STYLES.dark : OPENFREEMAP_STYLES.light;

  // Initialize MapLibre GL map on the client
  useEffect(() => {
    const el = containerRef.current;
    if (!el || mapRef.current) return;

    let cancelled = false;
    let resizeObserver: ResizeObserver | null = null;

    import("maplibre-gl").then((maplibregl) => {
      if (cancelled || !containerRef.current || mapRef.current) return;

      maplibreRef.current = maplibregl;
      maplibregl.setWorkerUrl("/maplibre-gl-worker.mjs");
      const initialLat = office?.lat ?? 12.9716;
      const initialLng = office?.lng ?? 77.5946;
      const initialStyle = isDark
        ? OPENFREEMAP_STYLES.dark
        : OPENFREEMAP_STYLES.light;
      currentStyleRef.current = initialStyle;

      const map = new maplibregl.Map({
        container: containerRef.current,
        style: initialStyle,
        center: [initialLng, initialLat],
        zoom: 16,
        maxZoom: 20,
        attributionControl: false,
      });

      map.addControl(
        new maplibregl.NavigationControl({ showCompass: false }),
        "top-left"
      );
      map.addControl(
        new maplibregl.AttributionControl({ compact: true }),
        "bottom-right"
      );

      map.on("style.load", () => {
        ensureOverlayLayers(map);
        setStyleVersion((v) => v + 1);
      });

      map.on("load", () => {
        setReady(true);
      });

      map.on("click", (e) => {
        if (!interactiveRef.current || !onPointChangeRef.current) return;
        const accuracyMeters = Math.min(
          pointRef.current?.accuracyMeters ?? 9,
          officeRef.current?.maxAccuracyMeters ?? 100
        );
        skipNextFitRef.current = true;
        onPointChangeRef.current({
          lat: e.lngLat.lat,
          lng: e.lngLat.lng,
          accuracyMeters: Math.max(5, Math.round(accuracyMeters)),
        });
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
      officeMarkerRef.current?.remove();
      officeMarkerRef.current = null;
      userMarkerRef.current?.remove();
      userMarkerRef.current = null;
      if (mapRef.current) {
        mapRef.current.remove();
        mapRef.current = null;
      }
    };
    // Initialize map once; updates are handled in separate effects
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Switch between OpenFreeMap Positron (light) and Dark styles when theme changes
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    if (currentStyleRef.current === targetStyle) return;

    currentStyleRef.current = targetStyle;
    setStyleVersion(0);
    map.setStyle(targetStyle);
  }, [targetStyle, ready]);

  // Draw office geofence, markers, accuracy halo, vector line, and fit bounds
  useEffect(() => {
    const maplibregl = maplibreRef.current;
    const map = mapRef.current;
    if (!ready || !maplibregl || !map || styleVersion === 0) return;

    ensureOverlayLayers(map);

    const fenceSource = map.getSource(FENCE_SOURCE_ID) as GeoJSONSource | undefined;
    const accuracySource = map.getSource(ACCURACY_SOURCE_ID) as GeoJSONSource | undefined;
    const vectorSource = map.getSource(VECTOR_SOURCE_ID) as GeoJSONSource | undefined;

    if (!office) {
      fenceSource?.setData(emptyFeatureCollection());
      accuracySource?.setData(emptyFeatureCollection());
      vectorSource?.setData(emptyFeatureCollection());
      officeMarkerRef.current?.remove();
      officeMarkerRef.current = null;
      userMarkerRef.current?.remove();
      userMarkerRef.current = null;
      return;
    }

    const colors = getStatusColors(validation?.status);

    // Update layer colors for current status & theme
    map.setPaintProperty("presently-fence-fill", "fill-color", colors.fill);
    map.setPaintProperty(
      "presently-fence-fill",
      "fill-opacity",
      isDark ? 0.16 : 0.1
    );
    map.setPaintProperty("presently-fence-line", "line-color", colors.stroke);
    map.setPaintProperty("presently-accuracy-fill", "fill-color", colors.fill);
    map.setPaintProperty(
      "presently-accuracy-fill",
      "fill-opacity",
      isDark ? 0.18 : 0.12
    );
    map.setPaintProperty("presently-accuracy-line", "line-color", colors.stroke);
    map.setPaintProperty("presently-vector-line", "line-color", colors.stroke);

    // Geofence circle (real geodesic meters)
    const fenceFeature = createCirclePolygon(
      office.lat,
      office.lng,
      office.radiusMeters
    );
    fenceSource?.setData({
      type: "FeatureCollection",
      features: [fenceFeature],
    });

    const fitCoords: [number, number][] = [
      ...fenceFeature.geometry.coordinates[0].map(
        (c) => [c[0], c[1]] as [number, number]
      ),
    ];

    // Office architectural square marker (exact 12x12 box so anchor="center" aligns to [lng, lat])
    officeMarkerRef.current?.remove();
    const officeEl = document.createElement("div");
    officeEl.className = "presently-gl-office-marker";
    officeEl.title = `${office.name} (${formatDistance(office.radiusMeters)})`;
    officeEl.style.width = "12px";
    officeEl.style.height = "12px";
    officeEl.style.background = isDark ? "#f4f4f5" : "#18181b";
    officeEl.style.border = `2px solid ${isDark ? "#18181b" : "#ffffff"}`;
    officeEl.style.boxShadow = "0 1px 4px rgba(0,0,0,0.35)";
    officeEl.style.boxSizing = "border-box";

    officeMarkerRef.current = new maplibregl.Marker({
      element: officeEl,
      anchor: "center",
    })
      .setLngLat([office.lng, office.lat])
      .setPopup(
        new maplibregl.Popup({
          offset: 10,
          closeButton: false,
          className: "presently-gl-popup",
        }).setText(`${office.name} (${formatDistance(office.radiusMeters)})`)
      )
      .addTo(map);

    // User point, distance vector & GPS accuracy halo
    userMarkerRef.current?.remove();
    userMarkerRef.current = null;

    if (point && validation) {
      vectorSource?.setData({
        type: "FeatureCollection",
        features: [
          {
            type: "Feature",
            properties: {},
            geometry: {
              type: "LineString",
              coordinates: [
                [office.lng, office.lat],
                [point.lng, point.lat],
              ],
            },
          },
        ],
      });

      const accuracyFeature = createCirclePolygon(
        point.lat,
        point.lng,
        Math.max(4, point.accuracyMeters)
      );
      accuracySource?.setData({
        type: "FeatureCollection",
        features: [accuracyFeature],
      });

      // User position dot (exact 12x12 box so anchor="center" aligns to [lng, lat])
      const userEl = document.createElement("div");
      userEl.className = "presently-gl-user-marker";
      userEl.style.width = interactive ? "14px" : "12px";
      userEl.style.height = interactive ? "14px" : "12px";
      userEl.style.borderRadius = "9999px";
      userEl.style.background = colors.stroke;
      userEl.style.border = "2px solid #ffffff";
      userEl.style.boxShadow = interactive
        ? "0 0 0 3px rgba(5, 150, 105, 0.25), 0 1px 6px rgba(0,0,0,0.4)"
        : "0 1px 4px rgba(0,0,0,0.35)";
      userEl.style.boxSizing = "border-box";
      userEl.style.cursor = interactive ? "grab" : "default";
      if (interactive) {
        userEl.title = "Drag to move simulated location";
      }

      const badge = document.createElement("span");
      badge.className = "presently-gl-distance-badge";
      badge.textContent = formatDistance(validation.distanceMeters);
      userEl.appendChild(badge);

      const userMarker = new maplibregl.Marker({
        element: userEl,
        anchor: "center",
        draggable: interactive,
      })
        .setLngLat([point.lng, point.lat])
        .addTo(map);

      if (interactive) {
        userMarker.on("dragstart", () => {
          userEl.style.cursor = "grabbing";
        });
        userMarker.on("drag", () => {
          const lngLat = userMarker.getLngLat();
          vectorSource?.setData({
            type: "FeatureCollection",
            features: [
              {
                type: "Feature",
                properties: {},
                geometry: {
                  type: "LineString",
                  coordinates: [
                    [office.lng, office.lat],
                    [lngLat.lng, lngLat.lat],
                  ],
                },
              },
            ],
          });
          accuracySource?.setData({
            type: "FeatureCollection",
            features: [
              createCirclePolygon(
                lngLat.lat,
                lngLat.lng,
                Math.max(4, point.accuracyMeters)
              ),
            ],
          });
        });
        userMarker.on("dragend", () => {
          userEl.style.cursor = "grab";
          const lngLat = userMarker.getLngLat();
          skipNextFitRef.current = true;
          onPointChangeRef.current?.({
            lat: lngLat.lat,
            lng: lngLat.lng,
            accuracyMeters: point.accuracyMeters,
          });
        });
      }

      userMarkerRef.current = userMarker;

      fitCoords.push([point.lng, point.lat]);
      if (point.accuracyMeters < 1500) {
        for (const c of accuracyFeature.geometry.coordinates[0]) {
          fitCoords.push([c[0], c[1]]);
        }
      }
    } else {
      vectorSource?.setData(emptyFeatureCollection());
      accuracySource?.setData(emptyFeatureCollection());
    }

    if (skipNextFitRef.current) {
      skipNextFitRef.current = false;
      return;
    }

    map.fitBounds(getBoundsFromCoords(fitCoords), {
      padding: 40,
      maxZoom: 18,
      duration: 450,
    });
  }, [ready, styleVersion, office, point, validation, isDark, interactive]);

  const handleRecenter = () => {
    const map = mapRef.current;
    if (!map || !office) return;

    const fenceFeature = createCirclePolygon(
      office.lat,
      office.lng,
      office.radiusMeters
    );
    const fitCoords: [number, number][] = fenceFeature.geometry.coordinates[0].map(
      (c) => [c[0], c[1]] as [number, number]
    );
    if (point) {
      fitCoords.push([point.lng, point.lat]);
    }
    map.fitBounds(getBoundsFromCoords(fitCoords), {
      padding: 40,
      maxZoom: 18,
      duration: 450,
    });
  };

  return (
    <div
      data-tile-provider="openfreemap"
      className="relative flex-1 min-h-[340px] w-full min-w-0 overflow-hidden isolate z-0 bg-muted/30"
    >
      <div
        ref={containerRef}
        className="w-full h-full min-h-[340px]"
        aria-label={
          office
            ? `Interactive vector map showing ${office.name} geofence with ${office.radiusMeters} meter radius`
            : "Interactive geofence map"
        }
      />

      {!ready && (
        <div className="absolute inset-0 flex items-center justify-center bg-muted/40">
          <Loader2
            className="size-5 animate-spin text-muted-foreground"
            aria-label="Loading map"
          />
        </div>
      )}

      {/* Status pill top-right */}
      <span className="pointer-events-none absolute top-2.5 right-2.5 z-10 font-mono text-[10px] uppercase tracking-wider px-2 py-1 border border-border bg-card/90 backdrop-blur-xs text-muted-foreground">
        {source === "simulated"
          ? "SIMULATED FIX"
          : source === "gps"
            ? "LIVE GPS FIX"
            : "AWAITING FIX"}
      </span>

      {/* Interactive test mode hint */}
      {interactive && ready && office && (
        <span className="pointer-events-none absolute bottom-2.5 left-2.5 z-10 font-mono text-[10px] px-2 py-1 border border-border bg-card/92 backdrop-blur-xs text-foreground">
          Test mode · Drag dot or click map
        </span>
      )}

      {/* Recenter button */}
      {office && ready && (
        <Button
          type="button"
          variant="outline"
          size="icon-sm"
          onClick={handleRecenter}
          title="Recenter on geofence"
          aria-label="Recenter map on geofence"
          className="absolute bottom-7 right-2.5 z-10 bg-card/95 shadow-xs"
        >
          <Crosshair className="size-3.5" />
        </Button>
      )}
    </div>
  );
}
