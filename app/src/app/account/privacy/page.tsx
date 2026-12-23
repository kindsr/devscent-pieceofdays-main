import { notFound } from "next/navigation";
import { getOperator } from "@/shared/operator";

export const dynamic = "force-dynamic";

/** 개인정보 처리방침. 로그인 없이 볼 수 있다. 내용이 바뀌면 시행일도 바꾼다. */
export default function PrivacyPage() {
  const operator = getOperator();
  if (!operator) notFound();
  return (
    <>
      <header className="board-head">
        <h1 tabIndex={-1}>개인정보 처리방침</h1>
        <p className="sub">시행일 {operator.effectiveDate}</p>
      </header>
      <article className="settings">
        <h2>모으는 정보</h2>
        <ul>
          <li>로그인: Google이 알려 주는 계정 식별 번호. 이름·이메일·프로필 사진은 저장하지 않아요.</li>
          <li>직접 남긴 기록: 메모, 하루 한 줄, 사진, 고친 AI 이야기, 글꼴·회고 시간·AI 설정</li>
          <li>자동으로 생기는 정보: 접속 주소(IP)와 접속 시각 같은 서버 기록, 로그인 유지를 위한 쿠키(최대 7일)</li>
        </ul>
        <h2>쓰는 곳</h2>
        <p>로그인, 기록 저장과 표시, AI 하루 이야기 만들기, 오류와 부정 이용 확인에만 써요. 광고에 쓰거나 팔지 않아요.</p>
        <h2>AI로 보내는 정보</h2>
        <p>설정에서 AI 하루 이야기를 켠 경우에만, 그날의 메모와 작게 줄인 사진을 미국의 Anthropic, PBC에 암호화된 통신으로 보내요. 이야기를 만드는 목적이며, 보관 기간은 Anthropic의 정책을 따라요. 켜지 않아도 기록 기능은 모두 쓸 수 있고, 언제든 끌 수 있어요. 이미 보낸 자료는 회수할 수 없어요.</p>
        <h2>보관과 삭제</h2>
        <ul>
          <li>지운 사진 파일은 저장소에서도 지워져요.</li>
          <li>탈퇴하면 바로 로그아웃되고, 30일 동안 복구할 수 있어요. 30일이 지나면 계정과 기록, 사진을 지워요.</li>
          <li>장애 복구용 백업에 남은 사본은 백업 보관 기간이 끝나면 지워져요.</li>
          <li>이번 달 AI 사용량 같은 통계는 누구인지 알 수 없는 형태로 남아요.</li>
        </ul>
        <h2>내 권리</h2>
        <p>내 기록은 언제든 보고, 고치고, 지울 수 있어요. 설정에서 탈퇴할 수 있고, 열람·정정·삭제·처리 정지를 아래 연락처로 요청할 수 있어요. 만 14세 미만은 가입할 수 없어요.</p>
        <h2>보호 방법</h2>
        <p>모든 통신을 암호화하고, 기록과 사진은 본인 계정으로만 열 수 있게 막아요.</p>
        <h2>책임자와 문의</h2>
        <p>{operator.name} · <a href={`mailto:${operator.email}`}>{operator.email}</a></p>
        <p>개인정보 침해 상담은 개인정보침해신고센터(국번 없이 118)에서도 받을 수 있어요.</p>
      </article>
    </>
  );
}
