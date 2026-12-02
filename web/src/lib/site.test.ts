import { describe, expect, it } from "vitest";
import { SITE_DESCRIPTION, SITE_TITLE, pageMetadata, resolveSiteUrl } from "./site";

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

describe("pageMetadata", () => {
  it("화면 제목·설명·주소를 공유 미리보기에도 넣는다", () => {
    const m = pageMetadata({ title: "Holiday issue", description: "Cookies", path: "/issue/x" });
    expect(m.alternates.canonical).toBe("/issue/x");
    expect(m.openGraph).toMatchObject({ url: "/issue/x", title: "Holiday issue · Pinch", description: "Cookies", siteName: "Pinch" });
    expect(m.twitter).toMatchObject({ title: "Holiday issue · Pinch", description: "Cookies" });
    expect(m.openGraph.images[0]).toMatchObject({ url: "/opengraph-image", width: 1200, height: 630 });
  });

  it("제목이 없으면(홈) 사이트 기본 제목·설명을 쓴다", () => {
    const m = pageMetadata({ path: "/" });
    expect(m).not.toHaveProperty("title");
    expect(m.openGraph).toMatchObject({ url: "/", title: SITE_TITLE, description: SITE_DESCRIPTION });
  });
});
