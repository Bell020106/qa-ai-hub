import fs from "node:fs";
import path from "node:path";
import type { DbShape, Project } from "./types";

// 잡 상태·산출물을 담는 단일 JSON 저장소.
// Next dev 서버는 라우트마다 모듈 인스턴스가 따로 생길 수 있으므로
// 메모리 캐시 없이 매번 디스크에서 읽고, 임시 파일 → rename 으로 원자적으로 쓴다.
// (규모가 커지면 이 파일만 SQLite/Postgres 구현으로 바꾸면 된다.)

export const DATA_DIR = path.join(process.cwd(), "data");
const DB_PATH = path.join(DATA_DIR, "db.json");
export const SCREEN_DIR = path.join(DATA_DIR, "screens");

function read(): DbShape {
  if (!fs.existsSync(DB_PATH)) return { projects: [] };
  return JSON.parse(fs.readFileSync(DB_PATH, "utf8")) as DbShape;
}

function write(db: DbShape) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const tmp = DB_PATH + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(db, null, 2), "utf8");
  fs.renameSync(tmp, DB_PATH);
}

export function listProjects(): Project[] {
  return read().projects.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export function getProject(id: string): Project | undefined {
  return read().projects.find((p) => p.id === id);
}

export function insertProject(p: Project) {
  const db = read();
  db.projects.push(p);
  write(db);
}

export function deleteProject(id: string) {
  const db = read();
  db.projects = db.projects.filter((p) => p.id !== id);
  write(db);
}

/** 읽기-수정-쓰기를 동기적으로 한 번에 처리한다 (단일 프로세스 안에서 경합 없음). */
export function updateProject(id: string, fn: (p: Project) => void, event?: string): Project {
  const db = read();
  const p = db.projects.find((x) => x.id === id);
  if (!p) throw new HttpError(404, "과제를 찾을 수 없습니다.");
  fn(p);
  p.updatedAt = new Date().toISOString();
  if (event) p.events.unshift({ at: p.updatedAt, message: event });
  p.events = p.events.slice(0, 100);
  write(db);
  return p;
}

/** 모든 과제를 훑어 조건에 맞는 첫 항목을 수정한다 (워커가 잡을 가져갈 때 사용). */
export function updateFirst<T>(fn: (p: Project) => T | undefined): T | undefined {
  const db = read();
  for (const p of db.projects) {
    const r = fn(p);
    if (r !== undefined) {
      p.updatedAt = new Date().toISOString();
      write(db);
      return r;
    }
  }
  return undefined;
}

export class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export function uid(prefix: string) {
  return `${prefix}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

export function now() {
  return new Date().toISOString();
}
