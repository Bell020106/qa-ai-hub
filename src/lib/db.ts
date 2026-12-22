import fs from "node:fs";
import path from "node:path";
import { findSample } from "./samples";
import type { DbShape, Project } from "./types";

// 잡 상태·산출물을 담는 단일 JSON 저장소.
// Next dev 서버는 라우트마다 모듈 인스턴스가 따로 생길 수 있으므로
// 메모리 캐시 없이 매번 디스크에서 읽고, 임시 파일 → rename 으로 원자적으로 쓴다.
// (규모가 커지면 이 파일만 SQLite/Postgres 구현으로 바꾸면 된다.)

// 데스크톱 앱은 QA_HUB_DATA_DIR(사용자 데이터 폴더)을 넘겨준다. 웹 개발 모드는 ./data
export const DATA_DIR = process.env.QA_HUB_DATA_DIR || path.join(process.cwd(), "data");
const DB_PATH = path.join(DATA_DIR, "db.json");
const BACKUP_PATH = path.join(DATA_DIR, "db.backup.json");
/** 사본은 저장할 때 이만큼 지났으면 새로 뜬다 */
const BACKUP_EVERY = 10 * 60 * 1000;
export const SCREEN_DIR = path.join(DATA_DIR, "screens");

function read(): DbShape {
  if (!fs.existsSync(DB_PATH)) return { projects: [] };
  const db = parse(fs.readFileSync(DB_PATH, "utf8")) ?? recover();
  // 분야가 생기기 전에 만든 과제: 샘플이면 그 샘플의 분야, 아니면 일반
  for (const p of db.projects) p.domain ??= findSample(p.spec)?.domain ?? "general";
  return db;
}

function parse(text: string): DbShape | undefined {
  try {
    const db = JSON.parse(text) as DbShape;
    return Array.isArray(db?.projects) ? db : undefined;
  } catch {
    return undefined;
  }
}

/** 데이터 파일이 깨졌으면 지우지 않고 옆에 보관한 뒤, 가장 최근 사본으로 이어 간다 */
function recover(): DbShape {
  const at = now();
  const kept = `db.broken-${at.replace(/[:.]/g, "-")}.json`;
  fs.renameSync(DB_PATH, path.join(DATA_DIR, kept));
  const backup = fs.existsSync(BACKUP_PATH) ? parse(fs.readFileSync(BACKUP_PATH, "utf8")) : undefined;
  const db: DbShape = { projects: backup?.projects ?? [], recovery: { at, kept, ...(backup && { backupAt: fs.statSync(BACKUP_PATH).mtime.toISOString() }) } };
  console.error(`데이터 파일이 깨져 ${backup ? "사본으로 되살렸습니다" : "빈 목록으로 시작합니다"}. 깨진 파일: ${kept}`);
  write(db);
  return db;
}

/**
 * 이름을 바꾸기 전에 내용을 디스크에 확정한다(fsync).
 * 확정하지 않으면 정전·강제 종료 때 이름만 바뀌고 내용은 0으로 채워진 파일이 남는다.
 */
function save(file: string, text: string | Buffer) {
  const tmp = file + ".tmp";
  const fd = fs.openSync(tmp, "w");
  try {
    fs.writeFileSync(fd, text);
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  fs.renameSync(tmp, file);
}

function write(db: DbShape) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const age = fs.existsSync(BACKUP_PATH) ? Date.now() - fs.statSync(BACKUP_PATH).mtimeMs : Infinity;
  if (fs.existsSync(DB_PATH) && (age > BACKUP_EVERY || age < 0)) save(BACKUP_PATH, fs.readFileSync(DB_PATH));
  save(DB_PATH, JSON.stringify(db, null, 2));
}

export const getRecovery = () => read().recovery ?? null;

export function clearRecovery() {
  const db = read();
  if (!db.recovery) return;
  delete db.recovery;
  write(db);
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
  const runs = db.projects.find((p) => p.id === id)?.runs ?? [];
  db.projects = db.projects.filter((p) => p.id !== id);
  write(db);
  // 실행 화면 사진도 함께 지운다
  for (const r of [...runs, { id }]) if (/^[\w-]+$/.test(r.id)) fs.rmSync(path.join(SCREEN_DIR, r.id), { recursive: true, force: true });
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

/** 기다리는 자동 실행 가운데 가장 먼저 요청한 것 */
export const oldestQueued = (p: Project) => p.runs.filter((r) => r.kind !== "manual" && r.status === "queued").sort((a, b) => a.createdAt.localeCompare(b.createdAt))[0];

/** 모든 과제를 훑어 조건에 맞는 첫 항목을 수정한다 (워커가 잡을 가져갈 때 사용). */
export function updateFirst<T>(fn: (p: Project) => T | undefined, waitingSince: (p: Project) => string | undefined): T | undefined {
  const db = read();
  // 먼저 요청한 것부터. 과제 순서대로 훑으면 나중에 만든 과제의 작업이 계속 밀린다
  const line = db.projects.map((p) => ({ p, at: waitingSince(p) })).filter((x): x is { p: Project; at: string } => !!x.at).sort((a, b) => a.at.localeCompare(b.at));
  for (const { p } of line) {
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
  constructor(public status: number, message: string, public code?: "stale" | "conflict") {
    super(message);
  }
}

export function uid(prefix: string) {
  return `${prefix}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

export function now() {
  return new Date().toISOString();
}
