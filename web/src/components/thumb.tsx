// 사진 자리. 썸네일 주소가 있으면 보여 주고, 없거나 못 불러오면 줄무늬 회색 상자다.
// Supabase 썸네일 버킷·YouTube 썸네일은 next/image로 화면 크기에 맞춘 WebP를 받는다(Lighthouse 12/1: 원본 JPG가 최대 325KB,
// 캐시 없음). sizes는 화면에 보이는 폭이다. 그 밖의 주소(목 데이터 등)는 원본 그대로 쓴다.
"use client";

import Image from "next/image";
import { useState } from "react";
import { canOptimizeThumbnail } from "@/lib/thumbnail";

export function Thumb({
  src,
  className = "",
  sizes = "448px",
  preload = false,
}: {
  src?: string | null;
  className?: string;
  /** 화면에 보이는 폭(예: "64px"). 기본은 앱 최대 폭 448px */
  sizes?: string;
  /** 첫 화면 맨 위 큰 사진(LCP)이면 true */
  preload?: boolean;
}) {
  const [broken, setBroken] = useState(false);
  if (!src || broken) return <span className={`photo block ${className}`} aria-hidden="true" />;
  if (canOptimizeThumbnail(src)) {
    return (
      <span className={`relative block overflow-hidden bg-subtle ${className}`}>
        <Image
          src={src}
          alt=""
          fill
          sizes={sizes}
          preload={preload}
          loading={preload ? undefined : "lazy"}
          onError={() => setBroken(true)}
          className="object-cover"
        />
      </span>
    );
  }
  return (
    // 허용 목록 밖 주소라 next/image 없이 그대로 쓴다
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} alt="" loading="lazy" onError={() => setBroken(true)} className={`block bg-subtle object-cover ${className}`} />
  );
}
