// ─────────────────────────────────────────────────────────────
// 기획서 파일 읽기 (브라우저에서만 동작, 파일은 서버로 올리지 않고 글자만 꺼낸다)
// .docx·.hwpx → 제목·목록·표를 마크다운으로, .xlsx·.csv → 표로, .pptx → 슬라이드마다 제목·설명·표로, .txt/.md → UTF-8 또는 한글 윈도우(CP949)
// ─────────────────────────────────────────────────────────────

export const SPEC_FILES = ".docx,.hwpx,.pptx,.xlsx,.txt,.md,.markdown,.csv,.tsv";
const MAX = 20 * 1024 * 1024;

export async function readSpecFile(file: File): Promise<string> {
  const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
  if (file.size > MAX) throw new Error("20MB보다 큰 파일은 읽을 수 없습니다.");
  if (ext === "hwp") throw new Error(".hwp 파일은 바로 읽을 수 없습니다. 한글에서 [다른 이름으로 저장하기]를 눌러 파일 형식을 한글 표준 문서(.hwpx)로 저장해서 불러오거나 내용을 복사해 붙여 넣어 주세요.");
  if (["pdf", "doc", "ppt", "xls"].includes(ext))
    throw new Error(`.${ext} 파일은 바로 읽을 수 없습니다. ${ext === "xls" ? "엑셀(.xlsx)" : ext === "ppt" ? "파워포인트(.pptx)" : "워드(.docx)"}로 저장해서 불러오거나 내용을 복사해 붙여 넣어 주세요.`);
  const buf = await file.arrayBuffer();
  const text = ext === "docx" ? await readDocx(buf)
    : ext === "hwpx" ? await readHwpx(buf)
    : ext === "pptx" ? await readPptx(buf)
    : ext === "xlsx" ? (await readXlsx(buf)).map((s, _, all) => (all.length > 1 ? `## ${s.name}\n` : "") + rowsToText(s.rows)).join("\n\n")
    : ext === "csv" || ext === "tsv" ? rowsToText(parseCsv(decode(buf))) : decode(buf);
  if (/\u0000/.test(text)) throw new Error("글자로 된 파일이 아닙니다. .docx, .hwpx, .pptx, .xlsx, .txt, .md 파일을 골라 주세요.");
  if (!text.trim()) throw new Error("파일에서 글자를 찾지 못했습니다. 그림으로 된 문서라면 내용을 직접 입력해 주세요.");
  return text.trim();
}

function decode(buf: ArrayBuffer) {
  const head = new Uint8Array(buf.slice(0, 2));
  if (head[0] === 0xff && head[1] === 0xfe) return new TextDecoder("utf-16le").decode(buf);
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(buf);
  } catch {
    return new TextDecoder("euc-kr").decode(buf); // 메모장 ANSI, 엑셀 CSV
  }
}

/** 따옴표 안의 쉼표·줄바꿈은 내용으로 본다. 엑셀이 지역 설정에 따라 쓰는 탭·세미콜론도 읽는다. */
export function parseCsv(text: string): string[][] {
  const src = text.replace(/^\uFEFF/, "");
  const first = src.split("\n")[0];
  const sep = ["\t", ";", ","].reduce((a, b) => (first.split(b).length >= first.split(a).length ? b : a));
  const rows: string[][] = [[""]];
  let quoted = false;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    const row = rows[rows.length - 1];
    if (c === '"') {
      if (quoted && src[i + 1] === '"') { row[row.length - 1] += '"'; i++; }
      else if (quoted || !row[row.length - 1]) quoted = !quoted;
      else row[row.length - 1] += c;
    } else if (c === sep && !quoted) row.push("");
    else if (c === "\n" && !quoted) rows.push([""]);
    else if (c !== "\r") row[row.length - 1] += c;
  }
  return rows.map((x) => x.map((c) => c.trim())).filter((x) => x.some(Boolean));
}

/** 표를 기획서 글로 바꾼다. 한 칸만 찬 줄은 문장, 두 칸 이상 이어지면 첫 줄을 열 이름으로 하는 표 */
function rowsToText(rows: string[][]) {
  const used = (rows[0] ?? []).map((_, i) => rows.some((r) => r[i]));
  const out: string[] = [];
  let inTable = false;
  for (const r of rows) {
    const cells = r.map((c) => c.replace(/\s*\n\s*/g, " ").replace(/\|/g, "/"));
    if (cells.filter(Boolean).length < 2 && !inTable) { out.push(cells.find(Boolean) ?? ""); continue; }
    const line = cells.filter((_, i) => used[i]);
    out.push(`| ${line.join(" | ")} |`);
    if (!inTable) out.push(`|${line.map(() => "---|").join("")}`);
    inTable = true;
  }
  return out.join("\n");
}

