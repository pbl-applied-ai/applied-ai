// sitemap.xml. robots.ts에서 열어 둔 공개 화면만 싣는다. 시즌 특집은 content/home.ts의 issue가 있을 때만.
import type { MetadataRoute } from "next";
import { HOME_EDITORIAL } from "@/content/home";
import { SITE_URL } from "@/lib/site";

export default function sitemap(): MetadataRoute.Sitemap {
  const pages: MetadataRoute.Sitemap = [
    { url: SITE_URL, changeFrequency: "weekly", priority: 1 },
    { url: `${SITE_URL}/convert`, changeFrequency: "monthly", priority: 0.8 },
  ];
  const issue = HOME_EDITORIAL.issue;
  if (issue) pages.push({ url: `${SITE_URL}/issue/${issue.slug}`, changeFrequency: "weekly", priority: 0.7 });
  return pages;
}
