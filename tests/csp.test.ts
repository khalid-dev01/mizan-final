import { describe, expect, it } from "vitest";
import nextConfig from "../next.config.mjs";

async function cspHeader(): Promise<string> {
  const groups = await nextConfig.headers();
  const all = groups.find((group) => group.source === "/:path*");
  expect(all).toBeTruthy();
  const header = all!.headers.find((h) => h.key === "Content-Security-Policy");
  expect(header).toBeTruthy();
  return header!.value;
}

function directive(csp: string, name: string): string[] {
  const part = csp
    .split(";")
    .map((d) => d.trim())
    .find((d) => d === name || d.startsWith(`${name} `));
  expect(part, `missing directive ${name}`).toBeTruthy();
  return part!.split(/\s+/).slice(1);
}

describe("Content-Security-Policy", () => {
  it("allows Frankfurter and Supabase in connect-src", async () => {
    const sources = directive(await cspHeader(), "connect-src");

    expect(sources).toContain("'self'");
    expect(sources).toContain("https://api.frankfurter.dev");
    expect(sources).toContain("https://*.supabase.co");
    expect(sources).toContain("wss://*.supabase.co");
  });

  it("uses no broad wildcards in connect-src", async () => {
    const sources = directive(await cspHeader(), "connect-src");

    expect(sources).not.toContain("*");
    for (const source of sources) {
      expect(source.endsWith("://*")).toBe(false);
      if (source.includes("*")) {
        expect(["https://*.supabase.co", "wss://*.supabase.co"]).toContain(source);
      }
    }
  });

  it("keeps the other directives locked down", async () => {
    const csp = await cspHeader();

    expect(directive(csp, "default-src")).toEqual(["'self'"]);
    expect(directive(csp, "frame-ancestors")).toEqual(["'none'"]);
    expect(directive(csp, "base-uri")).toEqual(["'self'"]);
    expect(directive(csp, "form-action")).toEqual(["'self'"]);
    expect(directive(csp, "img-src")).not.toContain("*");
  });
});
