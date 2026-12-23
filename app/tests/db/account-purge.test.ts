// 탈퇴 30일 뒤 삭제 실행(cleanupAccountsAndPhotos). 실제 PG18·purge role 연결 1개·메모리 사진 저장소만 쓴다.
import { randomUUID } from "node:crypto";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { BlobStore } from "@/server/photos/blob-store";
import { cleanupAccountsAndPhotos } from "@/server/photos/cleanup";
import { cleanupAll, readDisposableEnv, type DisposableDatabase, type HarnessEnv } from "./helpers";
import { withOwner } from "./f2-support";
import { endAllPools, expectLedgerInvariants, freshMigratedDb } from "./f3-support";
import { seedUser, setPending } from "./f4-lifecycle-support";

const CASE_TIMEOUT = 90_000;
const DUE = "clock_timestamp() - interval '721 hours'";
let env: HarnessEnv;

beforeAll(() => { env = readDisposableEnv(); });
afterAll(async () => { try { await endAllPools(); } finally { if (env) await cleanupAll(env); } });

class MemoryBlobs {
  objects = new Set<string>();
  async put() { throw new Error("not used"); }
  async get(key: string) { return this.objects.has(key) ? Buffer.from("x") : null; }
  async delete(key: string) { this.objects.delete(key); }
}

async function run(db: DisposableDatabase, blobs: MemoryBlobs, limit = 50) {
  const pool = new pg.Pool({ connectionString: db.urls.purge, max: 1, idleTimeoutMillis: 0, connectionTimeoutMillis: 10_000 });
  pool.on("error", () => undefined);
  try { return await cleanupAccountsAndPhotos(pool, blobs as unknown as BlobStore, { limit }); }
  finally { await pool.end(); }
}

/** 기록·사진·이야기·AI 설정·작업·사용량·원장이 모두 있는 계정. */
async function fullAccount(db: DisposableDatabase, blobs: MemoryBlobs) {
  const userId = await seedUser(env, db, [{ provider: "google", subject: `purge-${randomUUID()}` }], { granted: true });
  const photoId = randomUUID();
  const key = `photos/${randomUUID()}.jpg`;
  const hash = "a".repeat(64);
  const jobId = await withOwner(env, db, async (c) => {
    const moment = (await c.query<{ id: string }>("INSERT INTO pod.diary_moments (user_id, local_date, occurred_at, body) VALUES ($1, '2026-11-09', '2026-11-09T09:00:00+09:00', 'ci-only 메모') RETURNING id::text AS id", [userId])).rows[0]!.id;
    await c.query("INSERT INTO pod.photo_uploads (id, user_id, request_id, fingerprint, object_key, status, lease_token, lease_until) VALUES ($1, $2, $3, $4, $5, 'ready', $6, now())", [photoId, userId, randomUUID(), hash, key, randomUUID()]);
    await c.query("INSERT INTO pod.moment_photos (id, user_id, moment_id, sha256, mime_type, byte_length, width, height) VALUES ($1, $2, $3, $4, 'image/jpeg', 1, 1, 1)", [photoId, userId, moment, hash]);
    await c.query("INSERT INTO pod.story_versions (user_id, local_date, version, source_revision, body) VALUES ($1, '2026-11-09', 1, $2, '합성 이야기')", [userId, hash]);
    await c.query("INSERT INTO pod.story_ai_settings (user_id, consent_version, manual_enabled) VALUES ($1, 1, true)", [userId]);
    await c.query("INSERT INTO pod.preferences (user_id, reflection_time) VALUES ($1, '21:00')", [userId]);
    const job = (await c.query<{ id: string }>("INSERT INTO pod.story_jobs (user_id, local_date, kind, state, source_revision, auth_generation, consent_version, consent_revision, error) VALUES ($1, '2026-11-09', 'manual', 'failed', $2, 1, 1, 1, 'unavailable') RETURNING id::text AS id", [userId, hash])).rows[0]!.id;
    await c.query("INSERT INTO pod.story_usage (job_id, usage_month, model, state, input_tokens, output_tokens, settled_at) VALUES ($1, '2026-11-01', 'claude-sonnet-5-5', 'settled', 10, 5, now())", [job]);
    return job;
  });
  blobs.objects.add(key);
  return { userId, key, jobId };
}

/** user_id 열이 있는 모든 표와 users에서 이 사용자의 행 수. 새 표가 생겨도 빠지지 않게 목록을 DB에서 읽는다. */
async function rowsOf(db: DisposableDatabase, userId: string): Promise<Record<string, number>> {
  return withOwner(env, db, async (c) => {
    const tables = (await c.query<{ t: string }>(
      "SELECT c.table_name AS t FROM information_schema.columns c JOIN information_schema.tables t USING (table_schema, table_name) WHERE c.table_schema = 'pod' AND c.column_name = 'user_id' AND t.table_type = 'BASE TABLE' ORDER BY 1")).rows;
    const out: Record<string, number> = { users: (await c.query("SELECT 1 FROM pod.users WHERE id = $1", [userId])).rows.length };
    for (const { t } of tables) out[t] = (await c.query(`SELECT 1 FROM pod.${t} WHERE user_id = $1`, [userId])).rows.length;
    return out;
  });
}

