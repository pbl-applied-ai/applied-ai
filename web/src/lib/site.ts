// 사이트 주소·소개 문구(SEO). 검색엔진·공유 미리보기·sitemap이 모두 여기서 주소를 읽는다.
// 도메인이 바뀌면 코드는 그대로 두고 배포 환경변수 NEXT_PUBLIC_SITE_URL만 바꾼다.
// 비어 있으면 Vercel 운영 주소(VERCEL_PROJECT_PRODUCTION_URL), 그것도 없으면 로컬 주소를 쓴다.

export const SITE_NAME = "Pinch";
export const SITE_TAGLINE = "Reels to recipes";
export const SITE_TITLE = "Pinch: turn cooking Reels and Shorts into recipes";
export const SITE_DESCRIPTION =
  "Turn an Instagram Reel or YouTube Short into a step-by-step recipe. Amounts the video never said are marked, not made up. Save the recipes you love.";
export const SITE_IMAGE_ALT = "Pinch: turn cooking Reels and Shorts into recipes";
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

// 화면별 메타데이터. openGraph·twitter는 부모(layout)와 얕게 합쳐져서 화면이 안 주면 홈 제목이 그대로 공유된다.
// 그래서 화면마다 제목·설명·주소·이미지를 공유 미리보기에도 같이 넣는다. 하위 화면이 openGraph를 주면
// app/opengraph-image.tsx가 자동으로 안 붙어서 이미지 주소도 직접 넣는다.
const SHARE_IMAGE = { url: "/opengraph-image", width: 1200, height: 630, alt: SITE_IMAGE_ALT };
export function pageMetadata({ title, description, path }: { title?: string; description?: string; path: string }) {
  const shareTitle = title ? `${title} · ${SITE_NAME}` : SITE_TITLE;
  const shareDescription = description ?? SITE_DESCRIPTION;
  return {
    ...(title && { title }),
    ...(description && { description }),
    alternates: { canonical: path },
    openGraph: {
      type: "website" as const,
      siteName: SITE_NAME,
      locale: "en_US",
      url: path,
      title: shareTitle,
      description: shareDescription,
      images: [SHARE_IMAGE],
    },
    twitter: { card: "summary_large_image" as const, title: shareTitle, description: shareDescription, images: [SHARE_IMAGE] },
  };
}
