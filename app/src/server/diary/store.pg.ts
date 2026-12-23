/**
 * PostgreSQL 기록 저장(PLAN_mvp-domain-storage §3). app role Pool과 주입 시계만 쓴다.
 *
 * - env·HTTP·세션을 읽지 않는다. userId는 호출자가 신뢰된 문맥에서 넘긴다.
 * - 검증 순서: user → id → version → date → body. 앞 단계에서 걸리면 SQL을 실행하지 않는다.
 * - 값은 모두 $n 매개변수다. 기대 버전은 int4 밖 안전 정수도 22003 없이 비교하도록 bigint로 캐스트한다.
 * - UPDATE/DELETE가 0행이면 같은 소유자 조건으로만 다시 조회해 conflict와 not_found를 가른다.
 */
import "server-only";
import type { DatabaseError } from "pg";
import { withTransaction, type Db } from "../db/pool";
import { isUuid } from "../ids";
import type { Result } from "../result";
import { MOMENT_DAY_MAX } from "@/shared/diary";
import { parseLocalDate, seoulLocalDate } from "@/shared/local-date";
import { diaryUsage } from "./limits.pg";
import type { DiaryDay, DiaryMoment, DiaryStore, DiaryWriteStore, MomentRef } from "./store";

const BODY_MAX = 300;
const SEOUL = "Asia/Seoul";

const isVersion = (v: unknown): v is number => Number.isSafeInteger(v) && (v as number) >= 1;
const codePoints = (s: string) => Array.from(s).length;
const isFkViolation = (err: unknown) => (err as Partial<DatabaseError> | null)?.code === "23503";

type MomentRow = {
  date: string; id: string; time: string; text: string; version: number;
  photo_id: string | null; photo_width: number | null; photo_height: number | null;
};
type SummaryRow = { date: string; body: string; version: number };

const MOMENT_COLUMNS = `to_char(m.local_date, 'YYYY-MM-DD') AS date, m.id::text AS id,
       to_char(m.occurred_at AT TIME ZONE m.time_zone, 'HH24:MI') AS time, m.body AS text, m.version,
       p.id::text AS photo_id, p.width AS photo_width, p.height AS photo_height`;
const MOMENT_FROM = `pod.diary_moments m LEFT JOIN pod.moment_photos p
  ON p.moment_id = m.id AND p.user_id = m.user_id
  AND EXISTS (SELECT 1 FROM pod.photo_uploads u WHERE u.id = p.id AND u.user_id = m.user_id AND u.status = 'ready')`;
const SUMMARY_COLUMNS = "to_char(local_date, 'YYYY-MM-DD') AS date, body, version";

function toMoment(r: MomentRow): DiaryMoment {
  return {
    id: r.id, time: r.time, text: r.text, image: null, version: r.version,
    ...(r.photo_id && r.photo_width !== null && r.photo_height !== null
      ? { photo: { src: `/photos/${r.photo_id}`, width: r.photo_width, height: r.photo_height } } : {}),
  };
}

/** 날짜별로 묶는다. 조각은 쿼리 순서(occurred_at, id)를 유지한다. */
function groupDays(moments: MomentRow[], summaries: SummaryRow[]): DiaryDay[] {
  const days = new Map<string, DiaryDay>();
  const dayOf = (date: string) => {
    let day = days.get(date);
    if (!day) {
      day = { date, summary: "", summaryVersion: null, moments: [] };
      days.set(date, day);
    }
    return day;
  };
  for (const m of moments) dayOf(m.date).moments.push(toMoment(m));
  for (const s of summaries) {
    const day = dayOf(s.date);
    day.summary = s.body;
    day.summaryVersion = s.version;
  }
  return [...days.values()];
}

