/** 기록 상한에 쓰는 현재 수. 사용자 행을 잠근 트랜잭션 안에서만 불러야 동시 저장이 상한을 넘지 않는다. */
import "server-only";
import type { LocalDate } from "@/shared/local-date";
import type { Tx } from "../db/pool";

export type DiaryUsage = { moments_today: number; photos_today: number; photos_total: number; uploading: number };

/** 남아 있는 기록만 센다(지우면 자리가 난다). uploading은 S3 전송 중이라 아직 조각이 없는 유효한 예약이다. */
export async function diaryUsage(tx: Tx, userId: string, today: LocalDate): Promise<DiaryUsage> {
  const r = await tx.query<DiaryUsage>(
    `SELECT (SELECT count(*) FROM pod.diary_moments WHERE user_id = $1::uuid AND local_date = $2::date)::int AS moments_today,
            (SELECT count(*) FROM pod.moment_photos p JOIN pod.diary_moments m ON m.id = p.moment_id AND m.user_id = p.user_id
              WHERE p.user_id = $1::uuid AND m.local_date = $2::date)::int AS photos_today,
            (SELECT count(*) FROM pod.moment_photos WHERE user_id = $1::uuid)::int AS photos_total,
            (SELECT count(*) FROM pod.photo_uploads
              WHERE user_id = $1::uuid AND status = 'staged' AND lease_until > clock_timestamp())::int AS uploading`,
    [userId, today],
  );
  const usage = r.rows[0];
  if (!usage) throw new Error("diaryUsage: no row");
  return usage;
}