/** 엑셀·CSV의 표 하나. 시트가 여럿이면 찾는 열이 있는 시트를 고른다. 팀원이 맨 위에 넣은 제목 줄은 건너뛰고, 몇 줄 건너뛰었는지 적어 둔다 */
export type Table = string[][] & { skipped?: number };
const headAt = (rows: string[][], want: string) => rows.slice(0, 10).findIndex((r) => r.some((h) => h.trim() === want));
const fromHead = (rows: string[][], want: string): Table => { const n = Math.max(0, headAt(rows, want)); return Object.assign(rows.slice(n), { skipped: n }); };
export async function readTable(file: File, want: string): Promise<Table> {
  const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
  if (file.size > MAX) throw new Error("20MB보다 큰 파일은 읽을 수 없습니다.");
  if (ext === "xlsx") {
    const sheets = await readXlsx(await file.arrayBuffer());
    return fromHead((sheets.find((s) => headAt(s.rows, want) >= 0) ?? sheets[0])?.rows ?? [], want);
  }
  if (["csv", "tsv", "txt"].includes(ext)) return fromHead(parseCsv(decode(await file.arrayBuffer())), want);
  throw new Error("엑셀(.xlsx)이나 CSV 파일을 골라 주세요.");
}

// ── .docx (ZIP 안의 word/document.xml) ───────────────────────

async function unzip(buf: ArrayBuffer, names: RegExp) {
  const v = new DataView(buf);
  let end = buf.byteLength - 22;
  while (end >= 0 && v.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw new Error("파일이 손상되었거나 암호가 걸려 있어 읽을 수 없습니다.");
  const found: Record<string, string> = {};
  let at = v.getUint32(end + 16, true);
  for (let n = v.getUint16(end + 10, true); n > 0; n--) {
    const [method, size, nameLen, extra, comment, local] = [v.getUint16(at + 10, true), v.getUint32(at + 20, true), v.getUint16(at + 28, true), v.getUint16(at + 30, true), v.getUint16(at + 32, true), v.getUint32(at + 42, true)];
    const name = new TextDecoder().decode(new Uint8Array(buf, at + 46, nameLen));
    if (names.test(name)) {
      const start = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true);
      const data = new Blob([new Uint8Array(buf, start, size)]);
      found[name] = await new Response(method === 0 ? data : data.stream().pipeThrough(new DecompressionStream("deflate-raw"))).text();
    }
    at += 46 + nameLen + extra + comment;
  }
  return found;
}

const xml = (s?: string) => (s ? new DOMParser().parseFromString(s, "application/xml") : null);
const kids = (e: Element, tag: string) => [...e.children].filter((c) => c.localName === tag);
const attr = (e: Element | undefined, name: string) => e?.getAttribute(`w:${name}`) ?? undefined;
const off = (e: Element | undefined) => ["0", "false", "none"].includes(attr(e, "val") ?? "");

