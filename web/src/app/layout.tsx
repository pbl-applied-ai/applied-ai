import type { Metadata, Viewport } from "next";
import { Bagel_Fat_One, DM_Sans, Noto_Sans_KR } from "next/font/google";
import { SITE_DESCRIPTION, SITE_KEYWORDS, SITE_NAME, SITE_TITLE, SITE_URL } from "@/lib/site";
import "./globals.css";

// Pinch 글꼴: 로고·큰 숫자·스티커 = Bagel Fat One, 나머지 = DM Sans. 한국어 영상 레시피는 Noto Sans KR로 보인다.
const bagel = Bagel_Fat_One({
  variable: "--font-bagel",
  weight: "400",
  subsets: ["latin"],
});

const dmSans = DM_Sans({
  variable: "--font-dm-sans",
  subsets: ["latin"],
});

const notoSansKr = Noto_Sans_KR({
  variable: "--font-noto-sans-kr",
  weight: ["400", "500", "700"],
  subsets: ["latin"],
  preload: false,
});

// SEO 기본값. 주소는 lib/site.ts(NEXT_PUBLIC_SITE_URL)에서 온다. 각 화면은 title만 주면 "… · Pinch"가 된다.
// 검색엔진 소유 확인 값은 배포 환경변수로 넣는다(GOOGLE_SITE_VERIFICATION, BING_SITE_VERIFICATION). 비어 있으면 태그를 안 넣는다.
const bingVerification = process.env.BING_SITE_VERIFICATION;

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  applicationName: SITE_NAME,
  title: { default: SITE_TITLE, template: `%s · ${SITE_NAME}` },
  description: SITE_DESCRIPTION,
  keywords: SITE_KEYWORDS,
  // canonical은 화면마다 따로 준다(여기 두면 모든 화면이 홈을 가리키게 된다)
  openGraph: {
    type: "website",
    siteName: SITE_NAME,
    title: SITE_TITLE,
    description: SITE_DESCRIPTION,
    locale: "en_US",
  },
  twitter: { card: "summary_large_image", title: SITE_TITLE, description: SITE_DESCRIPTION },
  verification: {
    google: process.env.GOOGLE_SITE_VERIFICATION || undefined,
    other: bingVerification ? { "msvalidate.01": bingVerification } : undefined,
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#f7f6f2",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${bagel.variable} ${dmSans.variable} ${notoSansKr.variable} h-full antialiased`}>
      <body className="min-h-full bg-background text-foreground">
        <div className="mx-auto flex min-h-dvh w-full max-w-md flex-col">{children}</div>
      </body>
    </html>
  );
}
