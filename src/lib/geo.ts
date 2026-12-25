import type { GeofenceOffice, GeoPoint, GeoValidationResult } from "./types";

const EARTH_RADIUS_METERS = 6371000;

function toRadians(deg: number): number {
  return (deg * Math.PI) / 180;
}

function toDegrees(rad: number): number {
  return (rad * 180) / Math.PI;
}

/**
 * Great-circle distance between two WGS-84 coordinates using Haversine formula.
 */
export function haversineDistanceMeters(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const dLat = toRadians(lat2 - lat1);
  const dLng = toRadians(lng2 - lng1);
  const rLat1 = toRadians(lat1);
  const rLat2 = toRadians(lat2);

  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(rLat1) * Math.cos(rLat2) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  const clampedA = Math.min(1, Math.max(0, a));

  const c = 2 * Math.atan2(Math.sqrt(clampedA), Math.sqrt(1 - clampedA));
  return EARTH_RADIUS_METERS * c;
}

/**
 * Initial compass bearing from point 1 to point 2 in degrees [0, 360).
 */
export function calculateBearingDeg(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const rLat1 = toRadians(lat1);
  const rLat2 = toRadians(lat2);
  const dLng = toRadians(lng2 - lng1);

  const y = Math.sin(dLng) * Math.cos(rLat2);
  const x =
    Math.cos(rLat1) * Math.sin(rLat2) -
    Math.sin(rLat1) * Math.cos(rLat2) * Math.cos(dLng);

  return (toDegrees(Math.atan2(y, x)) + 360) % 360;
}

/**
 * Server- and client-usable geofence validation check.
 * Always re-run on the server before persisting attendance.
 */
export function validateLocationAgainstOffice(
  point: GeoPoint,
  office: GeofenceOffice
): GeoValidationResult {
  if (
    !Number.isFinite(point.lat) ||
    !Number.isFinite(point.lng) ||
    point.lat < -90 ||
    point.lat > 90 ||
    point.lng < -180 ||
    point.lng > 180
  ) {
    return {
      status: "rejected",
      distanceMeters: 0,
      bearingDeg: 0,
      radiusMeters: office.radiusMeters,
      accuracyMeters: 0,
      maxAccuracyMeters: office.maxAccuracyMeters,
      reason: "Invalid GPS coordinates received.",
    };
  }

  if (!Number.isFinite(point.accuracyMeters) || point.accuracyMeters < 0) {
    return {
      status: "low_accuracy",
      distanceMeters: Math.round(
        haversineDistanceMeters(office.lat, office.lng, point.lat, point.lng)
      ),
      bearingDeg: Math.round(
        calculateBearingDeg(office.lat, office.lng, point.lat, point.lng)
      ),
      radiusMeters: office.radiusMeters,
      accuracyMeters: 0,
      maxAccuracyMeters: office.maxAccuracyMeters,
      reason: "GPS accuracy reading is invalid or unavailable.",
    };
  }

  const rawDistance = haversineDistanceMeters(
    office.lat,
    office.lng,
    point.lat,
    point.lng
  );
  const distanceMeters = Math.round(rawDistance);
  const bearingDeg = Math.round(
    calculateBearingDeg(office.lat, office.lng, point.lat, point.lng)
  );
  const accuracyMeters = Math.round(point.accuracyMeters);

  if (accuracyMeters > office.maxAccuracyMeters) {
    return {
      status: "low_accuracy",
      distanceMeters,
      bearingDeg,
      radiusMeters: office.radiusMeters,
      accuracyMeters,
      maxAccuracyMeters: office.maxAccuracyMeters,
      reason: `GPS signal accuracy (±${accuracyMeters} m) exceeds the ±${office.maxAccuracyMeters} m threshold.`,
    };
  }

  if (rawDistance <= office.radiusMeters) {
    return {
      status: "verified",
      distanceMeters,
      bearingDeg,
      radiusMeters: office.radiusMeters,
      accuracyMeters,
      maxAccuracyMeters: office.maxAccuracyMeters,
      reason: `Within ${office.name} perimeter (${distanceMeters} m of ${office.radiusMeters} m radius).`,
    };
  }

  const outsideBy = Math.round(rawDistance - office.radiusMeters);
  return {
    status: "rejected",
    distanceMeters,
    bearingDeg,
    radiusMeters: office.radiusMeters,
    accuracyMeters,
    maxAccuracyMeters: office.maxAccuracyMeters,
    reason: `Outside ${office.name} perimeter by ${formatDistance(outsideBy)}.`,
  };
}

/**
 * Generates a realistic offset coordinate at a given distance & bearing from a center point.
 * Used for the built-in test position simulator.
 */
export function offsetCoordinate(
  lat: number,
  lng: number,
  distanceMeters: number,
  bearingDeg: number
): { lat: number; lng: number } {
  const angularDistance = distanceMeters / EARTH_RADIUS_METERS;
  const bearing = toRadians(bearingDeg);
  const rLat1 = toRadians(lat);
  const rLng1 = toRadians(lng);

  const rLat2 = Math.asin(
    Math.sin(rLat1) * Math.cos(angularDistance) +
      Math.cos(rLat1) * Math.sin(angularDistance) * Math.cos(bearing)
  );
  const rLng2 =
    rLng1 +
    Math.atan2(
      Math.sin(bearing) * Math.sin(angularDistance) * Math.cos(rLat1),
      Math.cos(angularDistance) - Math.sin(rLat1) * Math.sin(rLat2)
    );

  return {
    lat: Number(toDegrees(rLat2).toFixed(6)),
    lng: Number(toDegrees(rLng2).toFixed(6)),
  };
}

export function formatDistance(meters: number): string {
  if (meters >= 1000) {
    return `${(meters / 1000).toFixed(2)} km`;
  }
  return `${Math.round(meters)} m`;
}

export function formatCoord(value: number, axis: "lat" | "lng"): string {
  const hemi = axis === "lat" ? (value >= 0 ? "N" : "S") : value >= 0 ? "E" : "W";
  return `${Math.abs(value).toFixed(5)}° ${hemi}`;
}

export function formatDuration(ms: number): string {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(
    2,
    "0"
  )}:${String(seconds).padStart(2, "0")}`;
}

export function formatDurationCompact(ms: number): string {
  const totalMinutes = Math.max(0, Math.floor(ms / 60000));
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours === 0) return `${minutes}m`;
  return `${hours}h ${String(minutes).padStart(2, "0")}m`;
}
