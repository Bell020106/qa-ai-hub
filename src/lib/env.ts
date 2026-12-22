import fs from "node:fs";
import path from "node:path";

// AI 키는 프로젝트의 .env.local / .env 파일에 적힌 값만 쓴다.
// 셸이나 다른 도구가 물려준 ANTHROPIC_API_KEY로 의도치 않게 과금되는 일을 막기 위함.
export function projectEnv(name: string): string | undefined {
  // 데스크톱 앱: 사용자 데이터 폴더의 .env / 웹 개발 모드: 프로젝트 폴더의 .env
  const dirs = [process.env.QA_HUB_DATA_DIR, process.cwd()].filter(Boolean) as string[];
  for (const p of dirs.flatMap((d) => [".env.local", ".env"].map((f) => path.join(d, f)))) {
    if (!fs.existsSync(p)) continue;
    for (const line of fs.readFileSync(p, "utf8").split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
      if (m && m[1] === name && m[2]) return m[2].replace(/^["']|["']$/g, "");
    }
  }
  return undefined;
}
