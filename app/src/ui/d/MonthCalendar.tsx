import Link from "next/link";
import type { DiaryDay } from "@/shared/diary";
import { WEEK, dateLabel } from "@/shared/local-date";
import { photoThumbSrc } from "@/shared/photos";
import { PhotoImage } from "./PhotoImage";
import { SAMPLE_IMAGES } from "./sample-images";

/**
 * D 모아보기 달력 한 달. 조각이 있는 날만 누를 수 있고, 첫 사진 조각을 덮개로 보여 준다.
 * 원본 없이 AI 하루 이야기만 남은 날(storyDates)도 누를 수 있다. 원본이 있는 날의 이름·덮개는 그대로다.
 */
export function MonthCalendar({ year, month, days, today, picked, includeSummary = false, storyDates = [] }: { year: number; month: number; days: DiaryDay[]; today: string; picked: string | null; includeSummary?: boolean; storyDates?: readonly string[] }) {
  const start = new Date(Date.UTC(year, month - 1, 1)).getUTCDay();
  const count = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const byDate = new Map(days.map((d) => [d.date, d]));
  const cells = [];
  for (let i = 0; i < start; i++) cells.push(<li key={`b${i}`} aria-hidden="true" />);
  for (let d = 1; d <= count; d++) {
    const iso = `${year}-${String(month).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
    const day = byDate.get(iso);
    const original = !!day && (day.moments.length > 0 || (includeSummary && day.summary.trim() !== ""));
    if (original || storyDates.includes(iso)) {
      const cover = day?.moments.find((m) => m.photo || m.image);
      cells.push(
        <li key={iso}>
          <Link className="cell" href={`/days/${iso}`} aria-current={picked === iso ? "date" : undefined} aria-label={!day || !original ? `${dateLabel(iso)}, AI 하루 이야기` : day.moments.length ? `${dateLabel(iso)}, 조각 ${day.moments.length}개` : `${dateLabel(iso)} 하루 한 줄`}>
            <span className="n" aria-hidden="true">
              {d}
            </span>
            {cover?.photo ? <PhotoImage compact src={photoThumbSrc(cover.photo)} alt="" width={cover.photo.width} height={cover.photo.height} />
              // eslint-disable-next-line @next/next/no-img-element
              : cover?.image ? <img src={SAMPLE_IMAGES[cover.image].src} alt="" /> : null}
          </Link>
        </li>,
      );
    } else {
      cells.push(
        <li key={iso}>
          <span className={`cell ${iso > today ? "future" : "none"}`}>
            <span className="n">{d}</span>
          </span>
        </li>,
      );
    }
  }
  return (
    <section className="cal" aria-label={`${year}년 ${month}월`}>
      <h2>
        {year}년 {month}월
      </h2>
      <ul className="cal-grid">
        {WEEK.map((w) => (
          <li key={w} className="wk" aria-hidden="true">
            {w}
          </li>
        ))}
        {cells}
      </ul>
    </section>
  );
}
