import { now, uid } from "./db";
import type { Project } from "./types";

/** 기획서부터 TC까지 그대로 두고, 실행 기록과 결함은 비운 새 과제를 만든다. 다음 버전을 시험할 때 쓴다 */
export function copyProject(p: Project, name: string): Project {
  const { runs: _runs, defects: _defects, scan: _scan, ...rest } = structuredClone(p);
  return { ...rest, id: uid("PRJ"), name, createdAt: now(), updatedAt: now(), runs: [], defects: [], events: [{ at: now(), message: `"${p.name}"에서 복제` }] };
}
