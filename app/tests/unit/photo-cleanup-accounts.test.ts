// 탈퇴 30일 뒤 삭제를 사진 정리 CLI의 한 실행에 넣는 순서·통계 계약. DB·S3는 가짜이고 실제 삭제는 tests/db/account-purge.test.ts가 본다.
import { describe, expect, it } from "vitest";
import type { Db } from "@/server/db/pool";
import type { BlobStore } from "@/server/photos/blob-store";
import { ACCOUNT_PURGE_LIMIT, cleanupAccountsAndPhotos } from "@/server/photos/cleanup";

const SECRET = "ci-only-purge-error";
const IDS = ["a", "b", "c", "d"].map((c) => `0190f0a0-0000-7000-8000-00000000000${c}`);

function fakeDb(opts: { allowed?: boolean; listFails?: boolean; results?: (string | Error)[] }) {
  const calls: string[] = [];
  const results = opts.results ?? [];
  const query = async (sql: string, params?: unknown[]) => {
    if (sql.includes("is_photo_cleanup_role")) { calls.push("role"); return { rows: [{ allowed: opts.allowed ?? true }] }; }
    if (sql.includes("list_purge_due")) {
      calls.push(`list:${String(params?.[0])}`);
      if (opts.listFails) throw new Error(SECRET);
      return { rows: results.map((_, i) => ({ id: IDS[i] })) };
    }
    if (sql.includes("purge_user_if_due")) {
      const i = IDS.indexOf(String(params?.[0]));
      calls.push(`purge:${i}`);
      const result = results[i];
      if (result instanceof Error) throw result;
      return { rows: [{ result }] };
    }
    throw new Error("unexpected query");
  };
  const connect = async () => ({
    query: async (sql: string) => { if (sql.startsWith("SELECT")) calls.push("photos"); return { rows: [] }; },
    release: () => undefined,
  });
  return { db: { query, connect } as unknown as Db, calls };
}
const blobs = {} as BlobStore;
const PHOTOS = { processed: 0, deleted: 0, failed: 0, busy: 0 };

describe("cleanupAccountsAndPhotos", () => {
  it("purges due accounts before selecting photos and counts only real purges and errors", async () => {
    const f = fakeDb({ results: ["purged", new Error(SECRET), "not_due", "purged"] });
    const stats = await cleanupAccountsAndPhotos(f.db, blobs, { limit: 50 });
    expect(stats).toEqual({ ...PHOTOS, accountsPurged: 2, accountsFailed: 1 });
    expect(ACCOUNT_PURGE_LIMIT).toBe(20);
    expect(f.calls).toEqual(["role", "list:20", "purge:0", "purge:1", "purge:2", "purge:3", "role", "photos"]);
  });

  it("prints only camelCase keys with non-negative integers and no user id or error text", async () => {
    const f = fakeDb({ results: ["purged", new Error(SECRET)] });
    const stats = await cleanupAccountsAndPhotos(f.db, blobs, { limit: 50 });
    for (const [key, value] of Object.entries(stats)) {
      expect(key).toMatch(/^[a-z][a-zA-Z]{0,31}$/);
      expect(Number.isInteger(value) && value >= 0, key).toBe(true);
    }
    expect(JSON.stringify(stats)).not.toMatch(/0190f0a0|ci-only/);
  });

  it("still cleans photos when the due list cannot be read", async () => {
    const f = fakeDb({ listFails: true });
    expect(await cleanupAccountsAndPhotos(f.db, blobs, { limit: 50 })).toEqual({ ...PHOTOS, accountsPurged: 0, accountsFailed: 1 });
    expect(f.calls.at(-1)).toBe("photos");
  });

  it("does nothing for a role other than the dedicated purge role", async () => {
    const f = fakeDb({ allowed: false, results: ["purged"] });
    await expect(cleanupAccountsAndPhotos(f.db, blobs, { limit: 50 })).rejects.toThrow("photo_cleanup_unavailable");
    expect(f.calls).toEqual(["role"]);
  });
});
