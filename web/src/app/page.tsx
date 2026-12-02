// S6 한 화면 홈 = 첫 화면. 로그인 전·후 같은 홈이고, 링크 입력(S2)이 맨 위에 있다(KAN-56).
// 검색엔진용 앱 정보(JSON-LD, schema.org WebApplication)를 같이 싣는다.
import type { Metadata } from "next";
import { HomeScreen } from "./_components/home-screen";
import { getInitialFeatured } from "@/lib/featured-server";
import { SITE_DESCRIPTION, SITE_NAME, SITE_URL, pageMetadata } from "@/lib/site";

export const metadata: Metadata = pageMetadata({ path: "/" });

const jsonLd = {
  "@context": "https://schema.org",
  "@type": "WebApplication",
  name: SITE_NAME,
  url: SITE_URL,
  description: SITE_DESCRIPTION,
  applicationCategory: "LifestyleApplication",
  operatingSystem: "Web",
  inLanguage: "en",
  offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
};

export default async function Home() {
  // 추천 묶음은 서버에서 몇 분 단위로 캐시해 HTML에 같이 그린다(표지 사진을 일찍 받게)
  const initial = await getInitialFeatured();
  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c") }}
      />
      <HomeScreen initial={initial} />
    </>
  );
}
