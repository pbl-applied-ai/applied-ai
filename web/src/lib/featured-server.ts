// 홈·특집 화면이 처음 그려질 때 쓸 추천 묶음을 서버에서 받는다(#95 후속, LCP).
// 브라우저에서 JS를 받은 뒤 추천을 부르면 표지 사진 주소가 늦게 정해져 사진이 1초쯤 늦게 뜬다.
// 서버에서 받아 HTML에 같이 그리면 브라우저가 처음부터 사진을 받는다.
// 몇 분 단위로 캐시하므로 운영자가 featured_runs를 바꾸면 홈에 몇 분 뒤 반영된다(화면에서 다시 부르진 않는다).
import { cacheLife } from "next/cache";
import { createMockApi } from "./api/mock";
import { createSupabaseApi } from "./api/supabase";
import type { RecommendationGroup } from "./api/types";

export interface InitialFeatured {
  groups: RecommendationGroup[];
  /** 특집 기한(activeUntil) 비교용 시각. 캐시된 시점이라 몇 분 늦을 수 있다. 못 받았으면 null */
  today: string | null;
}

export async function getInitialFeatured(): Promise<InitialFeatured> {
  "use cache";
  cacheLife("minutes");
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  // 목 모드(로컬 개발 기본)는 브라우저 저장소를 쓰니 서버에선 부르지 않고 화면이 직접 받게 둔다
  if (!url || !anonKey) return { groups: [], today: null };
  // 로그인 정보 없이 anon 키로만 부른다(storage: null). 추천은 누구에게나 같다
  const api = createSupabaseApi(createMockApi(), { url, anonKey, recipeBook: false, storage: null });
  try {
    const groups = await api.listRecommendations();
    return { groups, today: new Date().toISOString() };
  } catch {
    return { groups: [], today: null };
  }
}
