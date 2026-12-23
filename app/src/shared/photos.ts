/** 사진의 공개 참조와 입력 한도. 저장소·소유자·해시는 서버 안에만 둔다. */
export type PhotoRef = { src: string; width: number; height: number };
export type PhotoError =
  | "invalid_request" | "invalid_body" | "invalid_photo" | "photo_too_large"
  | "not_signed_in" | "forbidden" | "conflict" | "busy" | "limit_reached" | "unavailable";

export const PHOTO_INPUT_MAX_BYTES = 8 * 1024 * 1024;
export const PHOTO_REQUEST_MAX_BYTES = 9 * 1024 * 1024;
export const PHOTO_OUTPUT_MAX_BYTES = 4 * 1024 * 1024;
export const PHOTO_MAX_PIXELS = 40_000_000;
export const PHOTO_MAX_SIDE = 2560;
/** 줄인 사진의 긴 변. 가장 넓은 조각 카드는 약 370px이다(globals.css .pieces 2단). */
export const PHOTO_THUMB_SIDE = 640;
/** 사용자당 남겨 둘 수 있는 사진 수. 하루는 서울 날짜다. */
export const PHOTO_DAY_MAX = 30;
export const PHOTO_TOTAL_MAX = 1000;

/** 달력·조각 카드용 줄인 사진 주소. src 자체는 원본 주소로 둔다. */
export const photoThumbSrc = (photo: PhotoRef) => `${photo.src}?size=thumb`;
