import { readFileSync } from "node:fs";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LOGIN_ERRORS, allowListed } from "@/shared/auth-messages";

const h = vi.hoisted(() => ({ operator: null as null | { name: string; email: string; effectiveDate: string } }));
vi.mock("@/shared/operator", () => ({ getOperator: () => h.operator }));
vi.mock("next/navigation", () => ({ notFound: () => { throw new Error("NOT_FOUND"); } }));

import PrivacyPage from "@/app/account/privacy/page";
import TermsPage from "@/app/account/terms/page";
import { LegalLinks } from "@/ui/d/LegalLinks";
import { TrialLinks } from "@/ui/d/TrialLinks";

afterEach(() => { h.operator = null; });

describe("약관·처리방침", () => {
  it("운영자 정보가 없으면 화면은 404이고 링크도 없다", () => {
    expect(() => PrivacyPage()).toThrow("NOT_FOUND");
    expect(() => TermsPage()).toThrow("NOT_FOUND");
    expect(renderToStaticMarkup(createElement(LegalLinks))).toBe("");
  });

  it("운영자 정보가 있으면 연락처·AI 전송·30일 삭제를 알리고 두 화면을 연결한다", () => {
    h.operator = { name: "시험 운영자", email: "help@example.test", effectiveDate: "2026.12.23" };
    const privacy = renderToStaticMarkup(PrivacyPage());
    for (const text of ["시험 운영자", "mailto:help@example.test", "Anthropic, PBC", "30일"]) expect(privacy).toContain(text);
    expect(renderToStaticMarkup(TermsPage())).toContain("mailto:help@example.test");
    const links = renderToStaticMarkup(createElement(LegalLinks));
    expect(links).toContain('href="/account/terms"');
    expect(links).toContain('href="/account/privacy"');
  });
});

describe("로그인 안내", () => {
  it("가입 마감 문구가 허용 목록에 있고 옛 개발 현황 링크는 없다", () => {
    expect(allowListed(LOGIN_ERRORS, "signup_closed")).toContain("이미 가입한 계정은 그대로 로그인");
    expect(renderToStaticMarkup(createElement(TrialLinks))).not.toContain("/status/");
  });

  it("안내 화면은 지금 되는 로그인·사진을 안 된다고 적지 않는다", () => {
    const html = readFileSync(path.resolve(__dirname, "../../../frontend/public/status/index.html"), "utf8");
    expect(html).not.toMatch(/아직 쓸 수 없어요|아직 없어요/);
    expect(html).toContain('href="/login"');
  });
});
