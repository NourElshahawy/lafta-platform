// Writes to the API are refused when the browser says they came from another site.
import { describe, expect, it } from "vitest";
import { assertSameOrigin } from "@/server/kernel/http";

const req = (h: Record<string, string>) => ({ headers: new Headers(h) });

describe("same-site writes", () => {
  it("accepts this site and requests with no Origin, refuses others", () => {
    expect(() => assertSameOrigin(req({ host: "app.lafta.test", origin: "https://app.lafta.test" }))).not.toThrow();
    expect(() => assertSameOrigin(req({ host: "localhost:3000", origin: "http://localhost:3000" }))).not.toThrow();
    expect(() => assertSameOrigin(req({ host: "app.lafta.test" }))).not.toThrow();
    expect(() => assertSameOrigin(req({ host: "x", "x-forwarded-host": "app.lafta.test", origin: "https://app.lafta.test" }))).not.toThrow();
    for (const origin of ["https://evil.test", "null", "https://app.lafta.test.evil.test", "http://localhost:3001"]) {
      expect(() => assertSameOrigin(req({ host: origin.includes("3001") ? "localhost:3000" : "app.lafta.test", origin })))
        .toThrow(expect.objectContaining({ status: 403, code: "cross_site" }));
    }
  });
});
