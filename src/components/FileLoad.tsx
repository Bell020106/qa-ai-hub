"use client";

import { useEffect, useRef, useState } from "react";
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
  // 입력란에 끌어다 놓으면 브라우저가 파일을 열어 적던 화면이 사라지므로, 페이지 어디에 놓아도 여기서 받는다
  const latest = useRef(pick);
  latest.current = pick;
  const [over, setOver] = useState(false);
  useEffect(() => {
    const hasFile = (e: DragEvent) => !!e.dataTransfer?.types.includes("Files");
    const drag = (e: DragEvent) => { if (hasFile(e)) { e.preventDefault(); setOver(true); } };
    const leave = (e: DragEvent) => { if (!e.relatedTarget) setOver(false); };
    const drop = (e: DragEvent) => {
      if (!hasFile(e)) return;
      e.preventDefault();
      setOver(false);
      latest.current(e.dataTransfer?.files[0]);
    };
    window.addEventListener("dragover", drag);
    window.addEventListener("dragleave", leave);
    window.addEventListener("drop", drop);
    return () => {
      window.removeEventListener("dragover", drag);
      window.removeEventListener("dragleave", leave);
      window.removeEventListener("drop", drop);
    };
  }, []);
  return (
    <>
      <input ref={input} type="file" accept={SPEC_FILES} hidden aria-label="기획서 파일" onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ""; }} />
      <button type="button" className="btn sm" disabled={busy} onClick={() => input.current?.click()}>{busy && <span className="spin" />}파일에서 불러오기</button>
      {over && <span className="badge accent">놓으면 불러옵니다</span>}
      <span className="muted small">끌어다 놓아도 됩니다. 워드(.docx), 한글(.hwpx), 파워포인트(.pptx), 엑셀(.xlsx), .txt, .md, .csv · 파일은 저장하지 않고 글자만 읽습니다</span>
    </>
  );
}
