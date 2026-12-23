import "server-only";
import sharp from "sharp";
import { PHOTO_MAX_PIXELS, PHOTO_THUMB_SIDE } from "@/shared/photos";

/** readPhoto가 소유권·무결성을 확인한 bytes만 받는다. 줄인 결과는 저장하지 않고 응답에만 쓴다. 실패는 예외다. */
export function photoThumbnail(bytes: Buffer): Promise<Buffer> {
  return sharp(bytes, { limitInputPixels: PHOTO_MAX_PIXELS }).timeout({ seconds: 5 })
    .resize({ width: PHOTO_THUMB_SIDE, height: PHOTO_THUMB_SIDE, fit: "inside", withoutEnlargement: true })
    .jpeg({ quality: 75 }).toBuffer();
}
