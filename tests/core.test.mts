import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";
import {
  haversineDistanceMeters,
  validateLocationAgainstOffice,
} from "../src/lib/geo.ts";
import {
  createKioskToken,
  generateKioskSecret,
  KIOSK_WINDOW_SECONDS,
  verifyKioskDisplayKey,
  verifyKioskToken,
} from "../src/lib/kiosk.ts";
import {
  checkRateLimit,
  resetRateLimitStore,
} from "../src/lib/rate-limit.ts";

const SAMPLE_OFFICE = {
  id: "office-test",
  orgId: "org-test",
  name: "Test HQ",
  code: "TST-01",
  address: "123 Main St",
  lat: 12.9716,
  lng: 77.5946,
  radiusMeters: 150,
  maxAccuracyMeters: 100,
  timezone: "Asia/Kolkata",
  createdAt: "2026-01-01T00:00:00.000Z",
};

describe("geo validation", () => {
  it("computes ~0m distance for identical coordinates", () => {
    const dist = haversineDistanceMeters(
      SAMPLE_OFFICE.lat,
      SAMPLE_OFFICE.lng,
      SAMPLE_OFFICE.lat,
      SAMPLE_OFFICE.lng
    );
    assert.ok(dist < 0.01);
  });

  it("verifies a location inside the geofence with good accuracy", () => {
    const res = validateLocationAgainstOffice(
      { lat: SAMPLE_OFFICE.lat, lng: SAMPLE_OFFICE.lng, accuracyMeters: 15 },
      SAMPLE_OFFICE
    );
    assert.equal(res.status, "verified");
    assert.equal(res.distanceMeters, 0);
  });

  it("flags low_accuracy when accuracy exceeds office threshold", () => {
    const res = validateLocationAgainstOffice(
      { lat: SAMPLE_OFFICE.lat, lng: SAMPLE_OFFICE.lng, accuracyMeters: 250 },
      SAMPLE_OFFICE
    );
    assert.equal(res.status, "low_accuracy");
  });

  it("rejects coordinates outside the geofence radius", () => {
    const res = validateLocationAgainstOffice(
      {
        lat: SAMPLE_OFFICE.lat + 0.01,
        lng: SAMPLE_OFFICE.lng,
        accuracyMeters: 10,
      },
      SAMPLE_OFFICE
    );
    assert.equal(res.status, "rejected");
    assert.ok(res.distanceMeters > SAMPLE_OFFICE.radiusMeters);
  });

  it("rejects invalid latitude/longitude values", () => {
    const res = validateLocationAgainstOffice(
      { lat: 999, lng: SAMPLE_OFFICE.lng, accuracyMeters: 10 },
      SAMPLE_OFFICE
    );
    assert.equal(res.status, "rejected");
  });
});

describe("kiosk tokens", () => {
  it("creates and verifies a valid rotating HMAC token", () => {
    const secret = generateKioskSecret();
    const now = 1_760_000_000_000;
    const { token } = createKioskToken("office-1", secret, now);
    const verified = verifyKioskToken(token, secret, now, "office-1");
    assert.equal(verified.valid, true);
  });

  it("rejects expired tokens outside the tolerance window", () => {
    const secret = generateKioskSecret();
    const now = 1_760_000_000_000;
    const { token } = createKioskToken("office-1", secret, now);
    const later = now + KIOSK_WINDOW_SECONDS * 3 * 1000;
    const verified = verifyKioskToken(token, secret, later, "office-1");
    assert.equal(verified.valid, false);
  });

  it("rejects tampered signatures and mismatched office IDs", () => {
    const secret = generateKioskSecret();
    const now = 1_760_000_000_000;
    const { token } = createKioskToken("office-1", secret, now);
    assert.equal(verifyKioskToken(token, secret, now, "office-2").valid, false);
    assert.equal(
      verifyKioskToken(`${token}tampered`, secret, now, "office-1").valid,
      false
    );
  });

  it("performs constant-time display key comparison", () => {
    const key = generateKioskSecret();
    assert.equal(verifyKioskDisplayKey(key, key), true);
    assert.equal(verifyKioskDisplayKey("wrong", key), false);
    assert.equal(verifyKioskDisplayKey("", key), false);
  });
});

describe("rate limiter", () => {
  beforeEach(() => {
    resetRateLimitStore();
  });

  it("allows requests within the limit and blocks excess requests", () => {
    const now = 1_000_000;
    const r1 = checkRateLimit("user:1", { limit: 2, windowMs: 60_000, now });
    const r2 = checkRateLimit("user:1", { limit: 2, windowMs: 60_000, now });
    const r3 = checkRateLimit("user:1", { limit: 2, windowMs: 60_000, now });
    assert.equal(r1.allowed, true);
    assert.equal(r2.allowed, true);
    assert.equal(r3.allowed, false);
    assert.equal(r3.remaining, 0);
    assert.ok(r3.retryAfterSeconds >= 1);
  });

  it("resets the bucket once the window expires", () => {
    const now = 1_000_000;
    checkRateLimit("user:2", { limit: 1, windowMs: 10_000, now });
    const blocked = checkRateLimit("user:2", {
      limit: 1,
      windowMs: 10_000,
      now: now + 1000,
    });
    assert.equal(blocked.allowed, false);

    const reset = checkRateLimit("user:2", {
      limit: 1,
      windowMs: 10_000,
      now: now + 10_001,
    });
    assert.equal(reset.allowed, true);
  });
});
