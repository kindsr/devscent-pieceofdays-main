import Link from "next/link";

/** 앱이 받은 주소 중 없는 날짜·화면. */
export default function NotFound() {
  return (
    <section className="notice" aria-labelledby="nf-h">
      <h1 id="nf-h">화면을 찾을 수 없어요</h1>
      <p>주소가 바뀌었거나 잘못 입력됐을 수 있어요.</p>
      <div className="row">
        <Link className="text-btn" href="/">오늘 화면으로</Link>
      </div>
    </section>
  );
}
