import { crc32, deflateRawSync } from "node:zlib";

// 엑셀(.xlsx) 만들기. CSV와 달리 칸 너비·줄 바꿈·고르는 칸·여러 시트를 담을 수 있다.
// 글자는 모두 글자로 적으므로 "=1+1"로 시작하는 글도 수식으로 실행되지 않는다.

export interface Sheet {
  name: string;
  /** 첫 줄은 열 이름 */
  rows: unknown[][];
  /** 열 이름 → 너비(글자 수). 없으면 12 */
  widths?: Record<string, number>;
  /** 열 이름 → 고를 수 있는 값 */
  lists?: Record<string, readonly string[]>;
}

// XML에 넣을 수 없는 제어 문자는 빼고, 엑셀 한 칸의 한도(32,767자)를 넘으면 자른다
const esc = (v: unknown) => String(v ?? "").replace(/\r\n?/g, "\n").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, "").slice(0, 32000).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const col = (i: number): string => (i < 26 ? "" : col(Math.floor(i / 26) - 1)) + String.fromCharCode(65 + (i % 26));
const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const NS = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"';
const REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const RESULTS = ["PASS", "FAIL", "BLOCKED"];

function sheetXml({ rows, widths = {}, lists = {} }: Sheet) {
  const head = (rows[0] ?? []).map(String);
  const last = col(head.length - 1);
  const cell = (v: unknown, r: number, c: number) => {
    const at = `r="${col(c)}${r + 1}" s="${r ? 2 : 1}"`;
    return typeof v === "number" && Number.isFinite(v) ? `<c ${at}><v>${v}</v></c>` : `<c ${at} t="inlineStr"><is><t xml:space="preserve">${esc(v)}</t></is></c>`;
  };
  const end = Math.max(rows.length, 2);
  const picks = Object.entries(lists).flatMap(([name, list]) => { const i = head.indexOf(name); return i < 0 || !list.length ? [] : [{ i, list }]; });
  // 결과 칸은 값에 따라 색을 넣는다
  const colored = picks.filter((x) => RESULTS.every((r) => x.list.includes(r)));
  return HEAD + `<worksheet ${NS}><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><sheetFormatPr defaultRowHeight="16.5"/>`
    + `<cols>${head.map((h, i) => `<col min="${i + 1}" max="${i + 1}" width="${widths[h] ?? 12}" customWidth="1"/>`).join("")}</cols>`
    + `<sheetData>${rows.map((r, y) => `<row r="${y + 1}">${r.map((v, x) => cell(v, y, x)).join("")}</row>`).join("")}</sheetData><autoFilter ref="A1:${last}${end}"/>`
    + colored.map(({ i }, n) => `<conditionalFormatting sqref="${col(i)}2:${col(i)}${end}">${RESULTS.map((r, k) => `<cfRule type="cellIs" dxfId="${k}" priority="${n * 3 + k + 1}" operator="equal"><formula>"${r}"</formula></cfRule>`).join("")}</conditionalFormatting>`).join("")
    + (picks.length ? `<dataValidations count="${picks.length}">${picks.map(({ i, list }) => `<dataValidation type="list" allowBlank="1" showErrorMessage="1" errorTitle="쓸 수 없는 값" error="${esc(list.join(", "))} 중에서 고르세요." sqref="${col(i)}2:${col(i)}${end + 200}"><formula1>"${esc(list.join(","))}"</formula1></dataValidation>`).join("")}</dataValidations>` : "")
    + '<pageMargins left="0.4" right="0.4" top="0.5" bottom="0.5" header="0.3" footer="0.3"/><pageSetup paperSize="9" orientation="landscape" fitToHeight="0"/></worksheet>';
}

const STYLES = HEAD + `<styleSheet ${NS}><fonts count="2"><font><sz val="10"/><name val="맑은 고딕"/></font><font><b/><sz val="10"/><color rgb="FFFFFFFF"/><name val="맑은 고딕"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF5B39C6"/></patternFill></fill></fills><borders count="2"><border/><border>${["left", "right", "top", "bottom"].map((x) => `<${x} style="thin"><color rgb="FFD9D6E3"/></${x}>`).join("")}</border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf><xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles><dxfs count="3">${[["FF0B6B3A", "FFDDF5E6"], ["FFB3261E", "FFFBE1DF"], ["FF8A5300", "FFFFEFD0"]].map(([f, b]) => `<dxf><font><b/><color rgb="${f}"/></font><fill><patternFill><bgColor rgb="${b}"/></patternFill></fill></dxf>`).join("")}</dxfs></styleSheet>`;

export function writeXlsx(sheets: Sheet[]): Buffer {
  return zip({
    "[Content_Types].xml": HEAD + `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join("")}</Types>`,
    "_rels/.rels": HEAD + `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    "xl/workbook.xml": HEAD + `<workbook ${NS} xmlns:r="${REL}"><sheets>${sheets.map((s, i) => `<sheet name="${esc(s.name.replace(/[\\/?*[\]:]/g, " ").slice(0, 31))}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("")}</sheets></workbook>`,
    "xl/_rels/workbook.xml.rels": HEAD + `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${REL}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join("")}<Relationship Id="rId${sheets.length + 1}" Type="${REL}/styles" Target="styles.xml"/></Relationships>`,
    "xl/styles.xml": STYLES,
    ...Object.fromEntries(sheets.map((s, i) => [`xl/worksheets/sheet${i + 1}.xml`, sheetXml(s)])),
  });
}

function zip(files: Record<string, string>) {
  const parts: Buffer[] = [], central: Buffer[] = [];
  let at = 0;
  for (const [path, text] of Object.entries(files)) {
    const [name, raw] = [Buffer.from(path), Buffer.from(text)];
    const data = deflateRawSync(raw);
    // 두 머리말이 함께 쓰는 26바이트: 버전, 플래그(UTF-8 이름), 압축 방식, 시각, CRC, 크기, 이름 길이
    const same = Buffer.alloc(26);
    same.writeUInt16LE(20, 0); same.writeUInt16LE(0x800, 2); same.writeUInt16LE(8, 4); same.writeUInt16LE(0x21, 8);
    same.writeUInt32LE(crc32(raw), 10); same.writeUInt32LE(data.length, 14); same.writeUInt32LE(raw.length, 18); same.writeUInt16LE(name.length, 22);
    parts.push(Buffer.from([0x50, 0x4b, 3, 4]), same, name, data);
    const tail = Buffer.alloc(14);
    tail.writeUInt32LE(at, 10);
    central.push(Buffer.from([0x50, 0x4b, 1, 2, 20, 0]), same, tail, name);
    at += 30 + name.length + data.length;
  }
  const dir = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(Object.keys(files).length, 8); end.writeUInt16LE(Object.keys(files).length, 10); end.writeUInt32LE(dir.length, 12); end.writeUInt32LE(at, 16);
  return Buffer.concat([...parts, dir, end]);
}
