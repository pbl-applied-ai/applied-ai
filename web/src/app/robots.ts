// robots.txt. 누구나 보는 화면(홈·Convert·특집)만 검색에 열고, 로그인·처리 중·개인 레시피 화면은 막는다.
import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/site";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: ["/auth/", "/login", "/jobs/", "/r/", "/recipes/", "/book", "/settings"],
    },
    sitemap: `${SITE_URL}/sitemap.xml`,
    host: SITE_URL,
  };
}
