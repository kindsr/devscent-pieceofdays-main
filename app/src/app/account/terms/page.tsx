import { notFound } from "next/navigation";
import { getOperator } from "@/shared/operator";

export const dynamic = "force-dynamic";

/** 이용약관. 로그인 없이 볼 수 있다. 내용이 바뀌면 시행일도 바꾼다. */
export default function TermsPage() {
  const operator = getOperator();
  if (!operator) notFound();
  return (
    <>
      <header className="board-head">
        <h1 tabIndex={-1}>이용약관</h1>
        <p className="sub">시행일 {operator.effectiveDate}</p>
      </header>
      <article className="settings">
        <h2>서비스</h2>
        <p>pieceofdays는 {operator.name}이(가) 무료로 운영하는 개인 기록장이에요. 만 14세 이상이면 Google 계정으로 가입할 수 있어요.</p>
        <h2>내 기록</h2>
        <p>메모와 사진의 권리는 쓴 사람에게 있어요. 운영자는 저장하고 보여 주고, 켜 둔 AI 기능을 제공하는 데 필요한 만큼만 다뤄요.</p>
        <h2>이용 한도</h2>
        <p>안정적인 운영을 위해 가입 인원, 하루에 남기는 조각과 사진 수, AI 이야기 횟수에 한도가 있어요. 한도에 닿으면 화면에서 알려 줘요.</p>
        <h2>AI 하루 이야기</h2>
        <p>AI가 쓴 글은 사실과 다를 수 있어요. 직접 고칠 수 있고, 중요한 판단의 근거로 쓰지 말아 주세요.</p>
        <h2>하지 말아야 할 일</h2>
        <ul>
          <li>다른 사람의 권리나 사생활을 침해하는 자료, 불법 자료 올리기</li>
          <li>서비스를 방해하거나 다른 사람의 계정에 접근하려는 행동</li>
        </ul>
        <p>위 행동이 확인되면 이용을 제한할 수 있어요.</p>
        <h2>변경과 종료</h2>
        <p>약관이 바뀌면 시행 7일 전에, 이용자에게 불리하거나 중요한 변경과 서비스 종료는 30일 전에 화면으로 알려요.</p>
        <h2>책임</h2>
        <p>무료 서비스라 끊김 없는 제공을 보장하지는 못해요. 다만 운영자의 고의나 과실로 생긴 손해에 대한 법적 책임은 그대로예요. 이 약관은 대한민국 법을 따라요.</p>
        <h2>문의</h2>
        <p><a href={`mailto:${operator.email}`}>{operator.email}</a></p>
      </article>
    </>
  );
}
