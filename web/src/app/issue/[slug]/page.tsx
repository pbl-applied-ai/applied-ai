// 시즌 특집 페이지(Open the issue, docs/screen-data.md H). 호 표지, 커버 스토리, 나머지 레시피, 인용구 한 줄.
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { HOME_EDITORIAL } from "@/content/home";
import { getInitialFeatured } from "@/lib/featured-server";
import { pageMetadata } from "@/lib/site";
import { IssueScreen } from "./issue-screen";

// 검색·공유용 제목. 특집은 한 번에 한 호만 열려 있어서(content/home.ts) params 없이 지금 호를 쓴다.
// params를 읽으면 Cache Components에서 메타데이터가 요청 시점으로 밀린다.
const issue = HOME_EDITORIAL.issue;
export const metadata: Metadata = issue
  ? pageMetadata({ title: issue.title, description: issue.dek, path: `/issue/${issue.slug}` })
  : { robots: { index: false } };

// 지금 호를 빌드 때 미리 그려서 제목·설명 태그가 <head>에 바로 들어가게 한다(검색엔진·공유 미리보기용)
export function generateStaticParams() {
  return [{ slug: issue?.slug ?? "none" }];
}

export default async function IssuePage() {
  // 추천 묶음을 서버에서 받아 표지 사진이 HTML에 같이 실리게 한다(홈과 같은 캐시)
  const initial = await getInitialFeatured();
  return (
    <main className="flex flex-1 flex-col">
      <header className="flex items-center gap-1 px-2 py-3">
        <Link href="/" aria-label="Back to home" className="flex size-11 items-center justify-center">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
            <path d="M15 6l-6 6 6 6" />
          </svg>
        </Link>
      </header>
      <Suspense fallback={<div className="flex-1" />}>
        <IssueScreen initialGroups={initial.groups} />
      </Suspense>
    </main>
  );
}
