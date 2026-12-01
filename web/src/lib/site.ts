// 사이트 주소·소개 문구(SEO). 검색엔진·공유 미리보기·sitemap이 모두 여기서 주소를 읽는다.
// 도메인이 바뀌면 코드는 그대로 두고 배포 환경변수 NEXT_PUBLIC_SITE_URL만 바꾼다.
// 비어 있으면 Vercel 운영 주소(VERCEL_PROJECT_PRODUCTION_URL), 그것도 없으면 로컬 주소를 쓴다.

export const SITE_NAME = "Pinch";
export const SITE_TAGLINE = "Reels to recipes";
export const SITE_TITLE = "Pinch: turn cooking Reels and Shorts into recipes";
export const SITE_DESCRIPTION =
  "Paste an Instagram Reel or YouTube Short and get a step-by-step recipe with ingredients and amounts. Save the cooking videos you love to your own recipe book.";
export const SITE_KEYWORDS = [
  "reel to recipe",
  "reels to recipes",
  "instagram reel recipe",
  "youtube shorts recipe",
  "save recipes from instagram",
  "cooking video to recipe",
  "recipe from video",
  "recipe book app",
];

type Env = Record<string, string | undefined>;

export function resolveSiteUrl(env: Env): string {
  const explicit = env.NEXT_PUBLIC_SITE_URL?.trim();
  if (explicit) return stripSlash(explicit.includes("://") ? explicit : `https://${explicit}`);
  const vercel = env.VERCEL_PROJECT_PRODUCTION_URL?.trim();
  if (vercel) return stripSlash(`https://${vercel}`);
  return "http://localhost:3000";
}

function stripSlash(url: string): string {
  return url.replace(/\/+$/, "");
}

// process.env.X를 글자 그대로 써야 빌드 때 값이 박힌다(객체째 넘기면 런타임 값만 본다)
export const SITE_URL = resolveSiteUrl({
  NEXT_PUBLIC_SITE_URL: process.env.NEXT_PUBLIC_SITE_URL,
  VERCEL_PROJECT_PRODUCTION_URL: process.env.VERCEL_PROJECT_PRODUCTION_URL,
});
