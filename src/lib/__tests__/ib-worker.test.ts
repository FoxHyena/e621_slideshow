import { describe, expect, it } from "vitest";
import { workerOrigin } from "@/lib/ib/worker";

describe("workerOrigin (NEXT_PUBLIC_IB_WORKER)", () => {
  it("takes a bare https origin, with or without a trailing slash", () => {
    expect(workerOrigin("https://elicks21-ib.someone.workers.dev")).toBe(
      "https://elicks21-ib.someone.workers.dev",
    );
    expect(workerOrigin("https://elicks21-ib.someone.workers.dev/")).toBe(
      "https://elicks21-ib.someone.workers.dev",
    );
    expect(workerOrigin("http://localhost:8787")).toBe("http://localhost:8787");
  });
  it("forgives what an env file adds: a trailing newline, upper case, the default port", () => {
    expect(workerOrigin("https://elicks21-ib.someone.workers.dev\n")).toBe(
      "https://elicks21-ib.someone.workers.dev",
    );
    expect(workerOrigin("HTTPS://Elicks21-IB.someone.workers.dev")).toBe(
      "https://elicks21-ib.someone.workers.dev",
    );
    expect(workerOrigin("https://elicks21-ib.someone.workers.dev:443")).toBe(
      "https://elicks21-ib.someone.workers.dev",
    );
  });
  it("refuses anything that would widen the CSP or isn't an origin", () => {
    for (const v of [
      undefined,
      "",
      "https://a.dev/path",
      "https://a.dev?x",
      "https://a.dev?",
      "https://a.dev#",
      "https://a.dev/#x",
      "http://a.dev",
      "https://u:p@a.dev",
      "* https:",
      "https://a.dev https://b.dev",
      "javascript:alert(1)", "https://a;script-src", "https://w.example;img-src", "https://a,b.example", "https://a.example'unsafe-inline'", "https://*", "https://*.example", "https://a!.example",
    ]) {
      expect(workerOrigin(v), String(v)).toBeNull();
    }
  });
});
