"use client";

import { useRef, useState } from "react";
import { readSpecFile, SPEC_FILES } from "@/lib/readFile";

/** 파일에서 글자만 꺼내 입력란에 채운다 */
export default function FileLoad({ filled, onText, onError }: { filled: boolean; onText: (text: string, name: string) => void; onError: (msg: string) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const pick = async (file?: File) => {
    if (!file || (filled && !confirm("지금 입력한 내용을 파일 내용으로 바꿀까요?"))) return;
    setBusy(true);
    onError("");
    try {
      onText(await readSpecFile(file), file.name.replace(/\.[^.]+$/, ""));
    } catch (e) {
      onError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <input ref={input} type="file" accept={SPEC_FILES} hidden aria-label="기획서 파일" onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ""; }} />
      <button type="button" className="btn sm" disabled={busy} onClick={() => input.current?.click()}>{busy && <span className="spin" />}파일에서 불러오기</button>
      <span className="muted small">워드(.docx), 파워포인트(.pptx), 엑셀(.xlsx), .txt, .md, .csv · 파일은 저장하지 않고 글자만 읽습니다</span>
    </>
  );
}