async function readDocx(buf: ArrayBuffer) {
  const files = await unzip(buf, /^word\/(document|styles)\.xml$/);
  if (!files["word/document.xml"]) throw new Error("워드(.docx) 문서가 아닙니다.");
  const body = [...xml(files["word/document.xml"])!.getElementsByTagName("*")].find((e) => e.localName === "body");
  if (!body) throw new Error("워드 문서의 본문을 찾지 못했습니다.");

  // 한글 워드의 제목 스타일은 id가 "1", 이름이 "heading 1"이다
  const heading: Record<string, number> = {};
  const listStyle = new Set<string>();
  for (const s of xml(files["word/styles.xml"])?.getElementsByTagName("w:style") ?? []) {
    const id = attr(s, "styleId") ?? "";
    const name = attr(kids(s, "name")[0], "val") ?? "";
    const level = /^(?:heading|제목) ?(\d)$/i.exec(name)?.[1] ?? (/^title$/i.test(name) ? "1" : "");
    if (level) heading[id] = Number(level);
    if (s.getElementsByTagName("w:numPr").length) listStyle.add(id);
  }

  /** 취소선·변경 추적으로 지운 글자는 뺀다 */
  const textOf = (p: Element): string => {
    let out = "";
    const walk = (e: Element) => {
      if (["del", "moveFrom", "pPr", "instrText", "Fallback", "txbxContent"].includes(e.localName)) return;
      if (e.localName === "r") {
        const pr = kids(e, "rPr")[0];
        const struck = pr && [...kids(pr, "strike"), ...kids(pr, "dstrike"), ...kids(pr, "vanish")].some((x) => !off(x));
        if (struck) return;
      }
      if (e.localName === "t") out += e.textContent ?? "";
      else if (e.localName === "tab") out += " ";
      else if (e.localName === "br" || e.localName === "cr") out += "\n";
      else for (const c of e.children) walk(c);
    };
    walk(p);
    return out.replace(/\u00a0/g, " ").trim();
  };

  const lines: string[] = [];
  const block = (e: Element) => {
    if (e.localName === "p") {
      const text = textOf(e);
      if (!text) return;
      const pr = kids(e, "pPr")[0];
      const style = attr(pr && kids(pr, "pStyle")[0], "val") ?? "";
      const num = pr && kids(pr, "numPr")[0];
      if (heading[style]) return void lines.push(`${"#".repeat(heading[style])} ${text.replace(/\n/g, " ")}`);
      const listed = num ? attr(kids(num, "numId")[0], "val") !== "0" : listStyle.has(style);
      const depth = Number(attr(num && kids(num, "ilvl")[0], "val") ?? 0);
      // 이미 "1." 같은 번호를 직접 쳐 넣은 줄에는 덧붙이지 않는다
      lines.push(...text.split("\n").map((t, i) => (listed ? "  ".repeat(depth) + (i ? "  " : "- ") : "") + t.trim()));
    } else if (e.localName === "tbl") {
      // 가로로 합친 칸은 빈칸으로 자리를 맞추고, 세로로 합친 칸은 위의 값을 잇는다
      const rows: string[][] = [];
      for (const r of kids(e, "tr")) {
        const above = rows.at(-1);
        const cells: string[] = [];
        for (const c of kids(r, "tc")) {
          const pr = kids(c, "tcPr")[0];
          const merge = pr && kids(pr, "vMerge")[0];
          const text = [...c.getElementsByTagName("w:p")].map(textOf).filter(Boolean).join(" ").replace(/\n/g, " ").replace(/\|/g, "/");
          cells.push(merge && attr(merge, "val") !== "restart" ? above?.[cells.length] ?? "" : text);
          for (let n = Number(attr(pr && kids(pr, "gridSpan")[0], "val") ?? 1); n > 1; n--) cells.push("");
        }
        rows.push(cells);
      }
      // 한 칸짜리 표는 글상자처럼 쓴 것이므로 안의 문단을 그대로 읽는다
      if (rows.every((r) => r.filter(Boolean).length < 2)) return void kids(e, "tr").forEach((r) => kids(r, "tc").forEach((c) => [...c.children].forEach(block)));
      rows.forEach((r, i) => {
        lines.push(`| ${r.join(" | ")} |`);
        if (!i) lines.push(`|${r.map(() => "---|").join("")}`);
      });
      lines.push("");
    } else if (["sdt", "sdtContent", "ins", "customXml"].includes(e.localName)) [...e.children].forEach(block);
  };
  [...body.children].forEach(block);
  return lines.join("\n");
}

// ── .hwpx (한글 표준 문서 OWPML: ZIP 안의 Contents/section*.xml) ──

/** 한글은 취소선이 없을 때도 shape="3D"로 저장하는 일이 많아, 실제 선 모양만 취소선으로 본다 */
const STRUCK = /^(SOLID|DOT|DASH|DASH_DOT|DASH_DOT_DOT|LONG_DASH|CIRCLE|DOUBLE_SLIM|SLIM_THICK|THICK_SLIM|SLIM_THICK_SLIM|WAVE|DOUBLEWAVE)$/;

