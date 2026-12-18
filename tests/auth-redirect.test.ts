import { describe, expect, it } from "vitest";
import { DEFAULT_NEXT_PATH, sanitizeNextPath } from "../lib/auth-redirect";

describe("sanitizeNextPath — open redirect protection", () => {
  it("accepts relative app paths", () => {
    expect(sanitizeNextPath("/hub")).toBe("/hub");
    expect(sanitizeNextPath("/groups/g_apartment?tab=balances")).toBe("/groups/g_apartment?tab=balances");
    expect(sanitizeNextPath("/auth/update-password")).toBe("/auth/update-password");
  });

  it("rejects absolute and protocol-relative URLs", () => {
    expect(sanitizeNextPath("https://evil.example/phish")).toBe(DEFAULT_NEXT_PATH);
    expect(sanitizeNextPath("http://evil.example")).toBe(DEFAULT_NEXT_PATH);
    expect(sanitizeNextPath("//evil.example")).toBe(DEFAULT_NEXT_PATH);
    expect(sanitizeNextPath("///evil.example")).toBe(DEFAULT_NEXT_PATH);
    expect(sanitizeNextPath("javascript:alert(1)")).toBe(DEFAULT_NEXT_PATH);
    expect(sanitizeNextPath("data:text/html,<script>")).toBe(DEFAULT_NEXT_PATH);
  });

  it("rejects backslashes, encoded slashes and control characters", () => {
    expect(sanitizeNextPath("/\\evil.example")).toBe(DEFAULT_NEXT_PATH);
    expect(sanitizeNextPath("\\\\evil.example")).toBe(DEFAULT_NEXT_PATH);
    expect(sanitizeNextPath("/%2F%2Fevil.example")).toBe(DEFAULT_NEXT_PATH);
    expect(sanitizeNextPath("/%5Cevil.example")).toBe(DEFAULT_NEXT_PATH);
    expect(sanitizeNextPath("/hub\r\nLocation: https://evil.example")).toBe(DEFAULT_NEXT_PATH);
    expect(sanitizeNextPath("/\tevil")).toBe(DEFAULT_NEXT_PATH);
  });

  it("rejects empty, malformed and callback-loop values", () => {
    expect(sanitizeNextPath("")).toBe(DEFAULT_NEXT_PATH);
    expect(sanitizeNextPath("hub")).toBe(DEFAULT_NEXT_PATH);
    expect(sanitizeNextPath(null)).toBe(DEFAULT_NEXT_PATH);
    expect(sanitizeNextPath(undefined)).toBe(DEFAULT_NEXT_PATH);
    expect(sanitizeNextPath("/%E0%A4%A")).toBe(DEFAULT_NEXT_PATH);
    expect(sanitizeNextPath("/auth/callback?next=/hub")).toBe(DEFAULT_NEXT_PATH);
  });
});
