// electron-builder afterPack 훅: Next.js 독립 실행 서버를 resources/server 로 복사한다.
// (extraResources 필터는 node_modules·.next 같은 폴더를 조용히 빼 버리므로 직접 복사)
const fs = require("node:fs");
const path = require("node:path");

exports.default = async function afterPack(context) {
  const from = path.join(__dirname, "..", ".next", "standalone");
  const to = path.join(context.appOutDir, "resources", "server");
  if (!fs.existsSync(path.join(from, "server.js"))) throw new Error("먼저 npm run desktop:prepare 를 실행하세요.");
  fs.rmSync(to, { recursive: true, force: true });
  fs.cpSync(from, to, { recursive: true, dereference: true });
  for (const must of ["server.js", "node_modules/next/package.json", ".next/static", ".next/server"]) {
    if (!fs.existsSync(path.join(to, must))) throw new Error(`서버 복사 누락: ${must}`);
  }
  console.log(`  • 허브 서버 복사 완료 → ${to}`);
};