describe("cleanupAccountsAndPhotos", () => {
  it("removes a due account and its photo file in one run, keeps anonymous usage, and leaves not-due and restored accounts alone", async () => {
    const db = await freshMigratedDb(env, "accountpurge");
    const blobs = new MemoryBlobs();
    const due = await fullAccount(db, blobs);
    const waiting = await fullAccount(db, blobs);
    const restored = await fullAccount(db, blobs);
    await setPending(env, db, due.userId, DUE);
    await setPending(env, db, waiting.userId, "clock_timestamp() - interval '719 hours'");
    await setPending(env, db, restored.userId, DUE);
    await withOwner(env, db, (c) => c.query("UPDATE pod.users SET status = 'active', deletion_requested_at = NULL, purge_after = NULL, auth_generation = 2 WHERE id = $1", [restored.userId]));
    const kept = [await rowsOf(db, waiting.userId), await rowsOf(db, restored.userId)];
    for (const table of ["diary_moments", "moment_photos", "photo_uploads", "story_versions", "story_ai_settings", "story_jobs", "preferences", "emotion_ledger", "credit_accounts", "auth_identities"]) {
      expect(kept[0]![table], `fixture has ${table}`).toBe(1);
    }

    expect(await run(db, blobs)).toEqual({ processed: 1, deleted: 1, failed: 0, busy: 0, accountsPurged: 1, accountsFailed: 0 });

    expect(Object.entries(await rowsOf(db, due.userId)).filter(([, n]) => n !== 0), "nothing of the due account remains").toEqual([]);
    expect([...blobs.objects].sort()).toEqual([waiting.key, restored.key].sort());
    expect([await rowsOf(db, waiting.userId), await rowsOf(db, restored.userId)]).toEqual(kept);
    await withOwner(env, db, async (c) => {
      expect((await c.query("SELECT object_key FROM pod.photo_deletions")).rows, "the file deletion stays tracked").toEqual([{ object_key: due.key }]);
      expect((await c.query("SELECT job_id::text, state, input_tokens, output_tokens FROM pod.story_usage WHERE job_id = $1", [due.jobId])).rows).toEqual([{ job_id: due.jobId, state: "settled", input_tokens: 10, output_tokens: 5 }]);
    });
    await expectLedgerInvariants(env, db);
  }, CASE_TIMEOUT);

  it("counts one failing account, still purges the others and cleans their photos", async () => {
    const db = await freshMigratedDb(env, "accountpurgefail");
    const blobs = new MemoryBlobs();
    const bad = await fullAccount(db, blobs);
    const good = await fullAccount(db, blobs);
    await setPending(env, db, bad.userId, "clock_timestamp() - interval '800 hours'");
    await setPending(env, db, good.userId, DUE);
    await withOwner(env, db, async (c) => {
      await c.query(`CREATE FUNCTION pod.purge_test_fail() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF OLD.id = '${bad.userId}' THEN RAISE EXCEPTION 'ci-only-purge-failure'; END IF; RETURN OLD; END $$`);
      await c.query("CREATE TRIGGER purge_test_fail BEFORE DELETE ON pod.users FOR EACH ROW EXECUTE FUNCTION pod.purge_test_fail()");
    });
    const before = await rowsOf(db, bad.userId);
    expect(await run(db, blobs)).toEqual({ processed: 1, deleted: 1, failed: 0, busy: 0, accountsPurged: 1, accountsFailed: 1 });
    expect(await rowsOf(db, bad.userId), "the failed account is rolled back whole").toEqual(before);
    expect((await rowsOf(db, good.userId)).users).toBe(0);
    expect([...blobs.objects]).toEqual([bad.key]);
  }, CASE_TIMEOUT);

  it("purges at most 20 accounts per run", async () => {
    const db = await freshMigratedDb(env, "accountpurgelimit");
    await withOwner(env, db, (c) => c.query(
      "INSERT INTO pod.users (status, deletion_requested_at, purge_after) SELECT 'pending_deletion', r, r + interval '720 hours' FROM generate_series(1, 21) g, LATERAL (SELECT now() - interval '721 hours' - g * interval '1 minute' AS r) t"));
    expect(await run(db, new MemoryBlobs())).toMatchObject({ accountsPurged: 20, accountsFailed: 0 });
    expect(await run(db, new MemoryBlobs())).toMatchObject({ accountsPurged: 1, accountsFailed: 0 });
  }, CASE_TIMEOUT);
});
