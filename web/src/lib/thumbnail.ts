// 썸네일 주소. YouTube는 영상 ID로 만들고, Instagram·업로드는 워커가 Supabase Storage 공개 버킷에 저장해 둔
// 파일을 쓴다(11/24 수빈 결정, supabase/migrations/20261125120000_stored_thumbnails.sql).
// 예전 run이나 커버를 못 받은 run은 파일이 없다 → <Thumb>가 이미지가 안 열리면 줄무늬 칸으로 바꾼다.
import { checkShortsUrl, sourceThumbnail } from "./shorts";

const STORAGE_PREFIX = "/storage/v1/object/public/thumbnails/";
const UPLOAD_SOURCE = /^upload:([0-9a-f-]{36})$/;

const hostOf = (value: string | undefined): string | null => {
  try {
    return new URL(value ?? "").hostname;
  } catch {
    return null;
  }
};

/** next/image로 줄여 보낼 수 있는 주소인지. next.config.ts images.remotePatterns와 같은 규칙이다(밖이면 원본 그대로 보여 준다).
 *  Supabase는 우리 프로젝트(NEXT_PUBLIC_SUPABASE_URL) 주소만 된다. */
export function canOptimizeThumbnail(src: string, supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL): boolean {
  let url: URL;
  try {
    url = new URL(src);
  } catch {
    return false;
  }
  if (url.protocol !== "https:") return false;
  const ours = hostOf(supabaseUrl);
  if (ours && url.hostname === ours) return url.pathname.startsWith(STORAGE_PREFIX);
  return url.hostname === "i.ytimg.com" && url.pathname.startsWith("/vi/");
}

/** RPC(run_thumbnail)가 준 값. '/storage/...'로 시작하는 상대 경로면 Supabase 주소를 앞에 붙인다. */
export function resolveThumbnail(value: string | null | undefined, supabaseUrl: string): string | null {
  if (!value) return null;
  return value.startsWith("/") ? `${supabaseUrl.replace(/\/$/, "")}${value}` : value;
}

/** 원본 링크(업로드면 'upload:<id>')로 만든 썸네일 주소. run_thumbnail과 같은 규칙이다. */
export function thumbnailForSource(sourceUrl: string | null | undefined, supabaseUrl: string): string | null {
  if (!sourceUrl) return null;
  const upload = UPLOAD_SOURCE.exec(sourceUrl)?.[1];
  if (upload) return resolveThumbnail(`${STORAGE_PREFIX}upload/${upload}.jpg`, supabaseUrl);
  const check = checkShortsUrl(sourceUrl);
  if (check.ok && check.platform === "instagram") return resolveThumbnail(`${STORAGE_PREFIX}instagram/${check.videoId}.jpg`, supabaseUrl);
  return sourceThumbnail(sourceUrl);
}
