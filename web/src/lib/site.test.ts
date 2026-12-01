import { describe, expect, it } from "vitest";
import { resolveSiteUrl } from "./site";

describe("resolveSiteUrl", () => {
  it("NEXT_PUBLIC_SITE_URL을 먼저 쓰고 끝 슬래시를 뗀다", () => {
    expect(resolveSiteUrl({ NEXT_PUBLIC_SITE_URL: "https://pinch.example/", VERCEL_PROJECT_PRODUCTION_URL: "a.vercel.app" })).toBe(
      "https://pinch.example",
    );
  });

  it("프로토콜이 없으면 https를 붙인다", () => {
    expect(resolveSiteUrl({ NEXT_PUBLIC_SITE_URL: "pinch.example" })).toBe("https://pinch.example");
  });

  it("비어 있으면 Vercel 운영 주소를 쓴다", () => {
    expect(resolveSiteUrl({ NEXT_PUBLIC_SITE_URL: " ", VERCEL_PROJECT_PRODUCTION_URL: "applied-ai.vercel.app" })).toBe(
      "https://applied-ai.vercel.app",
    );
  });

  it("둘 다 없으면 로컬 주소", () => {
    expect(resolveSiteUrl({})).toBe("http://localhost:3000");
  });
});
