import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  partialPrefetching: true,
  // 썸네일 최적화(Lighthouse 12/1: 홈 사진이 원본 JPG 그대로·캐시 없음). Vercel이 작은 WebP로 바꾸고 캐시한다.
  // 허용 주소는 lib/thumbnail.ts canOptimizeThumbnail과 같아야 한다. 영상 ID별 파일이라 거의 안 바뀌어서 31일 캐시.
  images: {
    remotePatterns: [
      { protocol: "https", hostname: "*.supabase.co", pathname: "/storage/v1/object/public/thumbnails/**" },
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
