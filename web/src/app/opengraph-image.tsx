// 링크 공유 미리보기 이미지(카톡·X·슬랙 등). 로고 스티커 + 한 줄 소개. 외부 글꼴을 받지 않고 기본 글꼴로 그린다.
import { ImageResponse } from "next/og";
import { SITE_TAGLINE } from "@/lib/site";

export const alt = "Pinch: turn cooking Reels and Shorts into recipes";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function OpengraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          gap: 40,
          background: "#f7f6f2",
          color: "#3b1f1a",
        }}
      >
        <div
          style={{
            display: "flex",
            background: "#ffffff",
            border: "8px solid #3b1f1a",
            borderRadius: 64,
            padding: "16px 72px 36px",
            transform: "rotate(-3deg)",
            fontSize: 180,
            fontWeight: 900,
            color: "#f48fb8",
            letterSpacing: -6,
          }}
        >
          pinch
        </div>
        <div style={{ display: "flex", fontSize: 64, fontWeight: 700 }}>{SITE_TAGLINE}</div>
        <div style={{ display: "flex", fontSize: 32, color: "#7a625c" }}>
          Paste a cooking Reel or Short. Get the recipe.
        </div>
      </div>
    ),
    size,
  );
}
