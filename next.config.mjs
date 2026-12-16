import path from "node:path";
import { fileURLToPath } from "node:url";

/** @type {import('next').NextConfig} */
const nextConfig = {
  // 상위 폴더의 lockfile 때문에 루트를 잘못 잡지 않도록 고정
  outputFileTracingRoot: path.dirname(fileURLToPath(import.meta.url)),
  // 워커가 쓰는 Playwright는 Next 번들에 넣지 않는다
  serverExternalPackages: ["playwright"],
  // 시연 스크린샷에 개발 배지가 찍히지 않도록
  devIndicators: false,
};

export default nextConfig;
