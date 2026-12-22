// next build 이후 실행: 독립 실행 서버에 정적 파일을 복사한다.
// (Next.js standalone 출력은 .next/static 과 public 을 포함하지 않는다)
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const standalone = path.join(root, ".next", "standalone");
if (!fs.existsSync(path.join(standalone, "server.js"))) {
  console.error("✗ .next/standalone/server.js 가 없습니다. 먼저 next build 를 실행하세요.");
  process.exit(1);
}

const copy = (from, to) => {
  if (!fs.existsSync(from)) return;
  fs.rmSync(to, { recursive: true, force: true });
  fs.cpSync(from, to, { recursive: true });
  console.log(`✓ ${path.relative(root, from)} → ${path.relative(root, to)}`);
};

copy(path.join(root, ".next", "static"), path.join(standalone, ".next", "static"));
copy(path.join(root, "public"), path.join(standalone, "public"));

// 개발 중 쌓인 데이터가 설치 파일에 섞이지 않도록 제거
for (const leftover of ["data", ".env", ".env.local"]) {
  const p = path.join(standalone, leftover);
  if (fs.existsSync(p)) {
    fs.rmSync(p, { recursive: true, force: true });
    console.log(`✓ 제외: ${leftover}`);
  }
}
console.log("데스크톱 서버 준비 완료");
