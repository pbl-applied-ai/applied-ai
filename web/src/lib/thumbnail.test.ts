import { describe, expect, it } from "vitest";
import { canOptimizeThumbnail, resolveThumbnail, thumbnailForSource } from "./thumbnail";

const BASE = "https://proj.supabase.co/";

describe("resolveThumbnail", () => {
  it("prefixes a stored path with the Supabase URL and keeps full links", () => {
    expect(resolveThumbnail("/storage/v1/object/public/thumbnails/instagram/Abc_12.jpg", BASE)).toBe(
      "https://proj.supabase.co/storage/v1/object/public/thumbnails/instagram/Abc_12.jpg",
    );
    expect(resolveThumbnail("https://i.ytimg.com/vi/eR1i6g4zoQ0/hqdefault.jpg", BASE)).toBe("https://i.ytimg.com/vi/eR1i6g4zoQ0/hqdefault.jpg");
    expect(resolveThumbnail(null, BASE)).toBeNull();
  });
});

describe("thumbnailForSource", () => {
  it("builds the same paths as run_thumbnail", () => {
    expect(thumbnailForSource("https://www.instagram.com/reel/DfYi19kRNT0/?igsh=x", BASE)).toBe(
      "https://proj.supabase.co/storage/v1/object/public/thumbnails/instagram/DfYi19kRNT0.jpg",
    );
    expect(thumbnailForSource("upload:cccccccc-0000-0000-0000-000000000002", BASE)).toBe(
      "https://proj.supabase.co/storage/v1/object/public/thumbnails/upload/cccccccc-0000-0000-0000-000000000002.jpg",
    );
    expect(thumbnailForSource("https://www.youtube.com/shorts/eR1i6g4zoQ0", BASE)).toBe("https://i.ytimg.com/vi/eR1i6g4zoQ0/hqdefault.jpg");
    expect(thumbnailForSource("", BASE)).toBeNull();
  });
});

describe("canOptimizeThumbnail", () => {
  it("우리 Supabase 썸네일 버킷과 YouTube 썸네일만 줄여 보낸다", () => {
    expect(canOptimizeThumbnail("https://proj.supabase.co/storage/v1/object/public/thumbnails/instagram/x.jpg", BASE)).toBe(true);
    expect(canOptimizeThumbnail("https://i.ytimg.com/vi/eR1i6g4zoQ0/hqdefault.jpg", BASE)).toBe(true);
  });

  it("남의 Supabase 프로젝트, 주소를 모를 때는 원본 그대로", () => {
    expect(canOptimizeThumbnail("https://other.supabase.co/storage/v1/object/public/thumbnails/instagram/x.jpg", BASE)).toBe(false);
    expect(canOptimizeThumbnail("https://proj.supabase.co/storage/v1/object/public/thumbnails/instagram/x.jpg", "")).toBe(false);
  });

  it("다른 버킷·호스트·http·이상한 값은 원본 그대로", () => {
    expect(canOptimizeThumbnail("https://proj.supabase.co/storage/v1/object/public/uploads/x.mp4", BASE)).toBe(false);
    expect(canOptimizeThumbnail("https://example.com/a.jpg")).toBe(false);
    expect(canOptimizeThumbnail("http://i.ytimg.com/vi/a/hqdefault.jpg")).toBe(false);
    expect(canOptimizeThumbnail("/local.jpg")).toBe(false);
  });
});
