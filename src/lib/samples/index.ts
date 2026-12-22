import { clinicSample } from "./clinic";
import { commerceSample } from "./commerce";
import { examSample } from "./exam";
import type { Sample } from "./kit";

export type { Sample } from "./kit";

export const SAMPLES: Sample[] = [commerceSample, clinicSample, examSample];

export const getSample = (id: string) => SAMPLES.find((s) => s.id === id);
/** 기획서 원문이 샘플과 같으면 데모 엔진(사전 생성 결과)을 쓴다 */
export const findSample = (spec: string) => SAMPLES.find((s) => s.spec.trim() === spec.trim());
