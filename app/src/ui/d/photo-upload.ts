import { MOMENT_DAY_MAX } from "@/shared/diary";
import { PHOTO_DAY_MAX, PHOTO_INPUT_MAX_BYTES, PHOTO_TOTAL_MAX, type PhotoError } from "@/shared/photos";

const UNCONFIRMED = "사진 저장을 확인하지 못했어요. 고른 사진과 메모는 그대로 두었어요. 다시 시도해 주세요.";
export const PHOTO_FAILURES: Record<PhotoError, string> = {
  photo_too_large: "사진이 너무 커요. 8MiB, 4,000만 화소 이하의 사진으로 바꿔 주세요. 메모는 그대로 두었어요.",
  invalid_photo: "이 파일은 사진으로 읽을 수 없어요. 다른 JPEG·PNG·WebP 사진으로 바꿔 주세요. 메모는 그대로 두었어요.",
  invalid_body: "메모를 300자 이하로 적어 주세요.",
  not_signed_in: "로그인이 끝났어요. 새 창에서 로그인한 뒤 이 화면에서 다시 저장해 주세요. 고른 사진과 메모는 그대로 두었어요.",
  busy: "지금 다른 사진을 처리하고 있어요. 고른 사진과 메모는 그대로 두었어요. 잠시 뒤 다시 저장해 주세요.",
  limit_reached: `남길 수 있는 만큼 다 남겼어요. 하루에 사진은 ${PHOTO_DAY_MAX}장, 조각은 ${MOMENT_DAY_MAX}개까지, 사진은 모두 ${PHOTO_TOTAL_MAX.toLocaleString("ko-KR")}장까지 남길 수 있어요. 필요 없는 조각을 지우거나 내일 다시 남겨 주세요.`,
  invalid_request: UNCONFIRMED,
  forbidden: UNCONFIRMED,
  conflict: UNCONFIRMED,
  unavailable: UNCONFIRMED,
};

export const isUsablePhoto = (file: File) =>
  file.size <= PHOTO_INPUT_MAX_BYTES && ["image/jpeg", "image/png", "image/webp"].includes(file.type);

type UploadResult = { ok: true; value: { id: string; version: number } } | { ok: false; error: PhotoError };
const BUSY_RETRY_MS = [1500, 3000];

async function send(file: File, memo: string, requestId: string): Promise<UploadResult> {
  try {
    const form = new FormData();
    form.set("photo", file);
    form.set("memo", memo);
    form.set("requestId", requestId);
    const response = await fetch("/photos/upload", { method: "POST", body: form, credentials: "same-origin", cache: "no-store", redirect: "error" });
    const result = await response.json() as { ok?: unknown; error?: unknown; value?: { id?: unknown; version?: unknown } } | null;
    if (response.ok && result?.ok === true && typeof result.value?.id === "string" && Number.isSafeInteger(result.value.version)) {
      return { ok: true, value: { id: result.value.id, version: result.value.version as number } };
    }
    if (!response.ok && typeof result?.error === "string" && Object.hasOwn(PHOTO_FAILURES, result.error)) {
      return { ok: false, error: result.error as PhotoError };
    }
  } catch { /* 응답을 못 받으면 저장 여부를 모른다. 같은 requestId의 재시도로 확인한다. */ }
  return { ok: false, error: "unavailable" };
}

/** busy만 같은 requestId로 두 번까지 자동으로 다시 보낸다. 다른 실패는 사용자가 정한다. */
export async function uploadPhoto(file: File, memo: string, requestId: string): Promise<UploadResult> {
  for (const wait of BUSY_RETRY_MS) {
    const result = await send(file, memo, requestId);
    if (result.ok || result.error !== "busy") return result;
    await new Promise((resolve) => setTimeout(resolve, wait));
  }
  return send(file, memo, requestId);
}
