import type { NextConfig } from "next";

// 우리 Supabase 프로젝트 주소만 허용한다(#95 리뷰: *.supabase.co면 남의 프로젝트 썸네일도 우리 변환 한도로 바뀐다).
const supabaseHost = (() => {
  try {
    return new URL(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").hostname;
  } catch {
    return null;
  }
})();

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  partialPrefetching: true,
  // 썸네일 최적화(Lighthouse 12/1: 홈 사진이 원본 JPG 그대로·캐시 없음). Vercel이 작은 WebP로 바꾸고 캐시한다.
  // 허용 주소는 lib/thumbnail.ts canOptimizeThumbnail과 같아야 한다. 영상 ID별 파일이라 거의 안 바뀌어서 31일 캐시.
  images: {
    remotePatterns: [
      ...(supabaseHost
        ? [{ protocol: "https" as const, hostname: supabaseHost, pathname: "/storage/v1/object/public/thumbnails/**" }]
        : []),
      { protocol: "https", hostname: "i.ytimg.com", pathname: "/vi/**" },
    ],
    qualities: [75],
    minimumCacheTTL: 2678400,
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
