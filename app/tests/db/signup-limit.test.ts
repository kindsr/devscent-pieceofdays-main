// 첫 공개 가입 상한 100명(completeSuccessfulLogin). 실제 app role 연결과 일회용 DB만 쓴다.
// - 상한은 pod.users 전체 행(탈퇴 대기 포함)이다. 기존 사용자의 로그인·복구 판정은 상한과 무관하다.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { cleanupAll, readDisposableEnv, type DisposableDatabase, type HarnessEnv } from "./helpers";
import { withOwner } from "./f2-support";
import { appBackend, counts, endAllPools, freshMigratedDb, loadLogin, openAppPool, type LoginIdentity } from "./f3-support";
import { seedUser, setPending } from "./f4-lifecycle-support";

const CASE_TIMEOUT = 90_000;
const google = (subject: string): LoginIdentity => ({ provider: "google", subject });
const closed = { ok: true, value: { kind: "signup_closed" } };
let env: HarnessEnv;

beforeAll(() => { env = readDisposableEnv(); });
afterAll(async () => { try { await endAllPools(); } finally { if (env) await cleanupAll(env); } });

const fill = (db: DisposableDatabase, n: number) => withOwner(env, db, (c) => c.query("INSERT INTO pod.users (auth_generation) SELECT 1 FROM generate_series(1, $1::int)", [n]));
async function eightPools(db: DisposableDatabase) {
  const pools = Array.from({ length: 8 }, () => openAppPool(db, 1));
  await Promise.all(pools.map((p) => appBackend(p)));
  return pools;
}

describe("completeSuccessfulLogin: signup limit", () => {
  it("creates the 100th user, refuses the 101st without any row, and always lets existing users in", async () => {
    const db = await freshMigratedDb(env, "signuplimit");
    const pool = openAppPool(db);
    try {
      const login = await loadLogin();
      const pendingId = await seedUser(env, db, [google("pending")], { granted: true });
      await setPending(env, db, pendingId, "clock_timestamp()", 2);
      await fill(db, 98);
      expect(await login(pool, google("the-100th"))).toMatchObject({ ok: true, value: { kind: "active", createdUser: true, granted: true } });
      const before = await counts(env, db);
      expect(before.users, "pending accounts are counted").toBe(100);
      expect(await login(pool, google("the-101st"))).toEqual(closed);
      expect(await counts(env, db)).toEqual(before);
      expect(await login(pool, google("the-100th"))).toMatchObject({ ok: true, value: { kind: "active", createdUser: false } });
      expect(await login(pool, google("pending"))).toMatchObject({ ok: true, value: { kind: "pending_deletion", userId: pendingId } });
    } finally { await endAllPools(); }
  }, CASE_TIMEOUT);

  it("never exceeds 100 when eight different people sign up at once with two places left", async () => {
    const db = await freshMigratedDb(env, "signuprace");
    try {
      await fill(db, 98);
      const login = await loadLogin();
      const pools = await eightPools(db);
      const results = await Promise.all(pools.map((p, i) => login(p, google(`race-${i}`))));
      expect(results.filter((r) => r.ok && r.value.kind === "active")).toHaveLength(2);
      expect(results.filter((r) => r.ok && r.value.kind === "signup_closed")).toHaveLength(6);
      expect((await counts(env, db)).users).toBe(100);
    } finally { await endAllPools(); }
  }, CASE_TIMEOUT);

  it("gives the last place to one identity logging in eight times at once, with no signup_closed", async () => {
    const db = await freshMigratedDb(env, "signupsame");
    try {
      await fill(db, 99);
      const login = await loadLogin();
      const pools = await eightPools(db);
      const results = await Promise.all(pools.map((p) => login(p, google("same"))));
      expect(results.map((r) => (r.ok ? r.value.kind : r.error))).toEqual(Array(8).fill("active"));
      expect(results.filter((r) => r.ok && r.value.kind === "active" && r.value.createdUser)).toHaveLength(1);
      expect(await counts(env, db)).toEqual({ users: 100, identities: 1, accounts: 1, ledger: 1 });
    } finally { await endAllPools(); }
  }, CASE_TIMEOUT);
});
