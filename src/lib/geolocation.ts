import type { GeoPoint } from "./types";

export interface CaptureOptions {
  /** Desired accuracy threshold in meters (stops early once reached). */
  targetAccuracyMeters?: number;
  /** Maximum time to keep refining GPS readings in milliseconds. */
  maxWaitMs?: number;
  /** Settle time after reaching targetAccuracyMeters to wait for an even tighter fix. */
  settleMs?: number;
  /** Called whenever a more accurate reading arrives. */
  onUpdate?: (point: GeoPoint) => void;
  /** Called on final result (best reading captured). */
  onComplete: (point: GeoPoint) => void;
  /** Called when geolocation fails before any reading is captured. */
  onError: (code: "unsupported" | "insecure" | "denied" | "unavailable" | "timeout") => void;
}

/**
 * Watches GPS positions for a short window and returns the most accurate fix.
 * On smartphones, the first reading is often a coarse cell/Wi-Fi estimate before
 * the GPS chip locks on; sampling avoids rejecting valid in-office check-ins.
 */
export function captureAccuratePosition(options: CaptureOptions): () => void {
  const {
    targetAccuracyMeters = 100,
    maxWaitMs = 10000,
    settleMs = 2000,
    onUpdate,
    onComplete,
    onError,
  } = options;

  if (typeof window === "undefined" || !("geolocation" in navigator)) {
    onError("unsupported");
    return () => {};
  }

  // Mobile browsers block geolocation on non-HTTPS origins (except localhost).
  if (!window.isSecureContext) {
    onError("insecure");
    return () => {};
  }

  let finished = false;
  let bestPoint: GeoPoint | null = null;
  let watchId: number | null = null;
  let maxTimer: number | null = null;
  let settleTimer: number | null = null;

  const tightTarget = Math.min(targetAccuracyMeters, 25);

  const cleanup = () => {
    if (watchId !== null) {
      navigator.geolocation.clearWatch(watchId);
      watchId = null;
    }
    if (maxTimer !== null) {
      window.clearTimeout(maxTimer);
      maxTimer = null;
    }
    if (settleTimer !== null) {
      window.clearTimeout(settleTimer);
      settleTimer = null;
    }
  };

  const finishWithBest = () => {
    if (finished) return;
    finished = true;
    cleanup();
    if (bestPoint) {
      onComplete(bestPoint);
    } else {
      onError("timeout");
    }
  };

  maxTimer = window.setTimeout(finishWithBest, maxWaitMs);

  watchId = navigator.geolocation.watchPosition(
    (position) => {
      if (finished) return;
      const next: GeoPoint = {
        lat: position.coords.latitude,
        lng: position.coords.longitude,
        accuracyMeters: position.coords.accuracy,
      };

      if (!bestPoint || next.accuracyMeters < bestPoint.accuracyMeters) {
        bestPoint = next;
        onUpdate?.(next);
      }

      if (bestPoint.accuracyMeters <= tightTarget) {
        finishWithBest();
      } else if (
        bestPoint.accuracyMeters <= targetAccuracyMeters &&
        settleTimer === null
      ) {
        settleTimer = window.setTimeout(finishWithBest, settleMs);
      }
    },
    (error) => {
      if (finished) return;
      if (bestPoint) {
        finishWithBest();
        return;
      }
      finished = true;
      cleanup();
      if (error.code === error.PERMISSION_DENIED) {
        onError("denied");
      } else if (error.code === error.POSITION_UNAVAILABLE) {
        onError("unavailable");
      } else {
        onError("timeout");
      }
    },
    {
      enableHighAccuracy: true,
      timeout: maxWaitMs,
      maximumAge: 0,
    }
  );

  return () => {
    if (finished) return;
    finished = true;
    cleanup();
  };
}
