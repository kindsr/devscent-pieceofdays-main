// 사진 올리기의 화면 쪽 규칙: 파일 선검사, 응답 해석, busy 자동 재시도, 실패 문구. 실제 네트워크는 쓰지 않는다.
import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PHOTO_INPUT_MAX_BYTES, photoThumbSrc, type PhotoError } from "@/shared/photos";
import { PHOTO_FAILURES, isUsablePhoto, uploadPhoto } from "@/ui/d/photo-upload";
import { PhotoImage } from "@/ui/d/PhotoImage";

const REQUEST_ID = "3f8da0fa-2c35-44b5-8c80-357d6a54dcd5";
const MOMENT = { id: "e0e01268-4880-4ed4-85ec-4d4e8d5f9501", version: 1 };
const photo = (type = "image/jpeg", size = 8) => new File([new Uint8Array(size)], "ci-only.jpg", { type });
const reply = (status: number, body: unknown) => Response.json(body, { status });
const refusal = (status: number, error: string) => reply(status, { ok: false, error });
let sent: FormData[] = [];

function server(...replies: (() => Response)[]) {
  vi.stubGlobal("fetch", vi.fn(async (_url: string, init: RequestInit) => {
    sent.push(init.body as FormData);
    return replies[Math.min(sent.length, replies.length) - 1]!();
  }));
}

beforeEach(() => { sent = []; vi.useFakeTimers(); });
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

async function upload() {
  const pending = uploadPhoto(photo(), "사진 메모", REQUEST_ID);
  await vi.runAllTimersAsync();
  return pending;
}

describe("uploadPhoto", () => {
  it("returns the saved moment and sends exactly the three agreed fields", async () => {
    server(() => reply(201, { ok: true, value: MOMENT }));
    expect(await upload()).toEqual({ ok: true, value: MOMENT });
    expect([...sent[0]!.keys()].sort()).toEqual(["memo", "photo", "requestId"]);
  });

  it("retries busy with the same requestId and succeeds; after two retries it reports busy", async () => {
    server(() => refusal(503, "busy"), () => reply(201, { ok: true, value: MOMENT }));
    expect(await upload()).toEqual({ ok: true, value: MOMENT });
    expect(sent.map((form) => form.get("requestId"))).toEqual([REQUEST_ID, REQUEST_ID]);
    sent = [];
    server(() => refusal(503, "busy"));
    expect(await upload()).toEqual({ ok: false, error: "busy" });
    expect(sent.map((form) => form.get("requestId"))).toEqual([REQUEST_ID, REQUEST_ID, REQUEST_ID]);
  });

  it("returns each known refusal once without retrying", async () => {
    for (const [status, error] of [[413, "photo_too_large"], [400, "invalid_photo"], [401, "not_signed_in"], [429, "limit_reached"], [503, "unavailable"]] as const) {
      sent = [];
      server(() => refusal(status, error));
      expect(await upload()).toEqual({ ok: false, error });
      expect(sent).toHaveLength(1);
    }
  });

  it("treats a lost connection, a non-JSON body, an unknown error or a malformed success as unavailable, never as saved", async () => {
    const replies: (() => Response)[] = [
      () => { throw new TypeError("ci-only network"); }, () => new Response("<html>", { status: 502 }), () => refusal(400, "toString"),
      () => reply(201, { ok: true, value: { id: 1, version: 1 } }), () => reply(500, { ok: true, value: MOMENT }), () => reply(200, null),
    ];
    for (const one of replies) {
      sent = [];
      server(one);
      expect(await upload()).toEqual({ ok: false, error: "unavailable" });
      expect(sent).toHaveLength(1);
    }
  });
});

describe("photo choice and messages", () => {
  it("accepts JPEG/PNG/WebP up to 8MiB and refuses other types or one extra byte", () => {
    for (const type of ["image/jpeg", "image/png", "image/webp"]) expect(isUsablePhoto(photo(type))).toBe(true);
    for (const type of ["image/heic", "image/gif", ""]) expect(isUsablePhoto(photo(type))).toBe(false);
    expect(isUsablePhoto(photo("image/jpeg", PHOTO_INPUT_MAX_BYTES))).toBe(true);
    expect(isUsablePhoto(photo("image/jpeg", PHOTO_INPUT_MAX_BYTES + 1))).toBe(false);
  });

  it("gives the six causes the user can act on different messages and one shared message for the rest", () => {
    const own: PhotoError[] = ["photo_too_large", "invalid_photo", "not_signed_in", "busy", "limit_reached"];
    const rest: PhotoError[] = ["invalid_request", "forbidden", "conflict", "unavailable"];
    expect(new Set([...own, "unavailable" as const].map((error) => PHOTO_FAILURES[error])).size).toBe(6);
    for (const error of rest) expect(PHOTO_FAILURES[error]).toBe("사진 저장을 확인하지 못했어요. 고른 사진과 메모는 그대로 두었어요. 다시 시도해 주세요.");
    for (const text of ["사진은 30장", "조각은 100개", "1,000장"]) expect(PHOTO_FAILURES.limit_reached).toContain(text);
    expect(PHOTO_FAILURES.photo_too_large).toContain("4,000만 화소");
  });
});

describe("PhotoImage server markup", () => {
  it("is a lazy image with the given private source, before any failure is known", () => {
    const src = photoThumbSrc({ src: "/photos/6a633682-388e-49f2-ad57-4cd146703f40", width: 48, height: 32 });
    expect(src).toBe("/photos/6a633682-388e-49f2-ad57-4cd146703f40?size=thumb");
    const html = renderToStaticMarkup(createElement(PhotoImage, { src, width: 48, height: 32, alt: "조각 사진" }));
    expect(html).toContain('loading="lazy"');
    expect(html).toContain(`src="${src}"`);
    expect(html).not.toContain("다시 불러오기");
  });
});