async function readHwpx(buf: ArrayBuffer) {
  const files = await unzip(buf, /^Contents\/(header|section\d+)\.xml$|^META-INF\/manifest\.xml$/);
  if (/encryption-data/.test(files["META-INF/manifest.xml"] ?? "")) throw new Error("암호가 걸린 한글 문서입니다. 한글에서 암호를 풀고 저장해서 불러와 주세요.");
  const sections = Object.keys(files).filter((n) => /section/.test(n)).sort((a, b) => Number(a.replace(/\D/g, "")) - Number(b.replace(/\D/g, "")));
  if (!sections.length) throw new Error("한글(.hwpx) 문서가 아닙니다.");
  const all = (e: Element | Document | null, tag: string) => (e ? [...e.getElementsByTagName("*")].filter((x) => x.localName === tag) : []);
  const head = xml(files["Contents/header.xml"]);
  const struck = new Set(all(head, "charPr").filter((c) => STRUCK.test(kids(c, "strikeout")[0]?.getAttribute("shape") ?? "")).map((c) => c.getAttribute("id")));
  const shapes = Object.fromEntries(all(head, "paraPr").map((x) => {
    const h = all(x, "heading")[0];
    return [x.getAttribute("id"), { type: h?.getAttribute("type") ?? "NONE", level: Number(h?.getAttribute("level") ?? 0) }];
  }));

  const lines: string[] = [];
  let deleted = false; // 변경 추적으로 지운 구간은 문단을 넘어 이어질 수 있다
  const textOf = (t: Element) => {
    let out = "";
    for (const n of t.childNodes) {
      const tag = (n as Element).localName;
      if (tag === "deleteBegin") deleted = true;
      else if (tag === "deleteEnd") deleted = false;
      else if (deleted) continue;
      else if (n.nodeType === 3) out += n.textContent ?? "";
      else if (tag === "lineBreak") out += "\n";
      else if (tag === "tab" || tag === "nbSpace" || tag === "fwSpace") out += " ";
      else if (tag === "hypen") out += "-";
    }
    return out;
  };
  /** 문단 하나. 글자 사이에 놓인 표와 글상자는 그 문단 다음에 적는다 */
  const para = (p: Element, into: string[]) => {
    let text = "";
    const after: string[] = [];
    for (const run of kids(p, "run")) {
      const cut = struck.has(run.getAttribute("charPrIDRef"));
      for (const c of run.children) {
        if (c.localName === "t") { const s = textOf(c); if (!cut) text += s; }
        else if (c.localName === "tbl") table(c, after);
        // 머리말·꼬리말·각주·숨은 설명은 ctrl 안에 있어 읽지 않는다
        else if (c.localName !== "ctrl") all(c, "drawText").forEach((d) => kids(d, "subList").forEach((s) => kids(s, "p").forEach((x) => para(x, after))));
      }
    }
    text = text.replace(/[\u00a0\u3000]/g, " ").trim();
    if (text) {
      const { type, level } = shapes[p.getAttribute("paraPrIDRef") ?? ""] ?? { type: "NONE", level: 0 };
      const rows = text.split("\n").map((x) => x.trim()).filter(Boolean);
      // 개요 번호는 제목에도 문장에도 쓴다. 짧고 문장이 아니면 제목이다
      if (type === "OUTLINE" && rows.length === 1 && text.length <= 40 && !RULE_END.test(text)) into.push(`${"#".repeat(Math.min(level + 2, 6))} ${text}`);
      else into.push(...rows.map((t, i) => (type === "NONE" ? "" : "  ".repeat(type === "OUTLINE" ? 0 : level) + (i ? "  " : "- ")) + t));
    }
    into.push(...after);
  };
  /** 합친 칸은 왼쪽 위 칸만 적혀 있다. 가로로 합친 자리는 비우고, 세로로 합친 자리는 위의 값을 잇는다 */
  const table = (t: Element, into: string[]) => {
    const cells = kids(t, "tr").flatMap((r) => kids(r, "tc"));
    const paras = (c: Element) => kids(c, "subList").flatMap((s) => kids(s, "p"));
    // 한 칸짜리 표는 제목 상자나 글상자로 쓴 것이다
    if (cells.length < 2) return void cells.forEach((c) => paras(c).forEach((p) => para(p, into)));
    const grid: string[][] = [];
    for (const c of cells) {
      const n = (tag: string, name: string, or: number) => Number(kids(c, tag)[0]?.getAttribute(name) ?? or);
      const [row, col] = [n("cellAddr", "rowAddr", 0), n("cellAddr", "colAddr", 0)];
      const inside: string[] = [];
      paras(c).forEach((p) => para(p, inside));
      const text = inside.map((x) => x.replace(/^\s*(?:#+|-)\s+/, "")).join(" ").replace(/\|/g, "/");
      for (let i = 0; i < n("cellSpan", "rowSpan", 1); i++) (grid[row + i] ??= [])[col] = text;
    }
    const width = Math.max(...grid.map((r) => r?.length ?? 0), Number(t.getAttribute("colCnt") ?? 0));
    const rows = Array.from(grid, (r) => Array.from({ length: width }, (_, i) => r?.[i] ?? "")).filter((r) => r.some(Boolean));
    rows.forEach((r, i) => {
      into.push(`| ${r.join(" | ")} |`);
      if (!i) into.push(`|${r.map(() => "---|").join("")}`);
    });
    into.push("");
  };
  for (const n of sections) for (const p of kids(xml(files[n])!.documentElement, "p")) para(p, lines);
  return lines.join("\n");
}

// ── .pptx ────────────────────────────────────────────────────

const RULE_END = /(다|요|함|됨|가능|불가|필수|금지|이상|이하|이내|까지|미만|초과)\.?$/;

/** 슬라이드마다 제목 → 설명과 표 → 화면 그림에 적힌 짧은 글 순서로 적는다. 숨긴 슬라이드와 발표자 메모는 뺀다. */
async function readPptx(buf: ArrayBuffer) {
  const files = await unzip(buf, /^ppt\/(presentation|slides\/slide\d+)\.xml$|^ppt\/_rels\/presentation\.xml\.rels$/);
  const book = xml(files["ppt/presentation.xml"]);
  if (!book) throw new Error("파워포인트(.pptx) 문서가 아닙니다.");
  const find = (e: Element | Document, tag: string) => [...e.getElementsByTagName("*")].filter((x) => x.localName === tag);
  const rels = Object.fromEntries(find(xml(files["ppt/_rels/presentation.xml.rels"])!, "Relationship").map((r) => [r.getAttribute("Id"), r.getAttribute("Target")!.replace(/^\/?(ppt\/)?/, "")]));

  /** 취소선으로 지운 글자와 쪽 번호·날짜는 뺀다 */
  const paraText = (p: Element) =>
    [...p.children].map((c) => {
      if (c.localName === "br") return " ";
      if (c.localName === "fld" && /slidenum|datetime/.test(c.getAttribute("type") ?? "")) return "";
      if (c.localName !== "r" && c.localName !== "fld") return "";
      const strike = kids(c, "rPr")[0]?.getAttribute("strike");
      return strike && strike !== "noStrike" ? "" : kids(c, "t")[0]?.textContent ?? "";
    }).join("").replace(/[\u00a0\u000b\s]+/g, " ").trim();
  const paras = (e: Element) => find(e, "p").map((p) => ({ text: paraText(p), depth: Number(kids(p, "pPr")[0]?.getAttribute("lvl") ?? 0) })).filter((x) => x.text);

  type Item = { y: number; x: number; lines: string[] };
  const out: string[] = [];
  let last = "";
  find(book, "sldId").forEach((s, no) => {
    const slide = xml(files[`ppt/${rels[s.getAttribute("r:id") ?? ""]}`]);
    if (!slide || slide.documentElement.getAttribute("show") === "0") return;
    let title = "";
    const items: Item[] = [];
    const labels: string[] = [];
    let y = 0;
    const visit = (e: Element, group?: { x: number; y: number }) => {
      if (e.localName === "AlternateContent") return void (e.children[0] && [...e.children[0].children].forEach((c) => visit(c, group)));
      if (!["sp", "grpSp", "graphicFrame"].includes(e.localName)) return;
      const place = find(e, "off")[0];
      const at = group ?? (place ? { x: Number(place.getAttribute("x")), y: Number(place.getAttribute("y")) } : { x: 0, y });
      y = at.y;
      if (e.localName === "grpSp") return void [...e.children].forEach((c) => visit(c, at));
      const kind = find(e, "ph")[0]?.getAttribute("type") ?? (find(e, "ph").length ? "body" : "");
      if (["ftr", "sldNum", "dt", "hdr"].includes(kind)) return;
      const table = find(e, "tbl")[0];
      if (table) {
        const rows: string[][] = [];
        for (const r of kids(table, "tr")) {
          const above = rows.at(-1);
          rows.push(kids(r, "tc").map((c, i) => (c.getAttribute("vMerge") === "1" ? above?.[i] ?? "" : c.getAttribute("hMerge") === "1" ? "" : paras(c).map((x) => x.text).join(" "))));
        }
        const text = rowsToText(rows.filter((r) => r.some(Boolean)));
        if (text) items.push({ ...at, lines: [text, ""] });
        return;
      }
      const list = paras(e);
      if (!list.length) return;
      if (kind === "title" || kind === "ctrTitle") return void (title = list.map((x) => x.text).join(" "));
      const one = list.map((x) => x.text).join(" ");
      if (/^[\d①-⑳.\s]+$/.test(one)) return; // 화면 그림에 붙인 번호표
      // 버튼·칸 이름처럼 화면 그림에 적힌 짧은 글은 요구사항이 아니다
      if (kind !== "body" && one.length <= 15 && !RULE_END.test(one)) return void labels.push(one);
      items.push({ ...at, lines: list.map((x) => (/^(\(?\d+[.)]|[-*•·①-⑳])\s*/.test(x.text) ? "" : "- ").replace(/^/, "  ".repeat(x.depth)) + x.text) });
    };
    const tree = find(slide, "spTree")[0];
    if (tree) [...tree.children].forEach((c) => visit(c));
    if (!title && !items.length && !labels.length) return;
    // 이어지는 슬라이드가 같은 제목이면 되풀이하지 않는다. 화면 글을 적은 뒤에는 다시 제목이 있어야 다음 내용과 섞이지 않는다.
    const name = title || `${no + 1}번 슬라이드`;
    if (name !== last) out.push("", `${out.length ? "##" : "#"} ${name}`);
    last = labels.length ? "" : name;
    const row = (v: number) => Math.round(v / 180000); // 0.5cm 안의 차이는 같은 줄로 본다
    items.sort((a, b) => row(a.y) - row(b.y) || a.x - b.x).forEach((x) => out.push(...x.lines));
    if (labels.length) out.push("### 화면", [...new Set(labels)].join(" · "));
  });
  return out.join("\n").replace(/\n{3,}/g, "\n\n");
}

// ── .xlsx ────────────────────────────────────────────────────

const colOf = (ref: string) => [...ref.replace(/\d/g, "")].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1;
const rowOf = (ref: string) => Number(ref.replace(/\D/g, "")) - 1;
/** 서식 있는 글자 조각을 잇는다. 취소선 조각과 한자 윗주(rPh)는 뺀다. */
const richText = (e: Element): string =>
  [...e.children].map((c) => (c.localName === "t" ? c.textContent ?? "" : c.localName === "r" && !c.getElementsByTagName("strike").length ? richText(c) : "")).join("");

/** 0.25 → "06:00", 45000.25 → "2023-03-15 06:00" */
function dateCell(v: number, date: boolean, time: boolean, elapsed: boolean) {
  const mins = Math.round(v * 1440);
  const [h, m] = [Math.floor(mins / 60), mins % 60];
  const clock = `${String(elapsed ? h : h % 24).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
  if (!date) return clock;
  const day = new Date((Math.floor(mins / 1440) - 25569) * 86400000).toISOString().slice(0, 10);
  return time && mins % 1440 ? `${day} ${clock}` : day;
}

/** 0"℃", #,##0"원"처럼 서식에만 있는 단위와 자릿점을 붙인다 */
function numberCell(v: string, code: string, comma: boolean) {
  const n = Number(Number(v).toPrecision(12)); // 0.30000000000000004
  if (!Number.isFinite(n)) return v;
  const parts = code.split(";")[0].replace(/\[\$([^\]-]*)[^\]]*\]/g, '"$1"').replace(/\[[^\]]*\]|[_*]./g, "").replace(/\\(.)/g, '"$1"').match(/^(.*?)(General|[#0?][#0?,.]*)(.*)$/i);
  const lit = (s = "") => s.replace(/"/g, "").trim();
  if (parts && /[#0?]|E[+-]/.test(parts[3].replace(/"[^"]*"/g, ""))) return String(n); // 0000-0000, 지수
  const text = comma || (parts && /,/.test(parts[2])) ? n.toLocaleString("ko-KR", { maximumFractionDigits: 6 }) : String(n);
  return parts ? `${lit(parts[1])}${text}${lit(parts[3])}` : text;
}

async function readXlsx(buf: ArrayBuffer): Promise<{ name: string; rows: string[][] }[]> {
  const files = await unzip(buf, /^xl\/(workbook|sharedStrings|styles)\.xml$|^xl\/_rels\/workbook\.xml\.rels$|^xl\/worksheets\/[^/]+\.xml$/);
  // 닷넷으로 만든 엑셀은 태그마다 앞에 이름을 붙인다: <x:sheet>
  for (const k in files) files[k] = files[k].replace(/(<\/?)(?!mc:|r:)[a-z]\w*:(?=[a-zA-Z])/g, "$1");
  const book = xml(files["xl/workbook.xml"]);
  if (!book) throw new Error("엑셀(.xlsx) 문서가 아닙니다.");
  const shared = [...(xml(files["xl/sharedStrings.xml"])?.getElementsByTagName("si") ?? [])].map(richText);
  const rels = Object.fromEntries([...(xml(files["xl/_rels/workbook.xml.rels"])?.getElementsByTagName("Relationship") ?? [])].map((r) => [r.getAttribute("Id"), r.getAttribute("Target")!.replace(/^\/?(xl\/)?/, "")]));

  // 셀에는 0.9만 있고 "90%"는 서식에 있으므로 백분율·날짜·취소선 서식을 함께 읽는다
  const styles = xml(files["xl/styles.xml"]);
  const formats = Object.fromEntries([...(styles?.getElementsByTagName("numFmt") ?? [])].map((f) => [f.getAttribute("numFmtId"), f.getAttribute("formatCode") ?? ""]));
  const fonts = [...(styles?.getElementsByTagName("fonts")[0]?.children ?? [])].map((f) => f.getElementsByTagName("strike").length > 0);
  const looks = [...(styles?.getElementsByTagName("cellXfs")[0]?.children ?? [])].map((x) => {
    const id = Number(x.getAttribute("numFmtId"));
    const raw = formats[id] ?? "";
    const elapsed = id === 46 || /\[h+\]/i.test(raw);
    const code = raw.replace(/General/gi, "").replace(/"[^"]*"|\[[^\]]*\]/g, "");
    return { raw, elapsed, comma: id === 3 || id === 4 || (id >= 37 && id <= 44), time: elapsed || (id >= 18 && id <= 22) || /h/i.test(code), percent: id === 9 || id === 10 || /%/.test(code), date: (id >= 14 && id <= 17) || id === 22 || /[yd]/i.test(code), struck: fonts[Number(x.getAttribute("fontId"))] };
  });

  return [...book.getElementsByTagName("sheet")].flatMap((s) => {
    const sheet = xml(files[`xl/${rels[s.getAttribute("r:id") ?? ""]}`]);
    if (!sheet || /hidden/i.test(s.getAttribute("state") ?? "")) return []; // 숨긴 시트. 보이는 시트에 "visible"이라고 적는 프로그램도 있다
    const grid: string[][] = [];
    for (const c of sheet.getElementsByTagName("c")) {
      const ref = c.getAttribute("r") ?? "";
      const look = looks[Number(c.getAttribute("s") ?? 0)];
      const type = c.getAttribute("t");
      const v = c.getElementsByTagName("v")[0]?.textContent ?? "";
      let text = type === "s" ? shared[Number(v)] ?? "" : type === "inlineStr" ? (c.getElementsByTagName("is")[0] ? richText(c.getElementsByTagName("is")[0]) : "") : v;
      if (!type || type === "n") {
        if (v && look?.percent) text = `${Number((Number(v) * 100).toFixed(4))}%`;
        else if (v && (look?.date || look?.time)) text = dateCell(Number(v), look.date, look.time, look.elapsed);
        else if (v) text = numberCell(v, look?.raw ?? "", look?.comma ?? false);
      }
      if (type === "e" || look?.struck) text = "";
      (grid[rowOf(ref)] ??= [])[colOf(ref)] = text.trim();
    }
    // 세로로 병합한 칸은 아래 줄에도 같은 값이 있는 것으로 본다
    for (const m of sheet.getElementsByTagName("mergeCell")) {
      const [a, b] = (m.getAttribute("ref") ?? "").split(":");
      if (b) for (let i = rowOf(a) + 1; i <= rowOf(b); i++) (grid[i] ??= [])[colOf(a)] = grid[rowOf(a)]?.[colOf(a)] ?? "";
    }
    const width = Math.max(0, ...grid.map((r) => r?.length ?? 0));
    const rows = Array.from(grid, (r) => Array.from({ length: width }, (_, i) => r?.[i] ?? "")).filter((r) => r.some(Boolean));
    return rows.length ? [{ name: s.getAttribute("name") ?? "", rows }] : [];
  });
}
