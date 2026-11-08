import { describe, expect, it } from "vitest";
import { money, zonedToIso } from "@/app/app/lib";

describe("screen helpers", () => {
  it("shows whole pounds without decimals, and piasters when there are some", () => {
    expect(money(0)).toBe("٠ جنيه");
    expect(money(114000)).toBe("١٬١٤٠ جنيه");
    expect(money(12345)).toBe("١٢٣٫٤٥ جنيه");
  });

  it("turns a Cairo wall-clock time into the right UTC instant, summer and winter", () => {
    // Egypt uses UTC+2 in winter and UTC+3 in summer (daylight saving since 2023).
    expect(zonedToIso("2026-01-15", "10:00", "Africa/Cairo")).toBe("2026-01-15T08:00:00.000Z");
    expect(zonedToIso("2026-07-15", "10:00", "Africa/Cairo")).toBe("2026-07-15T07:00:00.000Z");
  });
});
