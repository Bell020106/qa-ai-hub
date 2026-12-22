import path from "node:path";
import { fileURLToPath } from "node:url";
import { PHASE_DEVELOPMENT_SERVER } from "next/constants.js";

const root = path.dirname(fileURLToPath(import.meta.url));

/** @type {import('next').NextConfig} */
const nextConfig = {
  // 설치형 앱에 넣을 수 있도록 필요한 파일만 모은 독립 실행 서버를 만든다
  output: "standalone",
  // 상위 폴더의 lockfile 때문에 루트를 잘못 잡지 않도록 고정
  outputFileTracingRoot: root,
  // 워커가 쓰는 Playwright는 Next 번들에 넣지 않는다
  serverExternalPackages: ["playwright"],
  // 시연 스크린샷에 개발 배지가 찍히지 않도록
  devIndicators: false,
};

// 개발 서버를 켜 둔 채 설치 파일을 만들어도 서로의 결과물을 덮어쓰지 않게 폴더를 나눈다
export default (phase) => (phase === PHASE_DEVELOPMENT_SERVER ? { ...nextConfig, distDir: ".next-dev" } : nextConfig);
