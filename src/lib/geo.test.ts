import { describe, expect, it } from "vitest";

import { haversineMeters } from "./geo";

/** Haversine distance used by the attendance geofence (legacy `AttendanceQrService`). */
describe("haversineMeters", () => {
  it("is zero for the same point", () => {
    expect(haversineMeters(26.1224, -80.1373, 26.1224, -80.1373)).toBe(0);
  });

  it("is symmetric", () => {
    const a = haversineMeters(26.1224, -80.1373, 26.13, -80.14);
    const b = haversineMeters(26.13, -80.14, 26.1224, -80.1373);
    expect(a).toBeCloseTo(b, 6);
  });

  it("matches a known short distance (~111 m per 0.001° latitude)", () => {
    const d = haversineMeters(26.1224, -80.1373, 26.1234, -80.1373);
    // 0.001° of latitude ≈ 111.2 m.
    expect(d).toBeGreaterThan(105);
    expect(d).toBeLessThan(115);
  });

  it("computes a campus-scale distance under the 100 m geofence", () => {
    // ~30 m east of the campus centre stays inside the 100 m radius.
    const d = haversineMeters(26.1224, -80.1373, 26.1224, -80.137);
    expect(d).toBeLessThan(100);
  });
});
