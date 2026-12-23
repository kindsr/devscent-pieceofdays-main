/**
 * 약관·처리방침에 표시할 운영자 정보. 사용자가 확정한 값만 넣는다.
 * null인 동안 두 화면은 404이고 링크도 보이지 않는다. 연락처 없는 안내를 공개하지 않기 위해서다.
 */
export type Operator = { name: string; email: string; effectiveDate: string };

export const OPERATOR: Operator | null = null;

export function getOperator(): Operator | null {
  return OPERATOR;
}
