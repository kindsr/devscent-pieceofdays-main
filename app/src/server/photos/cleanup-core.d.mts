import type { Db } from "../db/pool";
import type { BlobStore } from "./blob-store";

export type PhotoCleanupStats = { processed: number; deleted: number; failed: number; busy: number };
/** 계정 삭제 수까지 더한 CLI 통계. 값은 모두 0 이상의 정수다. */
export type CleanupStats = PhotoCleanupStats & { accountsPurged: number; accountsFailed: number };
export const ACCOUNT_PURGE_LIMIT: number;
export function cleanupAccountsAndPhotos(db: Db, blobs: BlobStore, options: { limit: number }): Promise<CleanupStats>;
export function cleanupPhotos(db: Db, blobs: BlobStore, options: { limit: number; now?: Date }): Promise<PhotoCleanupStats>;
