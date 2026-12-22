"use client";

import { CUSTOM_DOMAIN, DOMAINS, resolveDomain } from "@/lib/domains";

type Value = { domain: string; domainName: string; riskWords: string };

/** 분야 선택 + 목록에 없는 분야 직접 입력 + 추가 고위험 핵심어 */
export default function DomainFields({ value, onChange, hint }: { value: Value; onChange: (v: Value) => void; hint?: string }) {
  return (
    <div className="col">
      <div className="grid2">
        <label className="field">
          분야 {hint && <span className="hint">{hint}</span>}
          <select value={value.domain} onChange={(e) => onChange({ ...value, domain: e.target.value })}>
            {DOMAINS.map((d) => <option key={d.id} value={d.id}>{d.icon} {d.label}</option>)}
            <option value={CUSTOM_DOMAIN}>✏️ 직접 입력</option>
          </select>
        </label>
        {value.domain === CUSTOM_DOMAIN ? (
          <label className="field">분야 이름<input value={value.domainName} onChange={(e) => onChange({ ...value, domainName: e.target.value })} placeholder="예: 부동산 중개, 농업, 법률" /></label>
        ) : <div />}
      </div>
      <label className="field">
        고위험 핵심어 추가 <span className="hint">쉼표로 구분. 이 단어가 든 요구사항은 R1로 보고 경계값·예외를 반드시 설계합니다. (선택)</span>
        <input value={value.riskWords} onChange={(e) => onChange({ ...value, riskWords: e.target.value })} placeholder="예: 계약금, 등기, 전입신고" />
      </label>
      <div className="small muted">R1(고위험) 기준: {resolveDomain(value).r1}</div>
    </div>
  );
}
