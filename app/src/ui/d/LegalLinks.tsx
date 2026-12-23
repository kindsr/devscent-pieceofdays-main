import Link from "next/link";
import { AUTH_TEXT } from "@/shared/auth-messages";
import { getOperator } from "@/shared/operator";

/** 약관·처리방침·문의 링크. 운영자 정보가 정해지기 전에는 아무것도 보이지 않는다. */
export function LegalLinks() {
  const operator = getOperator();
  if (!operator) return null;
  return (
    <nav className="row" aria-label="이용 안내">
      <Link className="text-btn" href="/account/terms">{AUTH_TEXT.termsLink}</Link>
      <Link className="text-btn" href="/account/privacy">{AUTH_TEXT.privacyLink}</Link>
      <a className="text-btn" href={`mailto:${operator.email}`}>문의하기</a>
    </nav>
  );
}
