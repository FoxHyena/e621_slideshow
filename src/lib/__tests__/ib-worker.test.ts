import { describe, expect, it } from "vitest";
import { workerOrigin } from "@/lib/ib/worker";

describe("workerOrigin (NEXT_PUBLIC_IB_WORKER)", () => {
  it("takes a bare https origin, with or without a trailing slash", () => {
    expect(workerOrigin("https://elicks21-ib.someone.workers.dev")).toBe("https://elicks21-ib.someone.workers.dev");
    expect(workerOrigin("https://elicks21-ib.someone.workers.dev/")).toBe("https://elicks21-ib.someone.workers.dev");
    expect(workerOrigin("http://localhost:8787")).toBe("http://localhost:8787");
  });
  it("refuses anything that would widen the CSP or isn't an origin", () => {
    for (const v of [undefined, "", "https://a.dev/path", "https://a.dev?x", "http://a.dev", "https://u:p@a.dev", "* https:", "https://a.dev https://b.dev", "javascript:alert(1)"]) {
      expect(workerOrigin(v), String(v)).toBeNull();
    }
  });
});