export function createPgDiaryStore(db: Db, opts: { now?: () => Date } = {}): DiaryStore & DiaryWriteStore {
  const now = opts.now ?? (() => new Date());

  async function momentExists(userId: string, id: string): Promise<boolean> {
    const r = await db.query("SELECT 1 FROM pod.diary_moments WHERE id = $1::uuid AND user_id = $2::uuid", [id, userId]);
    return r.rowCount === 1;
  }

  async function summaryExists(userId: string, date: string): Promise<boolean> {
    const r = await db.query("SELECT 1 FROM pod.day_summaries WHERE user_id = $1::uuid AND local_date = $2::date", [
      userId,
      date,
    ]);
    return r.rowCount === 1;
  }

  return {
    async getDay(userId, date) {
      if (!isUuid(userId) || parseLocalDate(date) === null) return null;
      const moments = await db.query<MomentRow>(
        `SELECT ${MOMENT_COLUMNS} FROM ${MOMENT_FROM}
          WHERE m.user_id = $1::uuid AND m.local_date = $2::date ORDER BY m.occurred_at, m.id`,
        [userId, date],
      );
      const summaries = await db.query<SummaryRow>(
        `SELECT ${SUMMARY_COLUMNS} FROM pod.day_summaries WHERE user_id = $1::uuid AND local_date = $2::date`,
        [userId, date],
      );
      return groupDays(moments.rows, summaries.rows)[0] ?? null;
    },

    async listMonth(userId, year, month) {
      if (!isUuid(userId)) return [];
      if (!Number.isInteger(year) || year < 1 || year > 9999) return [];
      if (!Number.isInteger(month) || month < 1 || month > 12) return [];
      const first = `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-01`;
      const range = "m.local_date >= $2::date AND m.local_date < ($2::date + interval '1 month')::date";
      const moments = await db.query<MomentRow>(
        `SELECT ${MOMENT_COLUMNS} FROM ${MOMENT_FROM}
          WHERE m.user_id = $1::uuid AND ${range} ORDER BY m.local_date, m.occurred_at, m.id`,
        [userId, first],
      );
      const summaries = await db.query<SummaryRow>(
        `SELECT ${SUMMARY_COLUMNS} FROM pod.day_summaries m WHERE user_id = $1::uuid AND ${range} ORDER BY local_date`,
        [userId, first],
      );
      return groupDays(moments.rows, summaries.rows);
    },

    async createMoment(userId, body): Promise<Result<MomentRef, "invalid_body" | "not_found" | "limit_reached">> {
      if (!isUuid(userId)) return { ok: false, error: "not_found" };
      const text = body.trim();
      const length = codePoints(text);
      if (length < 1 || length > BODY_MAX) return { ok: false, error: "invalid_body" };
      const occurredAt = now();
      const today = seoulLocalDate(occurredAt);
      // 상한은 사용자 행을 잠근 뒤 센다. 사진 예약(store.pg)도 같은 행을 잠가 동시 저장이 순서대로 판정된다.
      return withTransaction(db, async (tx) => {
        const user = await tx.query("SELECT 1 FROM pod.users WHERE id = $1::uuid FOR UPDATE", [userId]);
        if (user.rowCount !== 1) return { ok: false, error: "not_found" };
        const usage = await diaryUsage(tx, userId, today);
        if (usage.moments_today + usage.uploading >= MOMENT_DAY_MAX) return { ok: false, error: "limit_reached" };
        const r = await tx.query<{ id: string; version: number }>(
          `INSERT INTO pod.diary_moments (user_id, local_date, occurred_at, time_zone, body)
           VALUES ($1::uuid, $2::date, $3::timestamptz, $4, $5)
           RETURNING id::text AS id, version`,
          [userId, today, occurredAt.toISOString(), SEOUL, text],
        );
        const row = r.rows[0];
        if (!row) throw new Error("createMoment: insert returned no row");
        return { ok: true, value: { id: row.id, version: row.version } };
      });
    },

    async updateMoment(userId, id, expectedVersion, body) {
      if (!isUuid(userId) || !isUuid(id)) return { ok: false, error: "not_found" };
      if (!isVersion(expectedVersion)) return { ok: false, error: "invalid_version" };
      const text = body.trim();
      const length = codePoints(text);
      if (length < 1 || length > BODY_MAX) return { ok: false, error: "invalid_body" };
      const r = await db.query<{ id: string; version: number }>(
        `UPDATE pod.diary_moments SET body = $4, version = version + 1, updated_at = now()
          WHERE id = $1::uuid AND user_id = $2::uuid AND version = $3::bigint
          RETURNING id::text AS id, version`,
        [id, userId, expectedVersion, text],
      );
      const row = r.rows[0];
      if (row) return { ok: true, value: { id: row.id, version: row.version } };
      return { ok: false, error: (await momentExists(userId, id)) ? "conflict" : "not_found" };
    },

    async deleteMoment(userId, id, expectedVersion) {
      if (!isUuid(userId) || !isUuid(id)) return { ok: false, error: "not_found" };
      if (!isVersion(expectedVersion)) return { ok: false, error: "invalid_version" };
      const r = await db.query(
        "DELETE FROM pod.diary_moments WHERE id = $1::uuid AND user_id = $2::uuid AND version = $3::bigint",
        [id, userId, expectedVersion],
      );
      if (r.rowCount === 1) return { ok: true, value: null };
      return { ok: false, error: (await momentExists(userId, id)) ? "conflict" : "not_found" };
    },

    async saveSummary(userId, date, expectedVersion, body) {
      if (!isUuid(userId)) return { ok: false, error: "not_found" };
      if (expectedVersion !== null && !isVersion(expectedVersion)) return { ok: false, error: "invalid_version" };
      if (parseLocalDate(date) === null || date > seoulLocalDate(now())) return { ok: false, error: "invalid_date" };
      const text = body.trim();
      if (codePoints(text) > BODY_MAX) return { ok: false, error: "invalid_body" };

      if (expectedVersion === null) {
        if (text === "") {
          // 없는 행이면 no-op. 버전 없이 기존 행을 지우지 않는다. 없는 사용자는 not_found.
          const r = await db.query<{ user_exists: boolean; summary_exists: boolean }>(
            `SELECT EXISTS (SELECT 1 FROM pod.users WHERE id = $1::uuid) AS user_exists,
                    EXISTS (SELECT 1 FROM pod.day_summaries WHERE user_id = $1::uuid AND local_date = $2::date)
                      AS summary_exists`,
            [userId, date],
          );
          const state = r.rows[0];
          if (!state?.user_exists) return { ok: false, error: "not_found" };
          if (state.summary_exists) return { ok: false, error: "conflict" };
          return { ok: true, value: null };
        }
        try {
          const r = await db.query<{ version: number }>(
            `INSERT INTO pod.day_summaries (user_id, local_date, body) VALUES ($1::uuid, $2::date, $3)
             ON CONFLICT (user_id, local_date) DO NOTHING
             RETURNING version`,
            [userId, date, text],
          );
          const row = r.rows[0];
          if (row) return { ok: true, value: { version: row.version } };
          return { ok: false, error: "conflict" };
        } catch (err) {
          if (isFkViolation(err)) return { ok: false, error: "not_found" };
          throw err;
        }
      }

      if (text === "") {
        const r = await db.query(
          "DELETE FROM pod.day_summaries WHERE user_id = $1::uuid AND local_date = $2::date AND version = $3::bigint",
          [userId, date, expectedVersion],
        );
        if (r.rowCount === 1) return { ok: true, value: null };
      } else {
        const r = await db.query<{ version: number }>(
          `UPDATE pod.day_summaries SET body = $4, version = version + 1, updated_at = now()
            WHERE user_id = $1::uuid AND local_date = $2::date AND version = $3::bigint
            RETURNING version`,
          [userId, date, expectedVersion, text],
        );
        const row = r.rows[0];
        if (row) return { ok: true, value: { version: row.version } };
      }
      return { ok: false, error: (await summaryExists(userId, date)) ? "conflict" : "not_found" };
    },
  };
}
